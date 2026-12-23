import { RuleError, err, ok, type Result } from "../../shared/kernel";
import { Email, PhoneNumber } from "../../shared/normalization";
import {
  EMPTY_ATTRIBUTION,
  EMPTY_CAMPAIGN,
  NO_CONTACT_FIELDS,
  PlatformLeadId,
  emptyTrackingFields,
  checkCatalogRefs,
  hasAttribution,
  isAdSource,
  isCustomerStatus,
  isTerminal,
  parseConsents,
  parseLeadFields,
  parseLeadFieldsLenient,
  calendarDay,
  chooseAssignee,
  statusNeedsLost,
  tasksAfterReturn,
  type AssigneeChoice,
  type LeadFields,
  type CampaignInfo,
  type ConsentInput,
  type DomainEvent,
  type Lead,
  type LeadAttribution,
  type LeadConsent,
  type LeadSource,
  type Person,
  type Repositories,
  type StageEvent,
} from "../domain";
import { ADMIN_ONLY } from "./permissions";
import type { Actor, UseCaseDeps } from "./types";
import { canSee } from "./visibility";

/**
 * Satışçının lead açarken verebildiği alanlar (Faz 7g, 7e ile tutarlı): ad, e-posta, telefon, ülke ve bunlar.
 * Fırsat alanları, ürünler, form cevapları ve sorumlu yöneticinindir (`admin_only`).
 */
export const REP_CREATABLE_LEAD_FIELDS = ["notes", "company", "city", "productInterest", "customerStatus"] as const;

/** Satışçıya kapalı oluşturma alanları (dolu verilmişse). */
const REP_FORBIDDEN_CREATE = [
  "courtCount",
  "courtModel",
  "expectedCloseDate",
  "organizationId",
  "installSite",
  "installTimeline",
  "customerProfile",
  "courtCountBand",
  "adSurface",
] as const;

const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

export interface CreateLeadInput {
  source: LeadSource;
  /** Reklam kaynaklı lead'lerde zorunlu; aynı (source, platformLeadId) ikinci kez gelirse mevcut lead döner. */
  platformLeadId?: string | null;
  formId?: string | null;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  city?: string;
  company?: string;
  productInterest?: string;
  notes?: string;
  /** Fırsat alanları (Faz 6b); doğrulama parseLeadFields ile. */
  courtCount?: number | string | null;
  courtModel?: string | null;
  expectedCloseDate?: string | null;
  /** Kuruluş bağı (Faz 6d). */
  organizationId?: string | null;
  campaign?: Partial<CampaignInfo>;
  /** Tıklama kimlikleri (Faz 2: reklam platformlarından). Hepsi boşsa satır yazılmaz. */
  attribution?: Partial<LeadAttribution>;
  /** Onay kutuları (Faz 3: web formu). Boşsa satır yazılmaz. */
  consents?: ConsentInput[];
  isTest?: boolean;
  extraAnswers?: Record<string, unknown>;
  /**
   * Lead'in gerçekte oluştuğu an (platformdaki form gönderimi). Verilmezse ya da gelecekteyse şimdi.
   * Yedek senkronla saatler sonra işlenen lead'in yaşı ve platform penceresi bu tarihe göre hesaplanır.
   */
  createdAt?: Date | null;
  /** Açıkça verilirse ülke kuralı atlanır (admin elle atar). */
  assignedUserId?: string | null;
  /** Elle açan kişi; webhook akışında yok. */
  actor?: Actor | null;
  /**
   * Elle açılışta (`manual`) kişinin yalnız kapanmış (WON/LOST) lead'i varsa yeni lead ancak bu onayla açılır;
   * açık lead varsa onay da açmaz (`lead.duplicate`).
   */
  confirmAfterClosed?: boolean;
  /** Faz 7g: müşteri durumu (D1). */
  customerStatus?: unknown;
  /** Ürün tercihleri (D4) ve form cevapları (D5). */
  products?: unknown;
  installSite?: unknown;
  installTimeline?: unknown;
  customerProfile?: unknown;
  courtCountBand?: unknown;
  adSurface?: unknown;
  /** "lenient" (intake, içe aktarma): geçersiz kod lead'i durdurmaz, alan düşer (`extraAnswers.dropped_fields`). */
  parseMode?: "strict" | "lenient";
  /** "drop": bozuk telefon + geçerli e-posta → telefon boş, ham değer `extraAnswers.phone_raw`. */
  invalidPhone?: "reject" | "drop";
  /** Temas geçmişi bilinmeyen eski kayıt (eski liste aktarımı). */
  contactHistoryUnknown?: boolean;
  /**
   * Intake: eşleşen kişinin Excel'den gelen açık lead'i varsa ve kampanya aynı ya da boşsa yeni lead açılmaz; boş
   * alanlar doldurulur, platform kimliği yazılır [M-I12][K-M15].
   */
  adoptImportLead?: boolean;
  /**
   * Intake: aynı kişi (e-posta ya da telefon) formu yeniden doldurduysa ve açık lead'i varsa yeni lead açılmaz;
   * gönderim o lead'e işlenir (boş alanlar dolar, gönderim `extra_answers.repeat_submissions`'a yazılır) ve
   * sorumluya "Formu tekrar doldurdu" işi açılır. Lead'i kapanmış kişi için yeni lead açılır.
   */
  mergeRepeatSubmission?: boolean;
  /** Tekrar gönderim işinin notunda görünen kaynak adı (platform adını intake verir); yoksa kaynak kodu. */
  sourceLabel?: string;
  /**
   * Geçmiş kayıt aktarımı (form tablosunun eski satırları): "yeni lead" bildirimi (zil, e-posta, push) gitmez ve
   * reklam platformlarına outbox satırı açılmaz. Bölge ataması ve işlem günlüğü aynen çalışır.
   */
  silent?: boolean;
}

