import { queryOne, type Queryable } from "../../shared/db";
import type { IdGenerator } from "../../shared/kernel";
import { filterValues } from "../domain";
import type {
  Lead,
  LeadFields,
  LeadListFilter,
  LeadRepository,
  PersonListFilter,
  LostReasonSource,
  OutboxWriter,
  ProductCatalogRepository,
  Person,
  PersonRepository,
  StageCode,
  StageEvent,
  StageEventRepository,
  TerritoryRule,
  TerritoryRuleSource,
} from "../domain";
import {
  attributionFromRow,
  consentFromRow,
  leadFromRow,
  personFromRow,
  stageEventFromRow,
  type AttributionRow,
  type ConsentRow,
  type LeadRow,
  type PersonRow,
  type StageEventRow,
} from "./rows";

const LEAD_COLS =
  "id, source, platform_lead_id, form_id, person_id, full_name, email, phone_e164, country, city, company, product_interest, " +
  "campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, assigned_user_id, current_stage, is_test, notes, extra_answers, " +
  "court_count, court_model, expected_close_date, organization_id, " +
  // Faz 7g (migration 0012): müşteri durumu, form cevapları, reklam yüzeyi, kontrol edilen uyarılar, eski kayıt.
  // Ürünler (migration 0017): `products` jsonb; eski qty_*/roof_* sütunları yalnız yedek, okunmaz ve yazılmaz.
  "customer_status, products, " +
  "install_site, install_timeline, customer_profile, court_count_band, ad_surface, checked_warnings, contact_history_unknown, " +
  // Migration 0020: müşteriye özel çalışma para birimi.
  "currency, created_at, updated_at";
/** Okurken tarih sütunu metin olarak gelir (rows.ts: LeadRow.expected_close_date). */
/** Okurken silme bilgisi de gelir (migration 0024); yazarken (`LEAD_COLS`) silme sütunlarına dokunulmaz. */
const LEAD_SELECT =
  LEAD_COLS.replace("expected_close_date", "expected_close_date::text AS expected_close_date") +
  ", deleted_at, deleted_by, delete_reason";
const LEAD_PLACEHOLDERS = LEAD_COLS.split(",")
  .map((c, i) => (c.trim() === "checked_warnings" ? `$${i + 1}::text[]` : `$${i + 1}`))
  .join(",");

const FIELD_COLUMN: Record<Exclude<keyof LeadFields, "products">, string> = {
  courtCount: "court_count",
  courtModel: "court_model",
  expectedCloseDate: "expected_close_date",
  company: "company",
  city: "city",
  productInterest: "product_interest",
  notes: "notes",
  organizationId: "organization_id",
  // Faz 7g.
  country: "country",
  installSite: "install_site",
  installTimeline: "install_timeline",
  customerProfile: "customer_profile",
  courtCountBand: "court_count_band",
  adSurface: "ad_surface",
  currency: "currency",
};
const PERSON_COLS =
  "id, full_name, email_normalized, phone_e164, country, company, organization_id, created_at, merged_into_id";

