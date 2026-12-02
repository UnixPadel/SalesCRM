import { shiftWeek, weekRangeOf, type WeekRange } from "../../shared/kernel";
import type { Lead, LeadSource, StageEvent } from "./lead";
import { round2 } from "./numbers";
import { DEFAULT_EUR_RATES, stageSummary, toEur, type EurRates } from "./opportunity";
import { isTerminal } from "./stage";

/**
 * Ekip raporu (2026-12-01, yalnız yönetici): lead dağılımı ve kişi başı ortalama, satışçı karnesi (açık yük, hiç
 * ulaşılmamış, gecikmiş işi olan lead, bu haftaki temas, dönemde kazanılan) ve haftalık lead akışı. Saf kod; süzme ve I/O
 * uygulama katmanında. Lead her zaman **şu anki** sahibine yazılır: atama geçmişi 2026-11-20 öncesinde tutulmadı.
 * Haftalar Pazartesi–Pazar, İstanbul (`shared/kernel/week`).
 */

/** Ortalamadan bu kadar (oran) sapan satır ekranda işaretlenir. */
export const TEAM_DEVIATION_FLAG = 0.25;
/** Karnede uyarı etiketi alan eşikler (dahil). */
export const TEAM_WARN_THRESHOLDS = { neverReached: 5, overdue: 5 } as const;
export const TEAM_FLOW_WEEKS = 12;
const DAY_MS = 86_400_000;

export interface UserContactCount {
  userId: string;
  n: number;
}

export interface TeamReportInput {
  /** Görünür bütün lead'ler (dönemle süzülmemiş; test lead'leri burada da elenir). */
  leads: readonly Lead[];
  events: readonly StageEvent[];
  /** Hiç temas girilmemiş lead'ler (Özet rapordaki "hiç ulaşılmamış" tanımı). */
  neverReachedIds: ReadonlySet<string>;
  /** Bu lead'lerin açık işleri. */
  openActivities: readonly { leadId: string; dueAt: Date }[];
  /** Bu hafta sisteme girilen temaslar, kaydeden kullanıcıya göre. */
  weekContacts: readonly UserContactCount[];
  /** Aktif satış kullanıcıları; null = dizin bilinmiyor (lead'i olan herkes ekip sayılır). */
  teamIds: readonly string[] | null;
  /** Dönem: lead oluşturma ve kazanma anı, `from` dahil, `to` hariç; null = sınırsız. */
  from: Date | null;
  to: Date | null;
  now: Date;
  rates?: EurRates | undefined;
  flowWeeks?: number | undefined;
}

export interface TeamCounts {
  /** Dönemde gelen lead. */
  received: number;
  /** Şu an açık (kapanmamış) lead. */
  open: number;
  /** Açık lead'lerden hiç ulaşılmamış olanlar. */
  neverReached: number;
  /** Vadesi geçmiş açık işi olan lead. */
  overdue: number;
  /** Bu hafta girilen temas. */
  weekContacts: number;
  /** Dönemde kazanılan lead ve tutarı. */
  won: number;
  wonEur: number;
}

export interface TeamOwnerRow extends TeamCounts {
  ownerId: string;
  /** Ortalamaya giren ekip üyesi mi (aktif ve lead taşıyan). */
  counted: boolean;
  /** (değer − ortalama) / ortalama; ortalamaya girmeyen satırda ya da ortalama 0 iken null. */
  receivedDev: number | null;
  openDev: number | null;
}

export interface TeamAverage {
  avg: number | null;
  min: number | null;
  max: number | null;
}

export interface LeadFlowWeek {
  /** ISO hafta anahtarı, "2026-W48". */
  week: string;
  start: Date;
  /** İçinde bulunulan (bitmemiş) hafta. */
  current: boolean;
  count: number;
  bySource: Partial<Record<LeadSource, number>>;
}

export interface TeamReport {
  kpis: {
    received: number;
    /** `received` içinde bir sahibi olanlar. */
    assigned: number;
    /** Ortalamaya giren kişi sayısı. */
    repCount: number;
    receivedPerRep: TeamAverage;
    openPerRep: TeamAverage;
    poolOpen: number;
    /** Havuzdaki en eski açık lead kaç gündür bekliyor; havuz boşsa null. */
    poolOldestDays: number | null;
  };
  rows: TeamOwnerRow[];
  pool: TeamCounts;
  total: TeamCounts;
  week: { key: string; start: Date; end: Date };
  leadFlow: LeadFlowWeek[];
  thresholds: { deviation: number; neverReached: number; overdue: number };
}

const zero = (): TeamCounts => ({
  received: 0,
  open: 0,
  neverReached: 0,
  overdue: 0,
  weekContacts: 0,
  won: 0,
  wonEur: 0,
});

const hasAny = (c: TeamCounts): boolean =>
  c.received > 0 || c.open > 0 || c.neverReached > 0 || c.overdue > 0 || c.weekContacts > 0 || c.won > 0;