/** Tekrar form gönderiminde açılan işin konusu; açık bir tane varken ikincisi açılmaz. */
export const RESUBMIT_SUBJECT = "Formu tekrar doldurdu";
/** `extra_answers.repeat_submissions` en çok bu kadar gönderim tutar (en yeniler kalır). */
const REPEAT_SUBMISSIONS_KEPT = 20;

type Outcome = CreateLeadResult & { domainEvents: DomainEvent[] };

/** Elle açılışta aynı kişinin açık lead'i var: yeni lead açılmaz. */
export const LEAD_DUPLICATE = "lead.duplicate";
/** Elle açılışta aynı kişinin yalnız kapanmış lead'i var: yeni lead `confirmAfterClosed` ile açılır. */
export const LEAD_DUPLICATE_CLOSED = "lead.duplicate_closed";

const ANSWER_LABELS = {
  installSite: "Kurulum yeri",
  installTimeline: "Kurulum zamanı",
  customerProfile: "Müşteri profili",
  courtCountBand: "Kort sayısı aralığı",
  courtCount: "Kort sayısı",
} as const;

/** Bir form gönderiminin mevcut lead'e işlenen kısmı (benimseme ve tekrar gönderim ortak). */
interface Submission {
  email: Email | null;
  phone: PhoneNumber | null;
  campaignName: string | null;
  platformLeadId: string | null;
  source: LeadSource;
  attribution: Partial<LeadAttribution> | null;
  consents: readonly ConsentInput[];
  fields: Partial<LeadFields>;
}

export interface CreateLeadResult {
  lead: Lead;
  /** false: aynı platform kimliği zaten vardı, yeni kayıt açılmadı. */
  created: boolean;
  /** true: kişi e-posta/telefonla eşleşti, yeni lead mevcut kişiye bağlandı. */
  personMatched: boolean;
  /** true: Excel'den gelen açık lead benimsendi (yeni lead açılmadı). */
  adopted?: boolean;
  /** true: kişi formu yeniden doldurdu, gönderim açık lead'ine işlendi (yeni lead açılmadı). */
  merged?: boolean;
}

/**
 * Lead oluşturma (manuel ve, Faz 2'de, reklam kaynaklı). Mükerrer kontrolü iki katmanlı:
 * (1) kaynak + platform kimliği → aynı lead, (2) normalize e-posta/telefon → aynı kişi, yeni lead.
 * NEW aşama olayı sistem kaynaklı yazılır ve etkin platformlara outbox satırı açılır (NEW de gönderilir).
 */