export function pgLeadRepository(q: Queryable): LeadRepository {
  return {
    async findById(id) {
      const r = await queryOne<LeadRow>(q, `SELECT ${LEAD_SELECT} FROM leads WHERE id = $1 AND deleted_at IS NULL`, [
        id,
      ]);
      return r && leadFromRow(r);
    },
    async findByIdIncludingDeleted(id) {
      const r = await queryOne<LeadRow>(q, `SELECT ${LEAD_SELECT} FROM leads WHERE id = $1`, [id]);
      return r && leadFromRow(r);
    },
    async listDeleted() {
      return (
        await q.query<LeadRow>(
          `SELECT ${LEAD_SELECT} FROM leads WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, id`,
        )
      ).map(leadFromRow);
    },
    async markDeleted(id, d, updatedAt) {
      await q.query(
        "UPDATE leads SET deleted_at = $2, deleted_by = $3, delete_reason = $4, updated_at = $5 WHERE id = $1",
        [id, d.at, d.by, d.reason, updatedAt],
      );
    },
    async restore(id, updatedAt) {
      await q.query(
        "UPDATE leads SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = $2 WHERE id = $1",
        [id, updatedAt],
      );
    },
    async findByPlatformId(source, platformLeadId) {
      const r = await queryOne<LeadRow>(
        q,
        `SELECT ${LEAD_SELECT} FROM leads WHERE source = $1 AND platform_lead_id = $2`,
        [source, platformLeadId],
      );
      return r && leadFromRow(r);
    },
    async findByContact(email, phone) {
      if (!email && !phone) return [];
      const rows = await q.query<LeadRow>(
        `SELECT ${LEAD_SELECT} FROM leads
          WHERE deleted_at IS NULL
            AND (($1::text IS NOT NULL AND lower(email) = $1)
              OR ($2::text IS NOT NULL AND phone_e164 = $2)
              OR person_id IN (
                   SELECT p.id FROM persons p
                    WHERE ($1::text IS NOT NULL AND p.email_normalized = $1)
                       OR ($2::text IS NOT NULL AND p.phone_e164 = $2)
                   UNION
                   SELECT p.merged_into_id FROM persons p
                    WHERE p.merged_into_id IS NOT NULL
                      AND (($1::text IS NOT NULL AND p.email_normalized = $1)
                        OR ($2::text IS NOT NULL AND p.phone_e164 = $2))))
          ORDER BY created_at DESC, id`,
        [email ? email.toLowerCase() : null, phone],
      );
      return rows.map(leadFromRow);
    },
    async list(f: LeadListFilter) {
      const where: string[] = ["deleted_at IS NULL"];
      const params: unknown[] = [];
      const p = (v: unknown) => {
        params.push(v);
        return `$${params.length}`;
      };
      if (!f.includeTest) where.push("is_test = false");
      if (f.visibleTo) {
        where.push(`(assigned_user_id = ${p(f.visibleTo.userId)} OR assigned_user_id IS NULL)`);
      }
      // Çoklu değerli süzgeçler (Faz 7g): tek değer de liste gibi işlenir; `visibleTo` yukarıda aynen kalır.
      const stages = filterValues(f.stage);
      if (stages) where.push(`current_stage = ANY(${p([...stages])}::text[])`);
      const owners = filterValues(f.owner);
      if (owners) {
        const ids = owners.filter((o): o is string => o !== null);
        const parts = [
          ...(owners.includes(null) ? ["assigned_user_id IS NULL"] : []),
          ...(ids.length ? [`assigned_user_id = ANY(${p(ids)}::text[])`] : []),
        ];
        where.push(`(${parts.join(" OR ")})`);
      }
      const countries = filterValues(f.country);
      if (countries) where.push(`country = ANY(${p(countries.map((c) => c.toUpperCase()))}::bpchar[])`);
      if (f.organizationId) where.push(`organization_id = ${p(f.organizationId)}`);
      if (f.personId) where.push(`person_id = ${p(f.personId)}`);
      const sources = filterValues(f.source);
      if (sources) where.push(`source = ANY(${p([...sources])}::text[])`);
      if (f.search) {
        const like = p(`%${f.search.toLowerCase()}%`);
        where.push(
          `(lower(full_name) LIKE ${like} OR lower(coalesce(email,'')) LIKE ${like} OR lower(company) LIKE ${like} OR coalesce(phone_e164,'') LIKE ${like})`,
        );
      }
      if (f.scope === "excel") where.push("extra_answers ? 'excel_no'");
      if (f.campaign) where.push(`campaign_name = ${p(f.campaign)}`);
      const timelines = filterValues(f.installTimeline);
      if (timelines) where.push(`install_timeline = ANY(${p([...timelines])}::text[])`);
      if (f.createdFrom) where.push(`created_at >= ${p(f.createdFrom)}`);
      if (f.createdTo) where.push(`created_at < ${p(f.createdTo)}`);
      const sql = `SELECT ${LEAD_SELECT} FROM leads ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC, id ${
        f.limit ? `LIMIT ${p(f.limit)}` : ""
      }`;
      return (await q.query<LeadRow>(sql, params)).map(leadFromRow);
    },
    async insert(l: Lead) {
      await q.query(`INSERT INTO leads (${LEAD_COLS}) VALUES (${LEAD_PLACEHOLDERS})`, [
        l.id,
        l.source,
        l.platformLeadId,
        l.formId,
        l.personId,
        l.fullName,
        l.email,
        l.phoneE164,
        l.country,
        l.city,
        l.company,
        l.productInterest,
        l.campaign.campaignId,
        l.campaign.campaignName,
        l.campaign.adsetId,
        l.campaign.adsetName,
        l.campaign.adId,
        l.campaign.adName,
        l.assignedUserId,
        l.currentStage,
        l.isTest,
        l.notes,
        JSON.stringify(l.extraAnswers),
        l.courtCount,
        l.courtModel,
        l.expectedCloseDate,
        l.organizationId,
        l.customerStatus,
        JSON.stringify(l.products),
        l.installSite,
        l.installTimeline,
        l.customerProfile,
        l.courtCountBand,
        l.adSurface,
        [...l.checkedWarnings],
        l.contactHistoryUnknown,
        l.currency,
        l.createdAt,
        l.updatedAt,
      ]);
    },
    async updateIdentity(id, identity, updatedAt) {
      await q.query("UPDATE leads SET full_name = $2, email = $3, phone_e164 = $4, updated_at = $5 WHERE id = $1", [
        id,
        identity.fullName,
        identity.email,
        identity.phoneE164,
        updatedAt,
      ]);
    },
    async updateStage(id, stage: StageCode, updatedAt) {
      await q.query("UPDATE leads SET current_stage = $2, updated_at = $3 WHERE id = $1", [id, stage, updatedAt]);
    },
    async lostUntil(cutoff) {
      const rows = await q.query<{ id: string }>(
        `SELECT l.id FROM leads l JOIN lead_stage_events e ON e.lead_id = l.id
          WHERE l.current_stage = 'LOST' AND NOT l.is_test AND l.deleted_at IS NULL
            AND e.stage_code = 'LOST' AND e.undone_at IS NULL
          GROUP BY l.id HAVING max(e.occurred_at) <= $1
          ORDER BY max(e.occurred_at) DESC, l.id`,
        [cutoff],
      );
      return rows.map((r) => r.id);
    },
    async returnFromLost(id, updatedAt) {
      const rows = await q.query<{ id: string }>(
        `UPDATE leads SET current_stage = 'NEW', customer_status = NULL, updated_at = $2
          WHERE id = $1 AND current_stage = 'LOST' AND deleted_at IS NULL RETURNING id`,
        [id, updatedAt],
      );
      return rows.length > 0;
    },
    async updateAssignee(id, userId, updatedAt) {
      await q.query("UPDATE leads SET assigned_user_id = $2, updated_at = $3 WHERE id = $1", [id, userId, updatedAt]);
    },
    async claimFromPool(id, userId, updatedAt) {
      const rows = await q.query<{ id: string }>(
        "UPDATE leads SET assigned_user_id = $2, updated_at = $3 WHERE id = $1 AND assigned_user_id IS NULL RETURNING id",
        [id, userId, updatedAt],
      );
      return rows.length > 0;
    },
    async movePerson(fromPersonId, toPersonId, updatedAt) {
      const rows = await q.query<{ id: string }>(
        "UPDATE leads SET person_id = $2, updated_at = $3 WHERE person_id = $1 RETURNING id",
        [fromPersonId, toPersonId, updatedAt],
      );
      return rows.length;
    },
    async updateFields(id, fields, updatedAt) {
      const sets: string[] = [];
      const params: unknown[] = [id, updatedAt];
      for (const key of Object.keys(FIELD_COLUMN) as (keyof typeof FIELD_COLUMN)[]) {
        if (!(key in fields)) continue;
        params.push(fields[key] ?? null);
        sets.push(`${FIELD_COLUMN[key]} = $${params.length}`);
      }
      if (fields.products) {
        params.push(JSON.stringify(fields.products));
        sets.push(`products = $${params.length}::jsonb`);
      }
      if (!sets.length) return;
      await q.query(`UPDATE leads SET ${sets.join(", ")}, updated_at = $2 WHERE id = $1`, params);
    },
    async saveAttribution(leadId, a) {
      await q.query(
        `INSERT INTO lead_attribution (${ATTR_COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (lead_id) DO UPDATE SET gclid = EXCLUDED.gclid, gbraid = EXCLUDED.gbraid, wbraid = EXCLUDED.wbraid,
           fbclid = EXCLUDED.fbclid, fbc = EXCLUDED.fbc, fbp = EXCLUDED.fbp, utm_source = EXCLUDED.utm_source,
           utm_medium = EXCLUDED.utm_medium, utm_campaign = EXCLUDED.utm_campaign, utm_term = EXCLUDED.utm_term,
           utm_content = EXCLUDED.utm_content, landing_url = EXCLUDED.landing_url, click_at = EXCLUDED.click_at`,
        [
          leadId,
          a.gclid,
          a.gbraid,
          a.wbraid,
          a.fbclid,
          a.fbc,
          a.fbp,
          a.utmSource,
          a.utmMedium,
          a.utmCampaign,
          a.utmTerm,
          a.utmContent,
          a.landingUrl,
          a.clickAt,
        ],
      );
    },
    async findAttribution(leadId) {
      const r = await queryOne<AttributionRow>(q, `SELECT ${ATTR_COLS} FROM lead_attribution WHERE lead_id = $1`, [
        leadId,
      ]);
      return r && attributionFromRow(r);
    },
    async saveConsents(rows) {
      for (const c of rows) {
        await q.query(`INSERT INTO lead_consents (${CONSENT_COLS}) VALUES ($1,$2,$3,$4,$5,$6)`, [
          c.id,
          c.leadId,
          c.type,
          c.granted,
          c.textVersion,
          c.grantedAt,
        ]);
      }
    },
    async setCustomerStatus(id, status, updatedAt) {
      await q.query("UPDATE leads SET customer_status = $2, updated_at = $3 WHERE id = $1", [id, status, updatedAt]);
    },
    async setCheckedWarnings(id, codes, updatedAt) {
      await q.query("UPDATE leads SET checked_warnings = $2::text[], updated_at = $3 WHERE id = $1", [
        id,
        [...codes],
        updatedAt,
      ]);
    },
    async removeExtraAnswerKeys(id, keys, updatedAt) {
      if (!keys.length) return;
      await q.query("UPDATE leads SET extra_answers = extra_answers - $2::text[], updated_at = $3 WHERE id = $1", [
        id,
        [...keys],
        updatedAt,
      ]);
    },
    async mergeExtraAnswers(id, patch, updatedAt) {
      await q.query("UPDATE leads SET extra_answers = extra_answers || $2::jsonb, updated_at = $3 WHERE id = $1", [
        id,
        JSON.stringify(patch),
        updatedAt,
      ]);
    },
    async findConsents(leadId) {
      return (
        await q.query<ConsentRow>(
          `SELECT ${CONSENT_COLS} FROM lead_consents WHERE lead_id = $1 ORDER BY granted_at, consent_type`,
          [leadId],
        )
      ).map(consentFromRow);
    },
  };
}

