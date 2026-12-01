import { Money, RuleError, err, ok, type Result } from "../../shared/kernel";
import type { StageEventOrigin } from "./lead";
import {
  checkQualification,
  normalizeAnswers,
  parseQualificationDetails,
  type QualificationAnswers,
  type QualificationDetails,
} from "./qualification";
import { allowedTransitions, isTerminal, skippedStages, type StageCode } from "./stage";

/** Bir aşama değişikliği isteğinin saf değerlendirmesi. Veritabanı yok, saat dışarıdan gelir. */
export interface StageChangeRequest {
  currentStage: StageCode;
  target: StageCode;
  /** WON için zorunlu; PROPOSAL için isteğe bağlı teklif tutarı (platformlara değer olarak gider). */
  value?: { amount: number; currency: string } | null;
  /** LOST için zorunlu; `knownLostReasons` içinde olmalı. */
  lostReasonCode?: string | null;
  /** LOST açıklaması; verildiyse kırpılıp saklanır, en çok `LOST_NOTE_MAX` karakter. */
  lostNote?: string | null;
  /** Arayüzden gelen LOST isteğinde açıklama zorunludur (A4); içe aktarım ve eski kayıt taşıma bunu vermez. */
  requireLostNote?: boolean;
  /**
   * QUALIFIED (Üzerinde çalışılıyor) için isteğe bağlı (2026-12-01, ADR-0017; önce zorunluydu). Verildiyse üçü de
   * yanıtlanmış ve "evet" olmalı.
   */
  qualificationAnswers?: Partial<Record<string, boolean>> | null;
  /** QUALIFIED ayrıntıları (bütçe, proje yeri, kurulum zamanı); verildiyse doğrulanır. */
  qualificationDetails?: unknown;
  /** Arayüzden gelen istekte ayrıntılar zorunludur; içe aktarım ve eski kayıt taşıma bunu vermez. */
  requireQualificationDetails?: boolean;
  knownLostReasons: readonly string[];
}

export interface StageEventDraft {
  stageCode: StageCode;
  origin: StageEventOrigin;
  value: { amount: number; currency: string } | null;
  lostReasonCode: string | null;
  lostNote: string | null;
  qualificationAnswers: QualificationAnswers | null;
  qualificationDetails: QualificationDetails | null;
}

/** Kaybedildi açıklamasının üst sınırı (karakter). */
export const LOST_NOTE_MAX = 500;

export interface StageChangePlan {
  from: StageCode;
  to: StageCode;
  /** Sırayla: atlanan aşamalar (auto_fill) sonra hedef (manual). Hepsi aynı zaman damgasını alır. */
  events: StageEventDraft[];
}

export function planStageChange(req: StageChangeRequest): Result<StageChangePlan, RuleError> {
  const { currentStage: from, target: to } = req;

  if (from === to) return err(new RuleError("stage.same", "Lead zaten bu aşamada.", { stage: to }));
  if (isTerminal(from)) {
    return err(
      new RuleError("stage.terminal", "Kazanılan veya kaybedilen lead'in aşaması değişmez; yeni lead açın.", {
        from,
        to,
      }),
    );
  }
  if (!allowedTransitions(from).includes(to)) {
    return err(
      new RuleError("stage.backward", "Aşama geriye alınmaz. Yanlış tık için 10 dakika içinde 'Geri al' kullanın.", {
        from,
        to,
      }),
    );
  }

  const draft = (stageCode: StageCode, origin: StageEventOrigin): StageEventDraft => ({
    stageCode,
    origin,
    value: null,
    lostReasonCode: null,
    lostNote: null,
    qualificationAnswers: null,
    qualificationDetails: null,
  });

  const target = draft(to, "manual");

  if (to === "WON") {
    if (!req.value)
      return err(new RuleError("stage.value_required", "Kazanıldı için tutar ve para birimi zorunlu.", {}));
    const money = Money.create(req.value.amount, req.value.currency);
    if (!money.ok) return money;
    target.value = money.value.toJSON();
  }

  if (to === "PROPOSAL" && req.value) {
    const money = Money.create(req.value.amount, req.value.currency);
    if (!money.ok) return money;
    target.value = money.value.toJSON();
  }

  if (to === "LOST") {
    const code = (req.lostReasonCode ?? "").trim();
    if (!code) return err(new RuleError("stage.reason_required", "Kaybedildi için neden zorunlu.", {}));
    if (!req.knownLostReasons.includes(code)) {
      return err(new RuleError("stage.reason_unknown", "Kayıp nedeni listede yok.", { lostReasonCode: code }));
    }
    target.lostReasonCode = code;
    const note = (req.lostNote ?? "").trim();
    if (!note && req.requireLostNote) {
      return err(new RuleError("stage.note_required", "Kaybedildi için kısa bir açıklama zorunlu.", {}));
    }
    if (note.length > LOST_NOTE_MAX) {
      return err(
        new RuleError("stage.note_too_long", "Açıklama en çok 500 karakter olabilir.", { max: LOST_NOTE_MAX }),
      );
    }
    target.lostNote = note || null;
  }

  const answered =
    !!req.qualificationAnswers && Object.values(req.qualificationAnswers).some((v) => typeof v === "boolean");
  if (to === "QUALIFIED" && answered) {
    const check = checkQualification(req.qualificationAnswers);
    if (check.status === "incomplete") {
      return err(
        new RuleError("stage.qualification_incomplete", "Üç soru da yanıtlanmalı.", { missing: check.missing }),
      );
    }
    if (check.status === "not_qualified") {
      return err(
        new RuleError(
          "stage.not_qualified",
          "Üç sorunun üçü de 'evet' olmalı; değilse lead Kaybedildi (niteliksiz) olur.",
          {
            failed: check.failed,
          },
        ),
      );
    }
    target.qualificationAnswers = normalizeAnswers(req.qualificationAnswers ?? {});
  }
  if (to === "QUALIFIED") {
    const given = req.qualificationDetails !== null && req.qualificationDetails !== undefined;
    if (given || req.requireQualificationDetails) {
      const details = parseQualificationDetails(req.qualificationDetails);
      if (!details.ok) return details;
      target.qualificationDetails = details.value;
    }
  }

  return ok({
    from,
    to,
    events: [...skippedStages(from, to).map((s) => draft(s, "auto_fill")), target],
  });
}
