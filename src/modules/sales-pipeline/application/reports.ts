import type { Result } from "../../shared/kernel";
import { RuleError, err, ok, weekRangeOf } from "../../shared/kernel";
import {
  DEFAULT_TIME_ZONE,
  buildLostCheckReport,
  buildReport,
  buildResponseReport,
  buildTeamReport,
  buildTrackingReport,
  contactRecordMissing,
  isLeadSource,
  isLegacyImport,
  isTerminal,
  leadTracking,
  summarizeContacts,
  type ContactAggregateRow,
  type Lead,
  type LeadSource,
  type LostCheckReport,
  type Report,
  type ResponseReport,
  type StageEvent,
  type TeamReport,
  type TrackingReport,
} from "../domain";
import { tasksByLeadAfterReturn } from "./activities";
import { parseDayRange } from "./contactQueries";
import { currentEurRates, type Actor, type UseCaseDeps } from "./types";

export interface ReportInputDto {
  actor: Actor;
  /** 1–36; verilmezse 12. */
  months?: number | undefined;
}

export interface TrackingReportInput {
  actor: Actor;
  /** YYYY-MM-DD, lead oluşturma günü (İstanbul), dahil. */
  from?: string | undefined;
  to?: string | undefined;
  source?: string | undefined;
  campaign?: string | undefined;
  /** Kullanıcı kimliği ya da "pool". */
  owner?: string | undefined;
  scope?: "excel" | undefined;
}

export interface TrackingReportResult extends TrackingReport {
  scope: {
    from: string | null;
    to: string | null;
    source: string | null;
    campaign: string | null;
    owner: string | null;
    scope: "excel" | null;
    /** Satışçı: yalnız kendi ve görebildiği havuz. */
    repScoped: boolean;
    counts: { all: number; excel: number };
  };
  /** Görünür lead'lerdeki farklı kampanya adları (süzgeç seçenekleri). */
  campaigns: string[];
}

export interface ResponseReportInput {
  actor: Actor;
  /** YYYY-MM-DD, lead oluşturma günü (İstanbul), dahil. */
  from?: string | undefined;
  to?: string | undefined;
  source?: string | undefined;
}

export interface ResponseReportResult extends ResponseReport {
  scope: { from: string | null; to: string | null; source: LeadSource | null; repScoped: boolean };
}

export interface LostCheckInput {
  actor: Actor;
  /** YYYY-MM-DD, kayıp günü (İstanbul), dahil. */
  from?: string | undefined;
  to?: string | undefined;
  /** Kaybedildi'yi işaretleyen kullanıcı. */
  owner?: string | undefined;
}

export interface LostCheckResult extends LostCheckReport {
  scope: { from: string | null; to: string | null; owner: string | null };
}

export interface TeamReportInput {
  actor: Actor;
  /** YYYY-MM-DD (İstanbul), dahil: lead oluşturma ve kazanma günü. */
  from?: string | undefined;
  to?: string | undefined;
}

export interface TeamReportResult extends TeamReport {
  scope: { from: string | null; to: string | null };
}

function groupByLead<T extends { leadId: string }>(rows: readonly T[]): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const r of rows) {
    const list = by.get(r.leadId);
    if (list) list.push(r);
    else by.set(r.leadId, [r]);
  }
  return by;
}

/**
 * Raporlar (Faz 6c): görünür lead'ler ve aşama olaylarından saf `buildReport` ile. Test lead'leri dışarıda.
 * Görünürlük pano ile aynı: satışçı kendi + havuz, admin hepsi. Faz 7g: Excel ÖZET RAPOR (`tracking`).
 */
export class ReportQueries {
  constructor(private readonly deps: UseCaseDeps) {}

  async summary(input: ReportInputDto): Promise<Report> {
    const months = Math.min(36, Math.max(1, Math.floor(input.months ?? 12)));
    const rates = await currentEurRates(this.deps);
    return this.deps.uow.run(async (repos) => {
      const visibleTo = input.actor.isAdmin ? undefined : { userId: input.actor.userId };
      const leads = await repos.leads.list({ visibleTo, includeTest: false });
      const events = await repos.stageEvents.listByLeads(leads.map((l) => l.id));
      return buildReport({
        leads,
        events,
        now: this.deps.clock.now(),
        months,
        timeZone: this.deps.timeZone,
        rates,
      });
    });
  }