const CONSENT_COLS = "id, lead_id, consent_type, granted, text_version, granted_at";

const ATTR_COLS =
  "lead_id, gclid, gbraid, wbraid, fbclid, fbc, fbp, utm_source, utm_medium, utm_campaign, utm_term, utm_content, landing_url, click_at";

const PERSON_PATCH_COLUMN = {
  fullName: "full_name",
  emailNormalized: "email_normalized",
  phoneE164: "phone_e164",
  country: "country",
  company: "company",
  organizationId: "organization_id",
} as const;

export function pgPersonRepository(q: Queryable): PersonRepository {
  return {
    async findById(id) {
      const r = await queryOne<PersonRow>(q, `SELECT ${PERSON_COLS} FROM persons WHERE id = $1`, [id]);
      return r && personFromRow(r);
    },
    async findByEmailOrPhone(email, phone) {
      if (!email && !phone) return undefined;
      const r = await queryOne<PersonRow>(
        q,
        `SELECT ${PERSON_COLS} FROM persons
          WHERE ($1::text IS NOT NULL AND email_normalized = $1) OR ($2::text IS NOT NULL AND phone_e164 = $2)
          ORDER BY created_at LIMIT 1`,
        [email, phone],
      );
      // Birleştirilmiş kişi hedefine çözülür (zincir yok: hedef birleştirilemez; yine de birkaç adım izlenir).
      let person = r && personFromRow(r);
      for (let hop = 0; person?.mergedIntoId && hop < 5; hop++) {
        const next = await queryOne<PersonRow>(q, `SELECT ${PERSON_COLS} FROM persons WHERE id = $1`, [
          person.mergedIntoId,
        ]);
        if (!next) break;
        person = personFromRow(next);
      }
      return person;
    },
    async markMerged(sourceId, targetId) {
      await q.query("UPDATE persons SET merged_into_id = $2 WHERE id = $1", [sourceId, targetId]);
    },
    async list(f: PersonListFilter) {
      const where: string[] = [];
      const params: unknown[] = [];
      const p = (v: unknown) => {
        params.push(v);
        return `$${params.length}`;
      };
      if (f.search) {
        const like = p(`%${f.search.toLowerCase()}%`);
        where.push(
          `(lower(full_name) LIKE ${like} OR lower(coalesce(email_normalized,'')) LIKE ${like} OR coalesce(phone_e164,'') LIKE ${like} OR lower(company) LIKE ${like})`,
        );
      }
      if (f.organizationId) where.push(`organization_id = ${p(f.organizationId)}`);
      if (!(f.includeMerged ?? Boolean(f.search))) where.push("merged_into_id IS NULL");
      const sql = `SELECT ${PERSON_COLS} FROM persons ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY full_name, id ${
        f.limit ? `LIMIT ${p(f.limit)}` : ""
      }`;
      return (await q.query<PersonRow>(sql, params)).map(personFromRow);
    },
    async insert(p: Person) {
      await q.query(`INSERT INTO persons (${PERSON_COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [
        p.id,
        p.fullName,
        p.emailNormalized,
        p.phoneE164,
        p.country,
        p.company,
        p.organizationId,
        p.createdAt,
        p.mergedIntoId,
      ]);
    },
    async update(id, patch) {
      const sets: string[] = [];
      const params: unknown[] = [id];
      for (const key of Object.keys(PERSON_PATCH_COLUMN) as (keyof typeof PERSON_PATCH_COLUMN)[]) {
        if (!(key in patch)) continue;
        params.push(patch[key] ?? null);
        sets.push(`${PERSON_PATCH_COLUMN[key]} = $${params.length}`);
      }
      if (!sets.length) return;
      await q.query(`UPDATE persons SET ${sets.join(", ")} WHERE id = $1`, params);
    },
  };
}

const EVENT_COLS =
  "id, lead_id, change_id, stage_code, occurred_at, sequence, actor_user_id, origin, value_amount, currency, lost_reason_code, qualification_answers, undone_at, qualification_details, lost_note";

export function pgStageEventRepository(q: Queryable): StageEventRepository {
  return {
    async listByLead(leadId) {
      return (
        await q.query<StageEventRow>(
          `SELECT ${EVENT_COLS} FROM lead_stage_events WHERE lead_id = $1 ORDER BY sequence`,
          [leadId],
        )
      ).map(stageEventFromRow);
    },
    async listByLeads(leadIds) {
      if (!leadIds.length) return [];
      return (
        await q.query<StageEventRow>(
          `SELECT ${EVENT_COLS} FROM lead_stage_events WHERE lead_id = ANY($1::uuid[]) ORDER BY lead_id, sequence`,
          [[...leadIds]],
        )
      ).map(stageEventFromRow);
    },
    async findByIds(ids) {
      if (!ids.length) return [];
      return (
        await q.query<StageEventRow>(
          `SELECT ${EVENT_COLS} FROM lead_stage_events WHERE id = ANY($1::uuid[]) ORDER BY occurred_at, sequence`,
          [[...ids]],
        )
      ).map(stageEventFromRow);
    },
    async listSince(since, sources) {
      if (!sources.length) return [];
      return (
        await q.query<StageEventRow>(
          `SELECT ${EVENT_COLS.split(", ")
            .map((c) => `e.${c}`)
            .join(", ")}
             FROM lead_stage_events e JOIN leads l ON l.id = e.lead_id
            WHERE (l.source = ANY($2::text[])
                   OR (l.source = 'import' AND l.extra_answers->>'platform_source' = ANY($2::text[])))
              AND l.is_test = false AND l.deleted_at IS NULL AND e.undone_at IS NULL AND e.occurred_at >= $1
            ORDER BY e.occurred_at, e.sequence`,
          [since, [...sources]],
        )
      ).map(stageEventFromRow);
    },
    async nextSequence(leadId) {
      const r = await queryOne<{ n: number | string }>(
        q,
        "SELECT coalesce(max(sequence), 0) + 1 AS n FROM lead_stage_events WHERE lead_id = $1",
        [leadId],
      );
      return Number(r?.n ?? 1);
    },
    async insert(e: StageEvent) {
      await q.query(
        `INSERT INTO lead_stage_events (${EVENT_COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          e.id,
          e.leadId,
          e.changeId,
          e.stageCode,
          e.occurredAt,
          e.sequence,
          e.actorUserId,
          e.origin,
          e.value?.amount ?? null,
          e.value?.currency ?? null,
          e.lostReasonCode,
          e.qualificationAnswers === null ? null : JSON.stringify(e.qualificationAnswers),
          e.undoneAt,
          e.qualificationDetails ? JSON.stringify(e.qualificationDetails) : null,
          e.lostNote ?? null,
        ],
      );
    },
    async markUndone(ids, undoneAt, byUserId) {
      await q.query(
        "UPDATE lead_stage_events SET undone_at = $2, undone_by_user_id = $3 WHERE id = ANY($1::uuid[]) AND undone_at IS NULL",
        [[...ids], undoneAt, byUserId],
      );
    },
  };
}

export function pgOutboxWriter(q: Queryable, ids: IdGenerator): OutboxWriter {
  return {
    async enqueue(stageEventId, provider, notBefore) {
      await q.query(
        `INSERT INTO outbound_conversion_events (id, stage_event_id, provider, status, next_attempt_at)
         VALUES ($1, $2, $3, 'pending', $4) ON CONFLICT (stage_event_id, provider) DO NOTHING`,
        [ids.next(), stageEventId, provider, notBefore],
      );
    },
    async skipForEvents(stageEventIds, reason) {
      await q.query(
        "UPDATE outbound_conversion_events SET status = 'skipped', skip_reason = $2 WHERE stage_event_id = ANY($1::uuid[]) AND status = 'pending'",
        [[...stageEventIds], reason],
      );
    },
    async reviveSkipped(leadId, reason, notBefore) {
      await q.query(
        `UPDATE outbound_conversion_events o
            SET status = 'pending', skip_reason = NULL, attempts = 0, next_attempt_at = $3, finished_at = NULL
           FROM lead_stage_events e
          WHERE e.id = o.stage_event_id AND e.lead_id = $1 AND o.status = 'skipped' AND o.skip_reason = $2
            AND e.undone_at IS NULL`,
        [leadId, reason, notBefore],
      );
    },
  };
}

export function pgTerritoryRuleSource(q: Queryable): TerritoryRuleSource {
  return {
    async all() {
      const rows = await q.query<{ country_code: string; assigned_user_id: string; fallback_user_id: string | null }>(
        "SELECT country_code, assigned_user_id, fallback_user_id FROM territory_rules",
      );
      return rows.map((r): TerritoryRule => ({
        countryCode: r.country_code,
        assignedUserId: r.assigned_user_id,
        fallbackUserId: r.fallback_user_id,
      }));
    },
    async upsert(rule, updatedAt) {
      await q.query(
        `INSERT INTO territory_rules (country_code, assigned_user_id, fallback_user_id, updated_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (country_code) DO UPDATE
           SET assigned_user_id = EXCLUDED.assigned_user_id, fallback_user_id = EXCLUDED.fallback_user_id,
               updated_at = EXCLUDED.updated_at`,
        [rule.countryCode.toUpperCase(), rule.assignedUserId, rule.fallbackUserId, updatedAt],
      );
    },
    async remove(countryCode) {
      const rows = await q.query<{ country_code: string }>(
        "DELETE FROM territory_rules WHERE country_code = $1 RETURNING country_code",
        [countryCode.toUpperCase()],
      );
      return rows.length > 0;
    },
  };
}

interface ProductRow extends Record<string, unknown> {
  id: number | string;
  name: string;
  active: boolean;
  sort_order: number | string;
}

export function pgProductCatalogRepository(q: Queryable): ProductCatalogRepository {
  return {
    async list() {
      return (
        await q.query<ProductRow>("SELECT id, name, active, sort_order FROM products ORDER BY sort_order, id")
      ).map((r) => ({ id: Number(r.id), name: r.name, active: r.active, sortOrder: Number(r.sort_order) }));
    },
    async apply(plan, order, at) {
      // Adı değişenler önce geçici ada alınır: iki ürünün adı yer değiştirirse tekil ad kuralı takılmasın.
      for (const r of plan.renamed) {
        await q.query("UPDATE products SET name = $2, updated_at = $3 WHERE id = $1", [r.id, `#${r.id}#${r.to}`, at]);
      }
      for (const r of plan.renamed) {
        await q.query("UPDATE products SET name = $2, updated_at = $3 WHERE id = $1", [r.id, r.to, at]);
      }
      if (plan.deactivated.length) {
        await q.query("UPDATE products SET active = false, updated_at = $2 WHERE id = ANY($1::int[])", [
          plan.deactivated.map((r) => r.id),
          at,
        ]);
      }
      if (plan.reactivated.length) {
        await q.query("UPDATE products SET active = true, updated_at = $2 WHERE id = ANY($1::int[])", [
          plan.reactivated.map((r) => r.id),
          at,
        ]);
      }
      // Sıra dosyadaki sıradır; dosyada olmayan (kalkan) ürünler sona iner.
      const added = new Set(plan.added.map((r) => r.id));
      for (const [i, r] of order.entries()) {
        if (added.has(r.id)) {
          await q.query(
            "INSERT INTO products (id, name, active, sort_order, created_at, updated_at) VALUES ($1, $2, true, $3, $4, $4)",
            [r.id, r.name, i + 1, at],
          );
        } else {
          await q.query("UPDATE products SET sort_order = $2 WHERE id = $1", [r.id, i + 1]);
        }
      }
      const inFile = order.map((r) => r.id);
      await q.query("UPDATE products SET sort_order = $2 + id WHERE NOT (id = ANY($1::int[]))", [inFile, order.length]);
    },
  };
}

export function pgLostReasonSource(q: Queryable): LostReasonSource {
  return {
    async activeCodes() {
      return (await q.query<{ code: string }>("SELECT code FROM lost_reasons WHERE is_active ORDER BY sort_order")).map(
        (r) => r.code,
      );
    },
  };
}
