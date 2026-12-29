import { NotFoundError, RuleError, err, ok, type Result } from "../../shared/kernel";
import { Email, PhoneNumber } from "../../shared/normalization";
import {
  PROVENANCE_KEYS,
  WARNINGS_CLEARED_BY,
  isTerminal,
  parseOrganizationFields,
  toEur,
  type Lead,
  type Organization,
  type Person,
  type Repositories,
} from "../domain";
import { requireAdmin } from "./permissions";
import { summaryOpts, withSummaries, type LeadListItem } from "./queries";
import { currentEurRates, type Actor, type UseCaseDeps } from "./types";
import { loadActionableLead } from "./visibility";

/**
 * Kuruluşlar ve kişiler (Faz 6d). Kuruluş ve kişi kayıtları ekibin ortak defteridir: herkes görür; **yalnız yönetici
 * düzenler** (Faz 7e, `admin_only`). Lead'ler ise görünürlük kuralına tabidir; kişi/kuruluş özetlerinde yalnız
 * görünür lead'ler sayılır.
 */

export interface CreateOrganizationInput {
  fields: Record<string, unknown>;
  actor: Actor;
}

export class CreateOrganization {
  constructor(private readonly deps: UseCaseDeps) {}

  async execute(input: CreateOrganizationInput): Promise<Result<Organization, RuleError>> {
    const allowed = requireAdmin(input.actor, "organization");
    if (!allowed.ok) return allowed;
    const parsed = parseOrganizationFields(input.fields, { requireName: true });
    if (!parsed.ok) return parsed;
    const f = parsed.value;
    const { uow, clock, ids, logger } = this.deps;
    return uow.run(async (repos): Promise<Result<Organization, RuleError>> => {
      const dup = await repos.organizations.findByName(f.name!, f.country ?? null);
      if (dup) {
        return err(
          new RuleError("organization.duplicate", "Aynı ad ve ülkede bir kuruluş zaten var.", {
            organizationId: dup.id,
          }),
        );
      }
      const now = clock.now();
      const organization: Organization = {
        id: ids.next(),
        name: f.name!,
        type: f.type ?? "club",
        country: f.country ?? null,
        website: f.website ?? "",
        notes: f.notes ?? "",
        legacyId: null,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await repos.organizations.insert(organization);
      await this.deps.actions?.record(
        {
          actor: input.actor,
          action: "organization.created",
          target: { type: "organization", id: organization.id, label: organization.name },
          details: { type: organization.type, country: organization.country },
        },
        repos,
      );
      logger.info("kuruluş açıldı", { organizationId: organization.id, actorUserId: input.actor.userId });
      return ok(organization);
    });
  }
}

export interface UpdateOrganizationInput {
  organizationId: string;
  fields: Record<string, unknown>;
  actor: Actor;
}

export class UpdateOrganization {
  constructor(private readonly deps: UseCaseDeps) {}

  async execute(input: UpdateOrganizationInput): Promise<Result<Organization, RuleError>> {
    const allowed = requireAdmin(input.actor, "organization");
    if (!allowed.ok) return allowed;
    const parsed = parseOrganizationFields(input.fields);
    if (!parsed.ok) return parsed;
    const f = parsed.value;
    const { uow, clock } = this.deps;
    return uow.run(async (repos): Promise<Result<Organization, RuleError>> => {
      const current = await repos.organizations.findById(input.organizationId);
      if (!current) return err(new NotFoundError("Kuruluş", input.organizationId));
      if (Object.keys(f).length === 0) return ok(current);
      const next = { ...current, ...f };
      if (next.name !== current.name || next.country !== current.country) {
        const dup = await repos.organizations.findByName(next.name, next.country);
        if (dup && dup.id !== current.id) {
          return err(
            new RuleError("organization.duplicate", "Aynı ad ve ülkede bir kuruluş zaten var.", {
              organizationId: dup.id,
            }),
          );
        }
      }
      const now = clock.now();
      await repos.organizations.update(current.id, f, now);
      await this.deps.actions?.record(
        {
          actor: input.actor,
          action: "organization.updated",
          target: { type: "organization", id: current.id, label: next.name },
          details: { fields: Object.keys(f) },
        },
        repos,
      );
      return ok({ ...next, updatedAt: now });
    });
  }
}

export interface UpdateLeadContactInput {
  leadId: string;
  fullName?: string | null | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  actor: Actor;
}

/**
 * Lead'in kimlik alanları: ad, e-posta, telefon. Lead ve bağlı kişi kaydı birlikte güncellenir (aynı transaction).
 * Yalnız yönetici (Faz 7e). Kural: e-posta ya da telefondan en az biri kalır; başka bir kişiye ait e-posta/telefon
 * verilemez (mükerrer kişi kuralı; birleştirme Faz 7d).
 */
export class UpdateLeadContact {
  constructor(private readonly deps: UseCaseDeps) {}