export class CreateLead {
  constructor(private readonly deps: UseCaseDeps) {}

  async execute(input: CreateLeadInput): Promise<Result<CreateLeadResult, RuleError>> {
    const fullName = (input.fullName ?? "").trim();
    if (!fullName) return err(new RuleError("lead.name_required", "Ad soyad zorunlu.", {}));

    const country = (input.country ?? "").trim().toUpperCase() || null;
    if (country && !/^[A-Z]{2}$/.test(country)) {
      return err(new RuleError("lead.country_invalid", "Ülke ISO-3166 iki harfli kod olmalı.", { country }));
    }

    let email: Email | null = null;
    if ((input.email ?? "").trim()) {
      const r = Email.parse(input.email ?? "");
      if (!r.ok) return r;
      email = r.value;
    }
    let phone: PhoneNumber | null = null;
    let phoneRaw: string | null = null;
    if ((input.phone ?? "").trim()) {
      const r = PhoneNumber.parse(input.phone ?? "", country ?? undefined);
      if (r.ok) phone = r.value;
      else if (input.invalidPhone === "drop" && email) phoneRaw = String(input.phone).trim().slice(0, 64);
      else return r;
    }
    if (!email && !phone) {
      return err(new RuleError("lead.contact_required", "E-posta ya da telefon zorunlu.", {}));
    }

    let platformId: PlatformLeadId | null = null;
    if (input.platformLeadId != null && input.platformLeadId !== "") {
      const r = PlatformLeadId.parse(input.platformLeadId);
      if (!r.ok) return r;
      platformId = r.value;
    }
    if (!platformId && input.source !== "manual" && input.source !== "import" && input.source !== "campaign_sheet") {
      return err(
        new RuleError("lead.platform_id_required", "Reklam kaynaklı lead için platform kimliği zorunlu.", {
          source: input.source,
        }),
      );
    }
    const consentsR = parseConsents(input.consents ?? []);
    if (!consentsR.ok) return consentsR;
    const consentInputs = consentsR.value;

    // Faz 7g: satışçı oluştururken fırsat alanı, ürün ya da form cevabı veremez (7e ile tutarlı).
    if (input.actor && !input.actor.isAdmin) {
      const given = REP_FORBIDDEN_CREATE.filter((k) => !isBlank(input[k]));
      if (Array.isArray(input.products) && input.products.length > 0) given.push("products" as never);
      // Sorumlu alanını api katmanı yalnız yöneticiden geçirir; burada yalnız alanlar denetlenir.
      if (given.length) {
        return err(
          new RuleError(ADMIN_ONLY, "Bu alanları yalnız yönetici girebilir.", { what: "lead_create", fields: given }),
        );
      }
    }
    if (input.customerStatus !== undefined && input.customerStatus !== null && input.customerStatus !== "") {
      if (!isCustomerStatus(input.customerStatus)) {
        if (input.parseMode !== "lenient") {
          return err(
            new RuleError("lead.customer_status", "Müşteri durumu listede yok.", {
              customerStatus: input.customerStatus,
            }),
          );
        }
      }
    }
    const customerStatus = isCustomerStatus(input.customerStatus) ? input.customerStatus : null;
    // "İlgisiz" lead açık aşamada tutulmaz (2026-12-03): lead açıldıktan sonra `SetCustomerStatus` ile, notla yazılır.
    if (statusNeedsLost(customerStatus, "NEW")) {
      return err(new RuleError("status.lost_required", "İlgisiz lead Kaybedildi olur: kayıp nedeni ve not girin.", {}));
    }
    const rawFields: Record<string, unknown> = {
      courtCount: input.courtCount ?? null,
      courtModel: input.courtModel ?? "",
      expectedCloseDate: input.expectedCloseDate ?? null,
      organizationId: input.organizationId ?? null,
    };
    for (const k of [
      "products",
      "installSite",
      "installTimeline",
      "customerProfile",
      "courtCountBand",
      "adSurface",
    ] as const) {
      if (input[k] !== undefined) rawFields[k] = input[k];
    }
    let fields: Partial<LeadFields>;
    const dropped: { key: string; raw: unknown }[] = [];
    if (input.parseMode === "lenient") {
      const r = parseLeadFieldsLenient(rawFields);
      fields = r.fields;
      dropped.push(...r.dropped);
    } else {
      const fieldsR = parseLeadFields(rawFields);
      if (!fieldsR.ok) return fieldsR;
      fields = fieldsR.value;
    }
    if (fields.products?.length) {
      const catalog = await this.deps.uow.run((r) => r.products.list());
      const refs = checkCatalogRefs(fields.products, [], catalog);
      if (!refs.ok) {
        if (input.parseMode !== "lenient") return refs;
        dropped.push({ key: "products", raw: JSON.stringify(fields.products) });
        delete fields.products;
      }
    }
    if (fields.organizationId) {
      const org = await this.deps.uow.run((r) => r.organizations.findById(fields.organizationId!));
      if (!org) {
        return err(
          new RuleError("lead.organization_not_found", "Kuruluş bulunamadı.", {
            organizationId: fields.organizationId,
          }),
        );
      }
    }

    const { clock, ids, platforms, uow } = this.deps;
    const unavailable = (await this.deps.team?.inactiveUserIds?.()) ?? null;
    const extraAnswers: Record<string, unknown> = { ...(input.extraAnswers ?? {}) };
    if (phoneRaw) extraAnswers["phone_raw"] = phoneRaw;
    if (dropped.length)
      extraAnswers["dropped_fields"] = dropped.map((d) => ({ key: d.key, raw: String(d.raw).slice(0, 200) }));

    const outcome = await uow.run(async (repos): Promise<Outcome | RuleError> => {
      if (input.source === "manual") {
        const duplicate = await this.findDuplicate(repos, input, email, phone);
        if (duplicate) return duplicate;
      }
      if (platformId) {
        const existing = await repos.leads.findByPlatformId(input.source, platformId.value);
        if (existing) return { lead: existing, created: false, personMatched: false, domainEvents: [] };
      }
      const submission: Submission = {
        email,
        phone,
        campaignName: input.campaign?.campaignName ?? null,
        platformLeadId: platformId?.value ?? null,
        source: input.source,
        attribution: input.attribution ?? null,
        consents: consentInputs,
        fields,
      };
      if (input.adoptImportLead) {
        const adopted = await this.adopt(repos, submission);
        if (adopted) return { lead: adopted, created: false, personMatched: true, adopted: true, domainEvents: [] };
      }

      const now = clock.now();
      const submitted = input.createdAt;
      const createdAt =
        submitted && !Number.isNaN(submitted.getTime()) && submitted.getTime() <= now.getTime() ? submitted : now;
      if (input.mergeRepeatSubmission) {
        const merged = await this.absorb(repos, submission, {
          isTest: input.isTest ?? false,
          formId: input.formId ?? null,
          sourceLabel: (input.sourceLabel ?? "").trim() || input.source,
          submittedAt: createdAt,
          message: (input.notes ?? "").trim(),
          text: {
            city: (input.city ?? "").trim(),
            company: (input.company ?? "").trim(),
            productInterest: (input.productInterest ?? "").trim(),
          },
        });
        if (merged) {
          const resubmitted: DomainEvent = {
            type: "LeadFormResubmitted",
            leadId: merged.id,
            assignedUserId: merged.assignedUserId,
            occurredAt: now,
          };
          return { lead: merged, created: false, personMatched: true, merged: true, domainEvents: [resubmitted] };
        }
      }
      const { person, matched } = await this.findOrCreatePerson(repos, {
        fullName,
        email,
        phone,
        country,
        company: input.company ?? "",
        now,
      });
      const { userId: assignedUserId, pooledForUserId } = await this.resolveAssignment(
        repos,
        input,
        country,
        unavailable,
      );

      const lead: Lead = {
        id: ids.next(),
        source: input.source,
        platformLeadId: platformId?.value ?? null,
        formId: input.formId ?? null,
        personId: person.id,
        fullName,
        email: email?.value ?? null,
        phoneE164: phone?.e164 ?? null,
        country,
        city: (input.city ?? "").trim(),
        company: (input.company ?? "").trim(),
        productInterest: (input.productInterest ?? "").trim(),
        campaign: { ...EMPTY_CAMPAIGN, ...(input.campaign ?? {}) },
        assignedUserId,
        currentStage: "NEW",
        isTest: input.isTest ?? false,
        notes: (input.notes ?? "").trim(),
        extraAnswers,
        courtCount: fields.courtCount ?? null,
        courtModel: fields.courtModel ?? "",
        expectedCloseDate: fields.expectedCloseDate ?? null,
        organizationId: fields.organizationId ?? null,
        // Satış takip alanları (Faz 7g).
        ...emptyTrackingFields(),
        customerStatus,
        ...(fields.products ? { products: fields.products } : {}),
        installSite: fields.installSite ?? null,
        installTimeline: fields.installTimeline ?? null,
        customerProfile: fields.customerProfile ?? null,
        courtCountBand: fields.courtCountBand ?? null,
        adSurface: fields.adSurface ?? null,
        contactHistoryUnknown: input.contactHistoryUnknown === true,
        createdAt,
        updatedAt: now,
      };
      await repos.leads.insert(lead);
      if (input.attribution && hasAttribution(input.attribution)) {
        await repos.leads.saveAttribution(lead.id, { ...EMPTY_ATTRIBUTION, ...input.attribution });
      }
      if (consentInputs.length) {
        const rows: LeadConsent[] = consentInputs.map((c) => ({
          id: ids.next(),
          leadId: lead.id,
          type: c.type,
          granted: c.granted,
          textVersion: c.textVersion ?? "",
          grantedAt: c.grantedAt ?? createdAt,
        }));
        await repos.leads.saveConsents(rows);
      }

      const event: StageEvent = {
        id: ids.next(),
        leadId: lead.id,
        changeId: ids.next(),
        stageCode: "NEW",
        // "Yeni lead" platforma gönderim anıyla gider; outbox bekleme süresi yine işleme anından sayılır.
        occurredAt: createdAt,
        sequence: 1,
        actorUserId: input.actor?.userId ?? null,
        origin: "system",
        value: null,
        lostReasonCode: null,
        qualificationAnswers: null,
        undoneAt: null,
      };
      await repos.stageEvents.insert(event);
      if (!lead.isTest && !input.silent) {
        for (const provider of platforms.enabledProviders()) {
          await repos.outbox.enqueue(event.id, provider, new Date(now.getTime() + this.deps.undoWindowMs));
        }
      }

      const domainEvents: DomainEvent[] = [
        {
          type: "LeadCreated",
          leadId: lead.id,
          personId: person.id,
          source: lead.source,
          assignedUserId,
          actorUserId: input.actor?.userId ?? null,
          ...(pooledForUserId ? { pooledForUserId } : {}),
          occurredAt: now,
        },
      ];
      if (assignedUserId) {
        domainEvents.push({
          type: "LeadAssigned",
          leadId: lead.id,
          from: null,
          to: assignedUserId,
          actorUserId: input.actor?.userId ?? null,
          occurredAt: now,
        });
      }
      await this.deps.actions?.record({ actor: input.actor, action: "lead.created", lead }, repos);
      return { lead, created: true, personMatched: matched, domainEvents: input.silent ? [] : domainEvents };
    });

    if (outcome instanceof RuleError) {
      this.deps.logger.info("mükerrer elle lead engellendi", { leadId: outcome.details["leadId"], code: outcome.code });
      return err(outcome);
    }
    if (outcome.domainEvents.length) await this.deps.events.publish(outcome.domainEvents);
    this.deps.logger.info(
      outcome.adopted
        ? "Excel lead'i benimsendi"
        : outcome.merged
          ? "tekrar form gönderimi açık lead'e işlendi"
          : outcome.created
            ? "lead oluşturuldu"
            : "lead zaten vardı",
      {
        leadId: outcome.lead.id,
        source: input.source,
        personMatched: outcome.personMatched,
        assignedUserId: outcome.lead.assignedUserId,
      },
    );
    return ok({
      lead: outcome.lead,
      created: outcome.created,
      personMatched: outcome.personMatched,
      ...(outcome.adopted ? { adopted: true } : {}),
      ...(outcome.merged ? { merged: true } : {}),
    });
  }