  /**
   * Özet rapor (Faz 7g, D8): Excel ÖZET RAPOR'un beş bölümü. Tek işlemde lead'ler, olaylar ve temas toplamları;
   * sonra saf `buildTrackingReport`. Satır listesi ekip dizininden (aktif satış kullanıcıları); dizin yoksa yalnız
   * lead'i olan sahipler. Tarih süzgeci lead oluşturma gününe (İstanbul) bakar.
   */
  async tracking(input: TrackingReportInput): Promise<Result<TrackingReportResult, RuleError>> {
    const tz = this.deps.timeZone ?? DEFAULT_TIME_ZONE;
    const range = parseDayRange(input.from, input.to, tz, "report.range");
    if (!range.ok) return range;
    const teamIds = input.actor.isAdmin ? ((await this.deps.team?.activeSalesUserIds()) ?? null) : null;
    const now = this.deps.clock.now();
    return this.deps.uow.run(async (repos) => {
      const visibleTo = input.actor.isAdmin ? undefined : { userId: input.actor.userId };
      const visible = await repos.leads.list({ visibleTo, includeTest: false });
      const owner =
        input.owner === undefined || input.owner === "" ? undefined : input.owner === "pool" ? null : input.owner;
      const source = isLeadSource(input.source) ? input.source : undefined;
      const inScope = (l: Lead) =>
        (!range.value.from || l.createdAt >= range.value.from) &&
        (!range.value.to || l.createdAt < range.value.to) &&
        (!source || l.source === source) &&
        (!input.campaign || l.campaign.campaignName === input.campaign) &&
        (owner === undefined || l.assignedUserId === owner);
      const isExcel = (l: Lead) => "excel_no" in l.extraAnswers;
      const filtered = visible.filter((l) => inScope(l) && (input.scope !== "excel" || isExcel(l)));
      const ids = filtered.map((l) => l.id);
      const [events, aggregates] = await Promise.all([
        repos.stageEvents.listByLeads(ids),
        repos.activities.contactAggregatesByLeads(ids),
      ]);
      const evByLead = groupByLead<StageEvent>(events);
      const aggByLead = groupByLead<ContactAggregateRow>(aggregates);
      const items = filtered.map((lead) => ({
        lead,
        t: leadTracking(lead, evByLead.get(lead.id) ?? [], aggByLead.get(lead.id) ?? [], tz),
      }));
      // Sahip süzgeci verilmişse diğer ekip satırları gösterilmez.
      const rows = owner === undefined ? teamIds : null;
      const report = buildTrackingReport({ items, teamIds: rows, now, timeZone: tz });
      const scoped = visible.filter(inScope);
      return ok({
        ...report,
        scope: {
          from: input.from ?? null,
          to: input.to ?? null,
          source: source ?? null,
          campaign: input.campaign ?? null,
          owner: input.owner || null,
          scope: input.scope ?? null,
          repScoped: !input.actor.isAdmin,
          counts: { all: scoped.length, excel: scoped.filter(isExcel).length },
        },
        campaigns: [...new Set(visible.map((l) => l.campaign.campaignName).filter((c): c is string => !!c))].sort(
          (a, b) => a.localeCompare(b, "tr"),
        ),
      });
    });
  }

  /**
   * İlk yanıt süresi (A5): dönemde (lead oluşturma günü) gelen, eski aktarım olmayan lead'ler. Yönetici bütün ekibi,
   * satışçı yalnız kendi satırını görür (havuz dahil değil).
   */
  async response(input: ResponseReportInput): Promise<Result<ResponseReportResult, RuleError>> {
    const tz = this.deps.timeZone ?? DEFAULT_TIME_ZONE;
    const range = parseDayRange(input.from, input.to, tz, "report.range");
    if (!range.ok) return range;
    const admin = input.actor.isAdmin;
    const teamIds = admin ? ((await this.deps.team?.activeSalesUserIds()) ?? null) : [input.actor.userId];
    const now = this.deps.clock.now();
    const source = isLeadSource(input.source) ? input.source : undefined;
    return this.deps.uow.run(async (repos) => {
      const visible = await repos.leads.list({
        visibleTo: admin ? undefined : { userId: input.actor.userId },
        includeTest: false,
      });
      const leads = visible.filter(
        (l) =>
          (admin || l.assignedUserId === input.actor.userId) &&
          !isLegacyImport(l) &&
          (!range.value.from || l.createdAt >= range.value.from) &&
          (!range.value.to || l.createdAt < range.value.to) &&
          (!source || l.source === source),
      );
      const firstContacts = await repos.activities.firstRecordedContacts(leads.map((l) => l.id));
      return ok({
        ...buildResponseReport({ leads, firstContacts, now, teamIds }),
        scope: { from: input.from ?? null, to: input.to ?? null, source: source ?? null, repScoped: !admin },
      });
    });
  }