  async execute(input: UpdateLeadContactInput): Promise<Result<Lead, RuleError>> {
    const allowed = requireAdmin(input.actor, "contact");
    if (!allowed.ok) return allowed;
    const { uow, clock, logger } = this.deps;
    let changed: string[] = [];
    const out = await uow.run(async (repos): Promise<Result<Lead, RuleError>> => {
      const leadR = await loadActionableLead(repos, input.leadId, input.actor);
      if (!leadR.ok) return leadR;
      const lead = leadR.value;

      let fullName = lead.fullName;
      if (input.fullName !== undefined && input.fullName !== null) {
        fullName = input.fullName.trim();
        if (!fullName) return err(new RuleError("lead.name_required", "Ad soyad zorunlu.", {}));
        if (fullName.length > 200) return err(new RuleError("lead.name_too_long", "Ad en fazla 200 karakter.", {}));
      }
      let email = lead.email;
      if (input.email !== undefined) {
        if (input.email === null || !input.email.trim()) email = null;
        else {
          const r = Email.parse(input.email);
          if (!r.ok) return r;
          email = r.value.value;
        }
      }
      let phoneE164 = lead.phoneE164;
      if (input.phone !== undefined) {
        if (input.phone === null || !input.phone.trim()) phoneE164 = null;
        else {
          const r = PhoneNumber.parse(input.phone, lead.country ?? undefined);
          if (!r.ok) return r;
          phoneE164 = r.value.e164;
        }
      }
      if (!email && !phoneE164) {
        return err(new RuleError("lead.contact_required", "E-posta ya da telefon zorunlu.", {}));
      }
      if (fullName === lead.fullName && email === lead.email && phoneE164 === lead.phoneE164) return ok(lead);

      // Başka bir kişinin e-postası / telefonu verilemez.
      if (email && email !== lead.email) {
        const other = await repos.persons.findByEmailOrPhone(email, null);
        if (other && other.id !== lead.personId) {
          return err(
            new RuleError("person.email_taken", "Bu e-posta başka bir kişiye kayıtlı.", { personId: other.id }),
          );
        }
      }
      if (phoneE164 && phoneE164 !== lead.phoneE164) {
        const other = await repos.persons.findByEmailOrPhone(null, phoneE164);
        if (other && other.id !== lead.personId) {
          return err(
            new RuleError("person.phone_taken", "Bu telefon başka bir kişiye kayıtlı.", { personId: other.id }),
          );
        }
      }
      changed = [
        ...(fullName !== lead.fullName ? ["fullName"] : []),
        ...(email !== lead.email ? ["email"] : []),
        ...(phoneE164 !== lead.phoneE164 ? ["phone"] : []),
      ];
      const now = clock.now();
      await repos.leads.updateIdentity(lead.id, { fullName, email, phoneE164 }, now);
      await repos.persons.update(lead.personId, { fullName, emailNormalized: email, phoneE164 });
      // Faz 7g (D6): telefon düzeltilince köken bilgisi ve telefon uyarılarının "kontrol edildi" işareti düşer.
      let extraAnswers = lead.extraAnswers;
      let checkedWarnings = lead.checkedWarnings;
      if (phoneE164 !== lead.phoneE164) {
        const keys: readonly string[] = PROVENANCE_KEYS.phone;
        await repos.leads.removeExtraAnswerKeys(lead.id, keys, now);
        extraAnswers = Object.fromEntries(Object.entries(extraAnswers).filter(([k]) => !keys.includes(k)));
        const cleared: readonly string[] = WARNINGS_CLEARED_BY.phone;
        const kept = checkedWarnings.filter((c) => !cleared.includes(c));
        if (kept.length !== checkedWarnings.length) {
          await repos.leads.setCheckedWarnings(lead.id, kept, now);
          checkedWarnings = kept;
        }
      }
      await this.deps.actions?.record(
        {
          actor: input.actor,
          action: "lead.fields_updated",
          lead: { id: lead.id, fullName },
          details: { fields: changed },
        },
        repos,
      );
      logger.info("lead kimliği güncellendi", { leadId: lead.id, actorUserId: input.actor.userId });
      return ok({ ...lead, fullName, email, phoneE164, extraAnswers, checkedWarnings, updatedAt: now });
    });
    return out;
  }
}

export interface OrganizationSummary {
  organization: Organization;
  personCount: number;
  /** Görünür lead'ler. */
  leadCount: number;
  openCount: number;
  wonCount: number;
  openTotalEur: number;
}

export interface PersonSummary {
  person: Person;
  organization: (Pick<Organization, "id" | "name"> & { archived: boolean }) | null;
  /** Görünür lead'ler, yeniden eskiye. */
  leads: LeadListItem[];
}

export interface SearchResult {
  leads: Lead[];
  persons: Person[];
  organizations: Organization[];
}

export class PeopleQueries {
  constructor(private readonly deps: UseCaseDeps) {}