  /**
   * Elle açılan lead mükerrer olmasın (2026-12-01): aynı e-posta ya da telefonla (lead'in kendisi, kişi kaydı ya da
   * birleştirilmiş kişi) silinmemiş bir lead varsa yeni lead açılmaz. Açık lead varsa ret; yalnız kapanmış lead varsa
   * kullanıcı onaylarsa açılır (kazanılan/kaybedilen lead yeniden açılamadığı için yeni iş yeni lead'dir). Test lead'i
   * yalnız test lead'iyle karşılaştırılır. Hata, ekranın "Mevcut lead'i aç" diyebilmesi için lead kimliğini taşır.
   */
  private async findDuplicate(
    repos: Repositories,
    input: CreateLeadInput,
    email: Email | null,
    phone: PhoneNumber | null,
  ): Promise<RuleError | null> {
    const isTest = input.isTest ?? false;
    const same = (await repos.leads.findByContact(email?.value ?? null, phone?.e164 ?? null)).filter(
      (l) => l.isTest === isTest,
    );
    const open = same.find((l) => !isTerminal(l.currentStage));
    const existing = open ?? same[0];
    if (!existing || (!open && input.confirmAfterClosed === true)) return null;
    const details = {
      leadId: existing.id,
      stage: existing.currentStage,
      assignedUserId: existing.assignedUserId,
      createdAt: existing.createdAt.toISOString(),
      canOpen: input.actor ? canSee(existing, input.actor) : true,
    };
    return open
      ? new RuleError(LEAD_DUPLICATE, "Bu kişinin zaten açık bir lead'i var; yeni lead açılmadı.", details)
      : new RuleError(
          LEAD_DUPLICATE_CLOSED,
          "Bu kişinin kapanmış bir lead'i var; yeni lead için onay gerekir.",
          details,
        );
  }