  /** Kayıp kontrolü (A4): çelişkili kayıp kayıtları. Yalnız yönetici (ve salt-okur yönetim rolleri). */
  async lostCheck(input: LostCheckInput): Promise<Result<LostCheckResult, RuleError>> {
    if (!input.actor.isAdmin) {
      return err(new RuleError("report.forbidden", "Bu raporu yalnız yönetici görebilir.", {}));
    }
    const tz = this.deps.timeZone ?? DEFAULT_TIME_ZONE;
    const range = parseDayRange(input.from, input.to, tz, "report.range");
    if (!range.ok) return range;
    return this.deps.uow.run(async (repos) => {
      const leads = (await repos.leads.list({ includeTest: false })).filter((l) => l.currentStage === "LOST");
      const ids = leads.map((l) => l.id);
      const [events, contacts] = await Promise.all([
        repos.stageEvents.listByLeads(ids),
        repos.activities.contactAggregatesByLeads(ids),
      ]);
      const report = buildLostCheckReport({
        leads,
        events,
        contacts,
        from: range.value.from ?? null,
        to: range.value.to ?? null,
        userId: input.owner || undefined,
      });
      return ok({ ...report, scope: { from: input.from ?? null, to: input.to ?? null, owner: input.owner || null } });
    });
  }

  /**
   * Ekip raporu (2026-12-01): lead dağılımı, kişi başı ortalama, satışçı karnesi ve haftalık lead akışı. Yalnız
   * yönetici (ve salt-okur yönetim rolleri). Dönem, lead oluşturma ve kazanma gününe bakar; açık yük, hiç ulaşılmamış
   * ve gecikmiş iş şu anki durumdur.
   */
  async team(input: TeamReportInput): Promise<Result<TeamReportResult, RuleError>> {
    if (!input.actor.isAdmin) {
      return err(new RuleError("report.forbidden", "Bu raporu yalnız yönetici görebilir.", {}));
    }
    const tz = this.deps.timeZone ?? DEFAULT_TIME_ZONE;
    const range = parseDayRange(input.from, input.to, tz, "report.range");
    if (!range.ok) return range;
    const teamIds = (await this.deps.team?.activeSalesUserIds()) ?? null;
    const rates = await currentEurRates(this.deps);
    const now = this.deps.clock.now();
    const week = weekRangeOf(now);
    return this.deps.uow.run(async (repos) => {
      const leads = await repos.leads.list({ includeTest: false });
      const ids = leads.map((l) => l.id);
      const open = leads.filter((l) => !isTerminal(l.currentStage));
      const [events, aggregates, openActivities, weekContacts] = await Promise.all([
        repos.stageEvents.listByLeads(ids),
        repos.activities.contactAggregatesByLeads(open.map((l) => l.id)),
        repos.activities.listOpenByLeads(ids),
        repos.activities.contactCountsByUser(week.start, week.end),
      ]);
      const aggByLead = groupByLead<ContactAggregateRow>(aggregates);
      const neverReachedIds = new Set(
        open
          .filter((l) => summarizeContacts(aggByLead.get(l.id) ?? [], contactRecordMissing(l)).state === "never")
          .map((l) => l.id),
      );
      const report = buildTeamReport({
        leads,
        events,
        neverReachedIds,
        openActivities: tasksByLeadAfterReturn(openActivities, events),
        weekContacts,
        teamIds,
        from: range.value.from ?? null,
        to: range.value.to ?? null,
        now,
        rates,
        timeZone: tz,
      });
      return ok({ ...report, scope: { from: input.from ?? null, to: input.to ?? null } });
    });
  }
}