  private async visibleLeads(repos: Repositories, actor: Actor, extra: { search?: string; limit?: number } = {}) {
    const visibleTo = actor.isAdmin ? undefined : { userId: actor.userId };
    return repos.leads.list({ visibleTo, includeTest: false, search: extra.search, limit: extra.limit });
  }

  /** Kuruluş listesi; kişi ve görünür lead sayılarıyla. */
  async organizations(input: {
    actor: Actor;
    search?: string | undefined;
    limit?: number | undefined;
    /** Faz 7d: arşivlenenler de listelensin. */
    includeArchived?: boolean | undefined;
  }): Promise<OrganizationSummary[]> {
    const rates = await currentEurRates(this.deps);
    return this.deps.uow.run(async (repos) => {
      const orgs = await repos.organizations.list({
        search: input.search,
        limit: input.limit,
        includeArchived: input.includeArchived,
      });
      if (!orgs.length) return [];
      const [persons, leads] = await Promise.all([repos.persons.list({}), this.visibleLeads(repos, input.actor)]);
      const withValue = await withSummaries(
        repos,
        leads.filter((l) => l.organizationId !== null),
      );
      return orgs.map((organization) => {
        const mine = withValue.filter((l) => l.organizationId === organization.id);
        const open = mine.filter((l) => !isTerminal(l.currentStage));
        return {
          organization,
          personCount: persons.filter((p) => p.organizationId === organization.id).length,
          leadCount: mine.length,
          openCount: open.length,
          wonCount: mine.filter((l) => l.currentStage === "WON").length,
          openTotalEur:
            Math.round(open.reduce((s, l) => s + (l.value ? (toEur(l.value, rates) ?? 0) : 0), 0) * 100) / 100,
        };
      });
    });
  }

  /** Kişi listesi; kuruluş adı ve görünür lead'leriyle. */
  async persons(input: {
    actor: Actor;
    search?: string | undefined;
    organizationId?: string | undefined;
    limit?: number | undefined;
  }): Promise<PersonSummary[]> {
    return this.deps.uow.run(async (repos) => {
      const persons = await repos.persons.list({
        search: input.search,
        organizationId: input.organizationId,
        limit: input.limit,
      });
      if (!persons.length) return [];
      const ids = new Set(persons.map((p) => p.id));
      const leads = (await this.visibleLeads(repos, input.actor)).filter((l) => ids.has(l.personId));
      const items = await withSummaries(repos, leads, summaryOpts(this.deps, input.actor));
      const leadsByPerson = new Map<string, LeadListItem[]>();
      for (const l of items) {
        const mine = leadsByPerson.get(l.personId);
        if (mine) mine.push(l);
        else leadsByPerson.set(l.personId, [l]);
      }
      const orgIds = [...new Set(persons.map((p) => p.organizationId).filter((x): x is string => x !== null))];
      const orgs = new Map((await repos.organizations.findByIds(orgIds)).map((o) => [o.id, o]));
      return persons.map((person) => {
        const org = person.organizationId ? orgs.get(person.organizationId) : undefined;
        return {
          person,
          organization: org ? { id: org.id, name: org.name, archived: org.archivedAt !== null } : null,
          leads: leadsByPerson.get(person.id) ?? [],
        };
      });
    });
  }

  /** Üst menü araması: lead (görünür), kişi, kuruluş; her biri en çok `limit`. */
  async search(input: { actor: Actor; q: string; limit?: number | undefined }): Promise<SearchResult> {
    const q = input.q.trim();
    const limit = input.limit ?? 6;
    if (q.length < 2) return { leads: [], persons: [], organizations: [] };
    return this.deps.uow.run(async (repos) => {
      const [leads, persons, organizations] = await Promise.all([
        this.visibleLeads(repos, input.actor, { search: q, limit }),
        repos.persons.list({ search: q, limit }),
        repos.organizations.list({ search: q, limit }),
      ]);
      return { leads, persons, organizations };
    });
  }
}