  /**
   * Excel'den gelen açık lead'i benimseme: aynı kişi, `extra_answers.excel_no` var, aşama açık, kampanya aynı ya da
   * boş. Boş alanlar doldurulur (esnek), platform kimliği `extra_answers.platform_lead_id`'ye yazılır.
   */
  private async adopt(repos: Repositories, a: Submission): Promise<Lead | null> {
    const person = await repos.persons.findByEmailOrPhone(a.email?.value ?? null, a.phone?.e164 ?? null);
    if (!person) return null;
    const candidates = (await repos.leads.list({ personId: person.id, includeTest: true })).filter(
      (l) =>
        // Excel aktarımı ya da form tablosu eşitlemesinden gelen açık lead (gerçek platform kimliği henüz yok).
        ("excel_no" in l.extraAnswers || "sheet_key" in l.extraAnswers) &&
        !isTerminal(l.currentStage) &&
        (!l.campaign.campaignName || !a.campaignName || l.campaign.campaignName === a.campaignName),
    );
    const lead = candidates[0];
    if (!lead) return null;
    return this.applySubmission(repos, lead, a, this.deps.clock.now());
  }

  /**
   * Tekrar form gönderimi: kişinin açık lead'i varsa (en yenisi) gönderim ona işlenir. Kampanya farklı olsa da aynı
   * lead'dir: satışçı aynı kişiyi iki ayrı lead olarak yürütmez. Test gönderimi yalnız test lead'iyle eşleşir.
   * Geri bildirim kimliği lead'in ilk gönderimi olarak kalır; bu gönderimin platform kimliği
   * `extra_answers.repeat_submissions`'ta saklanır.
   */
  private async absorb(
    repos: Repositories,
    a: Submission,
    s: {
      isTest: boolean;
      formId: string | null;
      sourceLabel: string;
      submittedAt: Date;
      message: string;
      text: Pick<LeadFields, "city" | "company" | "productInterest">;
    },
  ): Promise<Lead | null> {
    const person = await repos.persons.findByEmailOrPhone(a.email?.value ?? null, a.phone?.e164 ?? null);
    if (!person) return null;
    const open = (await repos.leads.list({ personId: person.id, includeTest: true }))
      .filter((l) => !isTerminal(l.currentStage) && l.isTest === s.isTest)
      .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
    const before = open[0];
    if (!before) return null;
    const now = this.deps.clock.now();
    // İçe aktarılan lead'in platform kimliği yoktur; ilk reklam gönderimi geri bildirim kimliği olur (feedbackIdentity).
    let lead = await this.applySubmission(repos, before, a, now, before.source === "import");

    // Lead'de boş olan metin ve iletişim alanları bu gönderimden dolar; dolu alan değişmez (CRM esastır).
    const text: Partial<LeadFields> = {};
    for (const k of ["city", "company", "productInterest"] as const) {
      if (!lead[k] && s.text[k]) text[k] = s.text[k];
    }
    if (Object.keys(text).length) {
      await repos.leads.updateFields(lead.id, text, now);
      lead = { ...lead, ...text };
    }
    const email = lead.email ?? a.email?.value ?? null;
    const phoneE164 = lead.phoneE164 ?? a.phone?.e164 ?? null;
    if (email !== lead.email || phoneE164 !== lead.phoneE164) {
      await repos.leads.updateIdentity(lead.id, { fullName: lead.fullName, email, phoneE164 }, now);
      lead = { ...lead, email, phoneE164 };
    }

    const earlier = Array.isArray(lead.extraAnswers["repeat_submissions"])
      ? (lead.extraAnswers["repeat_submissions"] as unknown[])
      : [];
    const count = Number(lead.extraAnswers["form_resubmissions"]) || earlier.length;
    const history = {
      form_resubmissions: count + 1,
      repeat_submissions: [
        ...earlier,
        {
          at: s.submittedAt.toISOString(),
          source: a.source,
          platform_lead_id: a.platformLeadId,
          form_id: s.formId,
          campaign: a.campaignName,
        },
      ].slice(-REPEAT_SUBMISSIONS_KEPT),
    };
    await repos.leads.mergeExtraAnswers(lead.id, history, now);
    lead = { ...lead, extraAnswers: { ...lead.extraAnswers, ...history }, updatedAt: now };

    // Sorumlu "Bugün"de görsün: açık bir "Formu tekrar doldurdu" işi yoksa şimdi vadeli bir arama açılır.
    const pending = tasksAfterReturn(
      await repos.activities.listOpenByLeads([lead.id]),
      await repos.stageEvents.listByLead(lead.id),
    ).some((x) => x.autoCreated && x.subject === RESUBMIT_SUBJECT);
    if (!pending) {
      const lines = [`Kaynak: ${s.sourceLabel}${a.campaignName ? ` · Kampanya: ${a.campaignName}` : ""}`];
      if (s.message) lines.push(`Mesaj: ${s.message}`);
      for (const k of Object.keys(ANSWER_LABELS) as (keyof typeof ANSWER_LABELS)[]) {
        const given = a.fields[k];
        if (given != null && before[k] != null && given !== before[k]) {
          lines.push(`${ANSWER_LABELS[k]}: ${String(given)} (kayıtlı: ${String(before[k])})`);
        }
      }
      await repos.activities.insert({
        id: this.deps.ids.next(),
        leadId: lead.id,
        type: "call",
        subject: RESUBMIT_SUBJECT,
        dueAt: now,
        doneAt: null,
        notes: lines.join("\n").slice(0, 4000),
        autoCreated: true,
        createdByChangeId: null,
        createdByUserId: null,
        legacyId: null,
        ...NO_CONTACT_FIELDS,
        createdAt: now,
        updatedAt: now,
      });
    }
    return lead;
  }