function average(values: readonly number[]): TeamAverage {
  if (!values.length) return { avg: null, min: null, max: null };
  return {
    avg: round2(values.reduce((s, v) => s + v, 0) / values.length),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

/** Ortalamadan sapma oranı; ortalama yoksa ya da 0 ise null. */
export const deviationOf = (value: number, avg: number | null): number | null =>
  avg === null || avg <= 0 ? null : round2((value - avg) / avg);

export function buildTeamReport(i: TeamReportInput): TeamReport {
  const rates = i.rates ?? DEFAULT_EUR_RATES;
  const leads = i.leads.filter((l) => !l.isTest);
  const inPeriod = (at: Date) => (!i.from || at >= i.from) && (!i.to || at < i.to);
  const thisWeek: WeekRange = weekRangeOf(i.now);

  const byOwner = new Map<string | null, TeamCounts>();
  const countsOf = (ownerId: string | null): TeamCounts => {
    let c = byOwner.get(ownerId);
    if (!c) byOwner.set(ownerId, (c = zero()));
    return c;
  };

  const liveByLead = new Map<string, StageEvent[]>();
  for (const e of i.events) {
    if (e.undoneAt) continue;
    const list = liveByLead.get(e.leadId);
    if (list) list.push(e);
    else liveByLead.set(e.leadId, [e]);
  }
  for (const list of liveByLead.values()) list.sort((a, b) => a.sequence - b.sequence);

  const ownerOfLead = new Map<string, string | null>();
  let poolOldest: Date | null = null;
  for (const l of leads) {
    ownerOfLead.set(l.id, l.assignedUserId);
    const c = countsOf(l.assignedUserId);
    if (inPeriod(l.createdAt)) c.received++;
    if (!isTerminal(l.currentStage)) {
      c.open++;
      if (i.neverReachedIds.has(l.id)) c.neverReached++;
      if (l.assignedUserId === null && (!poolOldest || l.createdAt < poolOldest)) poolOldest = l.createdAt;
    }
    if (l.currentStage === "WON") {
      const ev = liveByLead.get(l.id) ?? [];
      const w = [...ev].reverse().find((e) => e.stageCode === "WON");
      if (w && inPeriod(w.occurredAt)) {
        const value = w.value ?? stageSummary(l, ev).value;
        c.won++;
        c.wonEur = round2(c.wonEur + (value ? (toEur(value, rates) ?? 0) : 0));
      }
    }
  }
  // Lead başına bir kez: sayı, açılan listedeki satır sayısıyla aynıdır (bir lead'de iki gecikmiş iş olabilir).
  const overdueLeads = new Set(
    i.openActivities.filter((a) => a.dueAt.getTime() < i.now.getTime()).map((a) => a.leadId),
  );
  for (const id of overdueLeads) {
    if (ownerOfLead.has(id)) countsOf(ownerOfLead.get(id) ?? null).overdue++;
  }
  for (const w of i.weekContacts) countsOf(w.userId).weekContacts += w.n;

  // Satırlar: ekip sırası, sonra ekip dışı sahipler (kimlik sırasıyla). Hiçbir sayısı olmayan kişi satır almaz.
  const team = i.teamIds ? [...new Set(i.teamIds)] : null;
  const owners = [...byOwner.keys()].filter((k): k is string => k !== null);
  const others = owners.filter((k) => !team?.includes(k)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const ordered = [...(team ?? []), ...others].filter((id) => hasAny(countsOf(id)));
  // Ortalamaya giren: aktif ekip üyesi (dizin yoksa herkes) ve lead taşıyan (dönemde almış ya da açık lead'i var).
  const isCounted = (id: string) =>
    (team === null || team.includes(id)) && (countsOf(id).received > 0 || countsOf(id).open > 0);
  const counted = ordered.filter(isCounted);
  const receivedPerRep = average(counted.map((id) => countsOf(id).received));
  const openPerRep = average(counted.map((id) => countsOf(id).open));

  const rows: TeamOwnerRow[] = ordered.map((ownerId) => {
    const c = countsOf(ownerId);
    const inAvg = isCounted(ownerId);
    return {
      ownerId,
      ...c,
      counted: inAvg,
      receivedDev: inAvg ? deviationOf(c.received, receivedPerRep.avg) : null,
      openDev: inAvg ? deviationOf(c.open, openPerRep.avg) : null,
    };
  });

  const pool = byOwner.get(null) ?? zero();
  const total = zero();
  for (const c of byOwner.values()) {
    total.received += c.received;
    total.open += c.open;
    total.neverReached += c.neverReached;
    total.overdue += c.overdue;
    total.weekContacts += c.weekContacts;
    total.won += c.won;
    total.wonEur = round2(total.wonEur + c.wonEur);
  }

  // Haftalık lead akışı: bu hafta dahil geriye `flowWeeks` hafta, eskiden yeniye.
  const n = Math.max(1, Math.floor(i.flowWeeks ?? TEAM_FLOW_WEEKS));
  const weeks: WeekRange[] = [];
  for (let k = n - 1; k >= 0; k--) weeks.push(shiftWeek(thisWeek, -k));
  const leadFlow: LeadFlowWeek[] = weeks.map((w) => ({
    week: w.key,
    start: w.start,
    current: w.key === thisWeek.key,
    count: 0,
    bySource: {},
  }));
  const first = weeks[0]!.start.getTime();
  const weekMs = weeks[0]!.end.getTime() - first;
  for (const l of leads) {
    const idx = Math.floor((l.createdAt.getTime() - first) / weekMs);
    const row = idx >= 0 ? leadFlow[idx] : undefined;
    if (!row) continue;
    row.count++;
    row.bySource[l.source] = (row.bySource[l.source] ?? 0) + 1;
  }

  return {
    kpis: {
      received: total.received,
      assigned: total.received - pool.received,
      repCount: counted.length,
      receivedPerRep,
      openPerRep,
      poolOpen: pool.open,
      poolOldestDays: poolOldest ? Math.floor((i.now.getTime() - poolOldest.getTime()) / DAY_MS) : null,
    },
    rows,
    pool,
    total,
    week: { key: thisWeek.key, start: thisWeek.start, end: thisWeek.end },
    leadFlow,
    thresholds: {
      deviation: TEAM_DEVIATION_FLAG,
      neverReached: TEAM_WARN_THRESHOLDS.neverReached,
      overdue: TEAM_WARN_THRESHOLDS.overdue,
    },
  };
}
