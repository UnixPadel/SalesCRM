import { RuleError, err, type Result } from "../../shared/kernel";
import {
  PROVENANCE_KEYS,
  WARNINGS_CLEARED_BY,
  checkCatalogRefs,
  isFormLead,
  parseLeadFields,
  type Lead,
} from "../domain";
import type { Actor, UseCaseDeps } from "./types";
import { requireFieldAccess } from "./permissions";
import { loadActionableLead } from "./visibility";

/** İşlem günlüğüne eski → yeni değeriyle yazılan alanlar (kod, sayı, tarih; kişisel veri yok). */
const LOGGED_VALUE_FIELDS = [
  "courtCount",
  "expectedCloseDate",
  "organizationId",
  "country",
  "products",
  "installSite",
  "installTimeline",
  "customerProfile",
  "courtCountBand",
  "adSurface",
  "currency",
] as const;

export interface UpdateLeadFieldsInput {
  leadId: string;
  /** Ham gövde; yalnız verilen anahtarlar değişir (parseLeadFields doğrular). */
  fields: Record<string, unknown>;
  actor: Actor;
}

/**
 * Fırsat ve serbest metin alanlarını düzenler (Faz 6b). Aşamayı, sorumluyu ve kimlik alanlarını (e-posta,
 * telefon) değiştirmez; bunlar kendi komutlarıyla değişir. Lead'i görebilen satışçı yalnız **notu** değiştirir
 * (Faz 7e); diğer alanlar yöneticiye aittir (`admin_only`). Formdan gelen lead'in notu (form mesajı) da yöneticinindir
 * (2026-12-07, `isFormLead`); satışçı kendi notunu temas kaydına yazar.
 */
export class UpdateLeadFields {
  constructor(private readonly deps: UseCaseDeps) {}

  async execute(input: UpdateLeadFieldsInput): Promise<Result<Lead, RuleError>> {
    const parsed = parseLeadFields(input.fields);
    if (!parsed.ok) return parsed;
    const fields = parsed.value;
    const access = requireFieldAccess(input.actor, fields, this.deps.policy);
    if (!access.ok) return access;
    const { uow, clock, logger } = this.deps;
    // Günlüğe yalnız değeri gerçekten değişen alanlar yazılır (liste hücresi aynı değeri de gönderebilir).
    let changed: string[] = [];
    const out = await uow.run(async (repos): Promise<Result<Lead, RuleError>> => {
      const lead = await loadActionableLead(repos, input.leadId, input.actor);
      if (!lead.ok) return lead;
      if (Object.keys(fields).length === 0) return lead;
      if (!input.actor.isAdmin && "notes" in fields && isFormLead(lead.value)) {
        return err(
          new RuleError(
            "lead.form_note_admin_only",
            "Formdan gelen lead'in notunu yalnız yönetici değiştirir; notunuzu temas kaydına yazın.",
            { leadId: lead.value.id },
          ),
        );
      }
      // Ürün tercihlerini satışçı yalnız kendi lead'inde girer; havuz lead'ini önce üstlenir (açık soru 1 cevabı).
      if (!input.actor.isAdmin && "products" in fields && lead.value.assignedUserId !== input.actor.userId) {
        return err(
          new RuleError(
            "lead.products_owner_only",
            "Ürün tercihlerini lead'in sorumlusu girer; önce lead'i üstlenin.",
            {
              leadId: lead.value.id,
            },
          ),
        );
      }
      if (fields.organizationId && !(await repos.organizations.findById(fields.organizationId))) {
        return err(
          new RuleError("lead.organization_not_found", "Kuruluş bulunamadı.", {
            organizationId: fields.organizationId,
          }),
        );
      }
      // Ürünler listede olmalı; kullanımdan kalkmış ürün yalnız lead'de zaten varsa kalır.
      if (fields.products) {
        const refs = checkCatalogRefs(fields.products, lead.value.products, await repos.products.list());
        if (!refs.ok) return refs;
      }
      const before = lead.value as unknown as Record<string, unknown>;
      changed = Object.entries(fields)
        .filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(before[k] ?? null))
        .map(([k]) => k);
      const now = clock.now();
      await repos.leads.updateFields(lead.value.id, fields, now);
      let extraAnswers = lead.value.extraAnswers;
      let checkedWarnings = lead.value.checkedWarnings;
      // Ülke düzeltilince köken bilgisi ve ilgili "kontrol edildi" işaretleri düşer (D6).
      if ("country" in fields && fields.country !== lead.value.country) {
        const keys: readonly string[] = PROVENANCE_KEYS.country;
        await repos.leads.removeExtraAnswerKeys(lead.value.id, keys, now);
        extraAnswers = Object.fromEntries(Object.entries(extraAnswers).filter(([k]) => !keys.includes(k)));
        const cleared: readonly string[] = WARNINGS_CLEARED_BY.country;
        const kept = checkedWarnings.filter((c) => !cleared.includes(c));
        if (kept.length !== checkedWarnings.length) {
          await repos.leads.setCheckedWarnings(lead.value.id, kept, now);
          checkedWarnings = kept;
        }
      }
      // Günlükte eski → yeni değer yalnız kişisel veri taşımayan alanlarda; serbest metinlerde yalnız alan adı.
      const values = Object.fromEntries(
        changed
          .filter((k) => (LOGGED_VALUE_FIELDS as readonly string[]).includes(k))
          .map((k) => [k, { from: before[k] ?? null, to: (fields as Record<string, unknown>)[k] ?? null }]),
      );
      if (changed.length) {
        await this.deps.actions?.record(
          {
            actor: input.actor,
            action: "lead.fields_updated",
            lead: { id: lead.value.id, fullName: lead.value.fullName },
            details: { fields: changed, ...(Object.keys(values).length ? { changes: values } : {}) },
          },
          repos,
        );
      }
      logger.info("lead alanları güncellendi", {
        leadId: lead.value.id,
        fields: Object.keys(fields),
        actorUserId: input.actor.userId,
      });
      return { ok: true, value: { ...lead.value, ...fields, extraAnswers, checkedWarnings, updatedAt: now } };
    });
    return out;
  }
}
