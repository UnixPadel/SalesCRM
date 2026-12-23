/**
 * Kaybedildi'den otomatik dönüş (2026-12-23): Kaybedildi'ye alınalı 1 yıl dolan lead Yeni lead'e döner; saatlik iş
 * (server/index.mjs, `LOST_RETURN=0` kapatır). Kural `domain/lostReturn.ts`.
 *
 *   - Geçmiş silinmez; `system` kökenli NEW olayı eklenir, reklam platformlarına sinyal yazılmaz.
 *   - Müşteri durumu boşalır ("İlgisiz" açık aşamada duramaz); eski değer işlem günlüğüne yazılır.
 *   - Sorumlu aynı kalır; artık aktif değilse lead ortak havuza düşer.
 *   - Aynı müşterinin başka açık ya da kazanılmış lead'i varsa, ya da başka lead'i bir yıldan kısa süre önce
 *     kaybedildiyse dönmez (müşteriyle konuşma o lead'de sürüyor ya da yeni bitti).
 *   - Kişiye lead başına değil tek özet bildirim gider.
 */
import { lostAtOf, lostReturnCutoff, type Lead, type Repositories, type StageCode, type StageEvent } from "../domain";
import type { UseCaseDeps } from "./types";

/** Zamanlı işin günlükteki kimliği; arayüz "Sistem" yazar. */
export const SYSTEM_ACTOR = "system";

export interface LostReturnResult {
  /** Yeni lead'e dönenler. */
  returned: number;
  /** Bunlardan sorumlusu aktif olmadığı için havuza düşenler. */
  pooled: number;
  /** Süresi dolmuş ama aynı müşterinin başka lead'i yüzünden bekleyenler. */
  held: number;
  failed: number;
}

type Outcome = { kind: "returned"; owner: string | null; pooled: boolean } | { kind: "held" } | { kind: "gone" };

export class LostReturns {
  constructor(private readonly deps: UseCaseDeps) {}

  /** Yalnız okur: süresi dolanların kaçı döner, kaçı bekler (yayın öncesi sayım). */
  async preview(): Promise<{ due: number; held: number }> {
    const cutoff = lostReturnCutoff(this.deps.clock.now());
    return this.deps.uow.run(async (repos) => {
      const ids = await repos.leads.lostUntil(cutoff);
      const returning = new Set<string>();
      let held = 0;
      for (const id of ids) {
        const lead = await repos.leads.findById(id);
        if (!lead) continue;
        if (await this.heldBySibling(repos, lead, cutoff, returning)) held++;
        else returning.add(id);
      }
      return { due: returning.size, held };
    });
  }

  async run(): Promise<LostReturnResult> {
    const { clock, uow, logger } = this.deps;
    const now = clock.now();
    const cutoff = lostReturnCutoff(now);
    const out: LostReturnResult = { returned: 0, pooled: 0, held: 0, failed: 0 };
    const ids = await uow.run((repos) => repos.leads.lostUntil(cutoff));
    if (!ids.length) return out;
    const inactive = (await this.deps.team?.inactiveUserIds?.()) ?? null;
    const byUser = new Map<string, number>();
    for (const id of ids) {
      try {
        const r = await uow.run((repos) => this.returnOne(repos, id, cutoff, now, inactive));
        if (r.kind === "held") out.held++;
        if (r.kind !== "returned") continue;
        out.returned++;
        if (r.pooled) out.pooled++;
        if (r.owner) byUser.set(r.owner, (byUser.get(r.owner) ?? 0) + 1);
      } catch (error) {
        // Bir lead'in hatası ötekileri durdurmaz; sonraki saat yeniden denenir.
        out.failed++;
        logger.error("Kaybedildi'den dönüş yapılamadı", { leadId: id, error });
      }
    }
    if (byUser.size) {
      await this.deps.poolAlerts
        ?.leadsReturned({ byUser: [...byUser].map(([userId, count]) => ({ userId, count })) })
        .catch((error: unknown) => logger.warn("dönüş bildirimi gönderilemedi", { error }));
    }
    if (out.returned || out.failed) logger.info("Kaybedildi'den dönen lead'ler", { ...out });
    return out;
  }

  private async returnOne(
    repos: Repositories,
    id: string,
    cutoff: Date,
    now: Date,
    inactive: ReadonlySet<string> | null,
  ): Promise<Outcome> {
    const { ids, actions } = this.deps;
    const lead = await repos.leads.findById(id);
    if (!lead || lead.currentStage !== "LOST") return { kind: "gone" };
    if (await this.heldBySibling(repos, lead, cutoff)) return { kind: "held" };
    // Satır kilidi burada alınır; aşama ve tarih ondan sonra bir daha doğrulanır.
    if (!(await repos.leads.returnFromLost(id, now))) return { kind: "gone" };
    const lostAt = lostAtOf(id, await repos.stageEvents.listByLead(id));
    if (!lostAt || lostAt > cutoff) throw new Error("Kaybedildi tarihi bu sırada değişti");

    const event: StageEvent = {
      id: ids.next(),
      leadId: id,
      changeId: ids.next(),
      stageCode: "NEW",
      occurredAt: now,
      sequence: await repos.stageEvents.nextSequence(id),
      actorUserId: null,
      origin: "system",
      value: null,
      lostReasonCode: null,
      lostNote: null,
      qualificationAnswers: null,
      qualificationDetails: null,
      undoneAt: null,
    };
    await repos.stageEvents.insert(event);
    const actor = { userId: SYSTEM_ACTOR };
    const from: StageCode = "LOST";
    await actions?.record(
      {
        actor,
        action: "stage.changed",
        lead,
        details: {
          from,
          to: event.stageCode,
          auto: true,
          ...(lead.customerStatus ? { previousStatus: lead.customerStatus } : {}),
        },
      },
      repos,
    );
    const owner = lead.assignedUserId;
    if (owner === null || !inactive?.has(owner)) return { kind: "returned", owner, pooled: false };
    await repos.leads.updateAssignee(id, null, now);
    await actions?.record(
      { actor, action: "lead.assigned", lead, details: { from: owner, to: null, auto: true } },
      repos,
    );
    return { kind: "returned", owner: null, pooled: true };
  }

  /** Aynı müşterinin (e-posta, telefon ya da kişi kaydı) başka lead'i bu lead'i Kaybedildi'de tutuyor mu. */
  private async heldBySibling(
    repos: Repositories,
    lead: Lead,
    cutoff: Date,
    returning?: ReadonlySet<string>,
  ): Promise<boolean> {
    const same = [
      ...(await repos.leads.findByContact(lead.email, lead.phoneE164)),
      ...(await repos.leads.list({ personId: lead.personId, includeTest: false })),
    ];
    const others = [...new Map(same.map((l) => [l.id, l])).values()].filter((l) => l.id !== lead.id && !l.isTest);
    for (const o of others) {
      if (o.currentStage !== "LOST" || returning?.has(o.id)) return true;
      const at = lostAtOf(o.id, await repos.stageEvents.listByLead(o.id));
      if (at && at > cutoff) return true;
    }
    return false;
  }
}