  /** Gönderimi mevcut lead'e işler: boş form alanları, geri bildirim kimliği, eşleştirme anahtarları, onaylar. */
  private async applySubmission(
    repos: Repositories,
    lead: Lead,
    a: Submission,
    now: Date,
    writeIdentity = true,
  ): Promise<Lead> {
    const fill: Partial<LeadFields> = {};
    for (const k of ["installSite", "installTimeline", "customerProfile", "courtCountBand", "adSurface"] as const) {
      if (lead[k] === null && a.fields[k] != null) (fill as Record<string, unknown>)[k] = a.fields[k];
    }
    if (lead.courtCount === null && a.fields.courtCount != null) {
      fill.courtCount = a.fields.courtCount;
    }
    if (Object.keys(fill).length) await repos.leads.updateFields(lead.id, fill, now);
    // Geri bildirim kimliği (feedbackIdentity): ilk benimseyen reklam kaydı kalır; `source` yine `import`.
    const identity: Record<string, unknown> = {};
    // `writeIdentity` kapalı: kendi kimliği olan (reklam) ya da elle açılan lead'in geri bildirim kimliği değişmez.
    if (writeIdentity && isAdSource(a.source) && !isAdSource(lead.extraAnswers["platform_source"])) {
      identity["platform_source"] = a.source;
      if (a.platformLeadId) identity["platform_lead_id"] = a.platformLeadId;
    } else if (writeIdentity && a.platformLeadId && !("platform_lead_id" in lead.extraAnswers)) {
      identity["platform_lead_id"] = a.platformLeadId;
    }
    if (Object.keys(identity).length) await repos.leads.mergeExtraAnswers(lead.id, identity, now);
    // Eşleştirme anahtarları ve onaylar da lead'e yazılır (yoksa): site formu lead'i bunlar olmadan gönderilemez.
    if (a.attribution && hasAttribution(a.attribution) && !(await repos.leads.findAttribution(lead.id))) {
      await repos.leads.saveAttribution(lead.id, { ...EMPTY_ATTRIBUTION, ...a.attribution });
    }
    if (a.consents.length) {
      const have = new Set((await repos.leads.findConsents(lead.id)).map((c) => c.type));
      const rows: LeadConsent[] = a.consents
        .filter((c) => !have.has(c.type))
        .map((c) => ({
          id: this.deps.ids.next(),
          leadId: lead.id,
          type: c.type,
          granted: c.granted,
          textVersion: c.textVersion ?? "",
          grantedAt: c.grantedAt ?? now,
        }));
      if (rows.length) await repos.leads.saveConsents(rows);
    }
    // Benimsemeden önce "elle/içe aktarım" diye atlanmış aşama olayları yeniden sıraya girer.
    if ("platform_source" in identity) {
      await repos.outbox.reviveSkipped(lead.id, "manual_source", new Date(now.getTime() + this.deps.undoWindowMs));
    }
    return { ...lead, ...fill, extraAnswers: { ...lead.extraAnswers, ...identity }, updatedAt: now };
  }

  private async findOrCreatePerson(
    repos: Repositories,
    p: {
      fullName: string;
      email: Email | null;
      phone: PhoneNumber | null;
      country: string | null;
      company: string;
      now: Date;
    },
  ): Promise<{ person: Person; matched: boolean }> {
    const existing = await repos.persons.findByEmailOrPhone(p.email?.value ?? null, p.phone?.e164 ?? null);
    if (existing) return { person: existing, matched: true };
    const person: Person = {
      id: this.deps.ids.next(),
      fullName: p.fullName,
      emailNormalized: p.email?.value ?? null,
      phoneE164: p.phone?.e164 ?? null,
      country: p.country,
      company: p.company.trim(),
      organizationId: null,
      mergedIntoId: null,
      createdAt: p.now,
    };
    await repos.persons.insert(person);
    return { person, matched: false };
  }

  /**
   * Öncelik: açık atama > elle açan satışçı (admin değilse) > ülke kuralı > havuz. Faz 7g (D7): pasif kural
   * kullanıcısı atlanır (yedeğe ya da havuza); dizin bilinmiyorsa (null) süzme yapılmaz (fail-open).
   * 2026-12-10: kural sahibi tatildeyse lead ortak havuza düşer ve `pooledForUserId` ile işaretlenir (ekip haber
   * alır). Açık atama (yönetici seçimi, içe aktarma) ve satışçının kendi açtığı lead tatile bakmaz.
   */
  private async resolveAssignment(
    repos: Repositories,
    input: CreateLeadInput,
    country: string | null,
    unavailable: ReadonlySet<string> | null,
  ): Promise<AssigneeChoice> {
    if (input.assignedUserId !== undefined) return { userId: input.assignedUserId, pooledForUserId: null };
    if (input.actor && !input.actor.isAdmin) return { userId: input.actor.userId, pooledForUserId: null };
    const today = calendarDay(this.deps.clock.now(), this.deps.timeZone);
    return chooseAssignee(
      country,
      await repos.territories.all(),
      unavailable ?? new Set(),
      await repos.vacations.activeUserIds(today),
    );
  }
}
