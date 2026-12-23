import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Empty,
  Icon,
  Skeleton,
  StatusTag,
  eur,
  fmtDate,
  leadMoney,
  relDays,
  type Tone,
} from "../components/ui";
import { countryOptions } from "../domain/constants";
import { refName, useLang } from "../i18n";
import type {
  ActivityOutcomeDto,
  ColumnStatsDto,
  LeadListDto,
  ReferenceDto,
  StageCodeDto,
} from "../modules/sales-pipeline/api/dto";
import { navigate, setHashParams } from "../router";
import { useCrm } from "../state/CrmContext";
import { useDisplayCurrency } from "../state/currency";
import { ACTIVITY_ICON, dueState, followUpLabel } from "./activityBits";
import { OldFormFilter, SourceBadge } from "./bits";
import { STAGE_TONE } from "./choiceLook";
import { pipelineApi } from "./api";
import { CustomerStatusTag } from "./contact/LeadSections";
import { courtLine, daysAgo, openWarnings, productLine, productNamesOf } from "./contact/trackingView";
import { useLogContact } from "./contact/useLogContact";
import {
  EMPTY_FILTER,
  filterCount,
  filterFromParams,
  filterToParams,
  hasFilterParams,
  isEmptyFilter,
  recallFilter,
  rememberFilter,
  type BoardFilter,
  LIVE_SOURCES,
  OLD_FORM_SOURCE,
  SOURCES,
} from "./boardFilter";
import { useBoard, useErrorText, useNow, useReference, useTeamNames } from "./hooks";
import { forwardStages } from "./list/cellEdit";
import { splitStageName } from "./stageName";
import { useStageMove } from "./useStageMove";
import { useAwayLabel } from "./vacation";
import { OwnerOptions } from "./ownerGroups";

type StageDto = ReferenceDto["stages"][number];

const isBuyerReady = (l: LeadListDto) => l.customerStatus === "buyer_ready";

/** Kartta etiket olarak görünen son temas sonuçları; ötekiler (teklif, olumsuz, anlaşma) aşamanın kendisinde görünür. */
const OUTCOME_TAG: Partial<Record<ActivityOutcomeDto, { tone: Tone; icon: string }>> = {
  awaiting_reply: { tone: "warn", icon: "arrowOut" },
  reply_received: { tone: "ok", icon: "arrowIn" },
  follow_up: { tone: "info", icon: "bell" },
};

/**
 * Kanban: sütunlar aşamalardır. Sürükle-bırak aynı komutu çağırır ve aynı pencereleri açar;
 * satışçı için geriye sürükleme engellenir ve nedeni tek satırla söylenir (Genel plan, satışçı arayüzü 5). Yönetici
 * geriye (kapanmış lead'i de) sürükleyebilir: onay penceresi açılır, sunucu lead'in geçtiği aşama mı diye bakar.
 * İzinli hedefler sunucudan değil, sabit sıradan türetilir: ileri yönlü, terminalden çıkış yok.
 *
 * Faz 6b: filtreler (sorumlu · ülke · takipsiz) URL'de taşınır ve tarayıcıda hatırlanır; kolon başlığındaki
 * adet / toplam EUR / ortalama gün aynı filtrelenmiş kümeden, sunucuda hesaplanır (kural 4).
 */
export function KanbanPage({ params }: { params: URLSearchParams }) {
  const { t, lang } = useLang();
  const { toast, isViewer, isAdmin, user } = useCrm();
  const { ref } = useReference();
  // Sağ üstteki görünüm para birimi değişince toplamlar ve kartlar yeniden çizilir.
  useDisplayCurrency();
  const { team, nameOf } = useTeamNames();
  const awayLabel = useAwayLabel();
  const now = useNow(30_000);
  const errText = useErrorText();

  // URL gerçek kaynak; parametresiz girişte hatırlanan filtre URL'ye yazılır (geçmişe kayıt eklemeden).
  const filter: BoardFilter = useMemo(() => filterFromParams(params), [params]);
  useEffect(() => {
    if (hasFilterParams(params)) return;
    const recalled = recallFilter();
    if (!isEmptyFilter(recalled)) setHashParams("pipeline", filterToParams(recalled), true);
  }, [params]);
  const setFilter = (patch: Partial<BoardFilter>) => {
    const next = { ...filter, ...patch };
    rememberFilter(next);
    setHashParams("pipeline", filterToParams(next), true);
  };

  const { board, error, reload } = useBoard({
    owner: filter.owner || undefined,
    country: filter.country || undefined,
    source: filter.source || undefined,
    rotting: filter.rotting,
    never: filter.never,
    hot: filter.hot,
    warning: filter.warning && isAdmin,
    old: filter.old,
  });
  const [dragging, setDragging] = useState<LeadListDto | null>(null);
  const [over, setOver] = useState<StageCodeDto | null>(null);
  // Sütun başlığındaki (i): tek cümle "buraya nasıl gelir, buradan nereye gider"; tıklayınca açılır, bir kez daha kapanır.
  // Her sütun kendi başına açılır: birkaçı (hepsi) aynı anda açık kalabilir.
  const [info, setInfo] = useState<ReadonlySet<StageCodeDto>>(new Set());
  const toggleInfo = (code: StageCodeDto) =>
    setInfo((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  // Telefonda pano aşama başına bir ekran: üstteki şerit hangi aşamada olunduğunu gösterir ve oraya kaydırır.
  const boardRef = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(0);
  const onBoardScroll = () => {
    const el = boardRef.current;
    const col = el?.querySelector<HTMLElement>(".kb-col");
    if (!el || !col) return;
    setSeen(Math.round(Math.abs(el.scrollLeft) / (col.offsetWidth + 12)));
  };

  const onChanged = useCallback(() => reload(), [reload]);
  const { move, rollback, dialog } = useStageMove(ref, onChanged);
  const contact = useLogContact(onChanged);
  const take = async (l: LeadListDto) => {
    try {
      await pipelineApi.assign(l.id, { toUserId: user!.id });
      toast(t("lead.taken"));
      reload();
    } catch (e) {
      toast(errText(e), { bad: true });
    }
  };

  if (error) {
    return (
      <Empty title={errText(error)}>
        <Button onClick={reload} icon="refresh">
          {t("common.retry")}
        </Button>
      </Empty>
    );
  }

  const allowed = (from: StageCodeDto, to: StageCodeDto) => forwardStages(ref?.stages ?? [], from).includes(to);
  // Yönetici geri çekmesi: önceki sütunlar ya da kapanmış lead'den başka herhangi bir sütun; son kararı sunucu verir.
  const backward = (from: StageCodeDto, to: StageCodeDto) => {
    const stages = ref?.stages ?? [];
    const i = stages.findIndex((x) => x.code === from);
    const j = stages.findIndex((x) => x.code === to);
    return from !== to && i >= 0 && j >= 0 && (stages[i]!.isTerminal || j < i);
  };
  // Satışçı Kaybedildi'deki kartı tutup bırakabilir, ama taşıma olmaz: "teknik ekibe bildirin" uyarısı çıkar (2026-12-21).
  const lostLocked = (from: StageCodeDto) => !isAdmin && !isViewer && from === "LOST";
  const droppable = (from: StageCodeDto, to: StageCodeDto) =>
    allowed(from, to) || ((isAdmin || lostLocked(from)) && backward(from, to));

  const drop = (target: StageCodeDto) => {
    const lead = dragging;
    setDragging(null);
    setOver(null);
    if (lead) moveTo(lead, target);
  };
  // Sürükle-bırak ve kartın aşama menüsü (dokunmatik, klavye) aynı akışı çağırır.
  const moveTo = (lead: LeadListDto, target: StageCodeDto) => {
    if (lead.currentStage === target || !ref) return;
    if (!allowed(lead.currentStage, target)) {
      if (isAdmin) {
        rollback(lead, target);
        return;
      }
      const stage = ref.stages.find((x) => x.code === lead.currentStage);
      toast(
        lostLocked(lead.currentStage) && stage
          ? t("stage.lostLocked", { stage: refName(lang, "stage", stage) })
          : t("stage.backwardBlocked", { n: ref.undoWindowMinutes }),
        { bad: true },
      );
      return;
    }
    // Faz 7g (§5.1): lead NEW → CONTACTED bırakılınca "İletişim kaydet" açılır (aşama satırı önerili). Her kullanıcı ve
    // her lead için açılır; "Yalnız aşamayı taşı" kısa yolu yoktur (2026-11-19). Yönetici muaf (2026-12-11): doğrudan taşır.
    if (!isAdmin && lead.currentStage === "NEW" && target === "CONTACTED") {
      contact.openDialog({
        leadId: lead.id,
        leadName: lead.fullName,
        // "Dönüş alındı" Üzerinde çalışılıyor'a taşır (2026-12-16); İletişim kuruldu'da kalan sonuç "Dönüş bekleniyor".
        outcome: "awaiting_reply",
      });
      return;
    }
    move(lead, target);
  };

  const statsOf = (code: StageCodeDto): ColumnStatsDto | undefined => board?.columns.find((c) => c.stage === code);
  const nActive = filterCount(filter);
  const active = nActive > 0;
  // Eskileri katlama (2026-12-01): eski kapanmışlar sunucudan hiç gelmez.
  const fold = board?.fold ?? null;
  // "Alıcı – proje hazır" (2026-12-01, ADR-0017 K1): Hot lead'e taşımaz ama Üzerinde çalışılıyor sütununda en üstte
  // ve vurgulu durur; sıralama yalnız bunu öne alır, gerisi sunucunun sırasında kalır.
  const cardsOf = (code: StageCodeDto) => {
    const cards = (board?.leads ?? []).filter((l) => l.currentStage === code);
    return code === "QUALIFIED" ? [...cards.filter(isBuyerReady), ...cards.filter((l) => !isBuyerReady(l))] : cards;
  };

  /** Pano kartı. */
  const cardFor = (l: LeadListDto, s: StageDto) => (
    <article
      key={l.id}
      className={
        "card kb-card" +
        (dragging?.id === l.id ? " dragging" : "") +
        (s.code === "QUALIFIED" && isBuyerReady(l) ? " kb-card-ready" : "")
      }
      draggable={!isViewer && (!s.isTerminal || isAdmin || lostLocked(s.code))}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", l.id);
        setDragging(l);
      }}
      onDragEnd={() => {
        setDragging(null);
        setOver(null);
      }}
      // Kartın boş yerine tıklama da lead'i açar; ad gerçek bağlantıdır (klavye, yeni sekmede açma).
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("a, button, select")) navigate("lead", undefined, l.id);
      }}
    >
      {/* Kart 4 satır (Faz 7g, §5.1): ad · ürün · tek durum çipi · sorumlu ve son temas. */}
      <a className="card-name" href={`#/lead/${encodeURIComponent(l.id)}`} draggable={false}>
        {l.fullName}
      </a>
      {(() => {
        const sub =
          productLine(l.products, productNamesOf(ref?.products), 2) ||
          [courtLine(l, t), l.productInterest].filter(Boolean).join(" · ") ||
          l.courtModel;
        return sub ? <div className="card-sub">{sub}</div> : null;
      })()}
      <div className="kb-foot kb-state">
        {!s.isTerminal && l.contact.state === "never" ? (
          <StatusTag tone="bad" icon="warn">
            {t("summary.never")}
          </StatusTag>
        ) : l.rotting ? (
          <StatusTag tone="bad" icon="clock" title={t("activity.rottingHint")}>
            {t("activity.rotting")}
          </StatusTag>
        ) : l.nextActivity ? (
          <span
            className={"kb-next is-" + dueState(l.nextActivity.dueAt, now)}
            title={`${l.nextActivity.subject} · ${l.nextActivity.dueAt.slice(0, 16).replace("T", " ")}`}
          >
            <Icon name={ACTIVITY_ICON[l.nextActivity.type]} size={13} />
            {t("board.nextAt", { d: relDays(l.nextActivity.dueAt) })}
          </span>
        ) : l.followUp ? (
          <span className="kb-next" title={`${followUpLabel(l.followUp, t)} · ${fmtDate(l.followUp.at, true)}`}>
            <Icon name="bell" size={13} />
            {t("board.nextAt", { d: relDays(l.followUp.at) })}
          </span>
        ) : null}
        {l.hot && (
          <StatusTag tone="warn" icon="flame">
            {t("hot.label")}
          </StatusTag>
        )}
        {/* Son temas sonucu (2026-12-16): Dönüş bekleniyor / Dönüş alındı / Takip edilecek, açık sütunlarda. */}
        {!s.isTerminal && l.contact.lastOutcome && OUTCOME_TAG[l.contact.lastOutcome] && (
          <StatusTag
            tone={OUTCOME_TAG[l.contact.lastOutcome]!.tone}
            icon={OUTCOME_TAG[l.contact.lastOutcome]!.icon}
            title={`${t("summary.last")}: ${t(`activity.outcome.${l.contact.lastOutcome}`)}`}
          >
            {t(`activity.outcome.${l.contact.lastOutcome}`)}
          </StatusTag>
        )}
        {/* Müşteri durumu (2026-12-01): ilk üç sütunda; olumlu durum lead'i Üzerinde çalışılıyor'a taşır. */}
        {(s.code === "NEW" || s.code === "CONTACTED" || s.code === "QUALIFIED") && l.customerStatus && (
          <CustomerStatusTag status={l.customerStatus} />
        )}
        {l.source === OLD_FORM_SOURCE && <SourceBadge source={l.source} />}
        {(s.code === "PROPOSAL" || s.code === "WON") && l.value && (
          <span
            className="kb-chip kb-chip-money"
            title={leadMoney(l.value.amount, l.value.currency, l.currency).original ?? t("lead.value")}
          >
            <Icon name="money" size={13} /> {leadMoney(l.value.amount, l.value.currency, l.currency, true).text}
          </span>
        )}
      </div>
      <div className="kb-foot">
        <span className="kb-owner">
          {l.assignedUserId ? (
            awayLabel(l.assignedUserId, nameOf(l.assignedUserId))
          ) : (
            <>
              {t("common.pool")}
              {!isViewer && !isAdmin && (
                <Button
                  size="sm"
                  className="hit"
                  onClick={(e) => {
                    e.stopPropagation();
                    take(l);
                  }}
                >
                  {t("lead.take")}
                </Button>
              )}
            </>
          )}
        </span>
        <span className="muted">
          {l.contact.lastAt
            ? t("board.lastContact", { d: daysAgo(l.contact.lastAt, now, lang) })
            : l.contact.state === "legacy"
              ? t("summary.legacyShort")
              : ""}
        </span>
        {isAdmin && openWarnings(l.warnings).length > 0 && (
          <span className="inline-warn" aria-label={t("warning.count", { n: openWarnings(l.warnings).length })}>
            <Icon name="warn" size={13} /> {openWarnings(l.warnings).length}
          </span>
        )}
        {!isViewer && (!s.isTerminal || isAdmin || lostLocked(s.code)) && (
          <label
            className="kb-move"
            title={t("board.moveTo")}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Icon name="move" size={16} />
            <select
              aria-label={t("board.moveFor", { name: l.fullName })}
              value=""
              onChange={(e) => e.target.value && moveTo(l, e.target.value as StageCodeDto)}
            >
              <option value="">{t("board.moveTo")}</option>
              {(ref?.stages ?? [])
                .filter((x) => droppable(s.code, x.code))
                .map((x) => (
                  <option key={x.code} value={x.code}>
                    {refName(lang, "stage", x)}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
    </article>
  );

  return (
    <section className="kanban-wrap" aria-label={t("board.title")}>
      <div className="toolbar board-bar">
        <h1 className="pl-title">
          {t("board.title")}
          {board && <span className="muted"> · {t("board.count", { n: board.leads.length })}</span>}
        </h1>
        <div className="filters" role="group" aria-label={t("board.filters")}>
          <select
            aria-label={t("board.filter.owner")}
            value={filter.owner}
            onChange={(e) => setFilter({ owner: e.target.value })}
          >
            <option value="">{t("board.filter.allOwners")}</option>
            <option value="me">{t("common.me")}</option>
            <option value="pool">{t("common.pool")}</option>
            <OwnerOptions team={team} label={(m) => awayLabel(m.id, m.name)} />
          </select>
          <select
            aria-label={t("board.filter.country")}
            value={filter.country}
            onChange={(e) => setFilter({ country: e.target.value })}
          >
            <option value="">{t("board.filter.allCountries")}</option>
            {countryOptions(lang).map(([code, name]) => (
              <option key={code} value={code}>
                {name} ({code})
              </option>
            ))}
          </select>
          <select
            aria-label={t("board.filter.source")}
            value={filter.source}
            onChange={(e) => setFilter({ source: e.target.value })}
          >
            <option value="">{t("board.filter.allSources")}</option>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {t(`source.${s}`)}
              </option>
            ))}
            {/* Birden çok kaynak seçiliyken kutu yanlışlıkla "Tüm kaynaklar" göstermesin. */}
            {filter.source.includes(",") && (
              <option value={filter.source}>
                {filter.source === LIVE_SOURCES
                  ? t("list.quick.noOldForm")
                  : filter.source
                      .split(",")
                      .map((s) => t(`source.${s}`))
                      .join(", ")}
              </option>
            )}
          </select>
          <button
            type="button"
            className="chip chip-bad hit"
            aria-pressed={filter.rotting}
            onClick={() => setFilter({ rotting: !filter.rotting })}
            title={t("activity.rottingHint")}
          >
            <Icon name="clock" size={14} /> {t("activity.rotting")}
          </button>
          <button
            type="button"
            className="chip chip-bad hit"
            aria-pressed={filter.never}
            onClick={() => setFilter({ never: !filter.never })}
          >
            <Icon name="phone" size={14} /> {t("board.quick.never")}
          </button>
          <button
            type="button"
            className="chip hit"
            aria-pressed={filter.hot}
            onClick={() => setFilter({ hot: !filter.hot })}
          >
            <Icon name="flame" size={14} /> {t("board.quick.hot")}
          </button>
          {isAdmin && (
            <button
              type="button"
              className="chip hit"
              aria-pressed={filter.warning}
              onClick={() => setFilter({ warning: !filter.warning })}
            >
              <Icon name="warn" size={14} /> {t("board.quick.warning")}
            </button>
          )}
          <button
            type="button"
            className="chip hit"
            aria-pressed={filter.old}
            onClick={() => setFilter({ old: !filter.old })}
            title={fold ? t("board.old.hint", { closed: fold.closedDays }) : undefined}
          >
            <Icon name="clock" size={14} /> {t("board.old.show")}
          </button>
          <OldFormFilter source={filter.source} onChange={(source) => setFilter({ source })} />
          {active && (
            <span className="ll-active">
              {t("board.filtersActive", { n: nActive })} ·{" "}
              <button
                type="button"
                className="link-btn"
                onClick={() => setFilter({ ...EMPTY_FILTER, old: filter.old })}
              >
                {t("board.filter.clear")}
              </button>
            </span>
          )}
        </div>
      </div>

      {!ref || !board ? (
        <div className="kanban" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} h={240} />
          ))}
        </div>
      ) : (
        <>
          <nav className="kb-stages" aria-label={t("board.stages")}>
            {ref.stages.map((s, i) => (
              <button
                key={s.code}
                type="button"
                className="kb-stage-btn"
                aria-current={seen === i ? "true" : undefined}
                onClick={() =>
                  boardRef.current?.querySelectorAll<HTMLElement>(".kb-col")[i]?.scrollIntoView({
                    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                    block: "nearest",
                    inline: "start",
                  })
                }
              >
                {splitStageName(refName(lang, "stage", s)).main}
                <span className="count">{cardsOf(s.code).length}</span>
              </button>
            ))}
          </nav>
          <div className="kanban" ref={boardRef} onScroll={onBoardScroll}>
            {ref.stages.map((s, stageIdx) => {
              const cards = cardsOf(s.code);
              const older = fold?.applied ? (fold.hiddenClosed[s.code] ?? 0) : 0;
              const total = cards.length + older;
              const name = splitStageName(refName(lang, "stage", s));
              const st = statsOf(s.code);
              const canDrop = dragging ? droppable(dragging.currentStage, s.code) : false;
              const blocked = dragging ? !canDrop && dragging.currentStage !== s.code : false;
              return (
                <div
                  key={s.code}
                  className={
                    "col kb-col" +
                    (over === s.code ? (canDrop ? " over-ok" : " over-no") : "") +
                    (blocked ? " blocked" : "")
                  }
                  style={{ ["--tone" as string]: `var(--col-${STAGE_TONE[s.code]})` }}
                  onDragOver={(e) => {
                    if (!dragging) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = canDrop ? "move" : "none";
                    if (over !== s.code) setOver(s.code);
                  }}
                  onDragLeave={() => over === s.code && setOver(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    drop(s.code);
                  }}
                >
                  <div className="col-head">
                    <span className="col-no">{stageIdx + 1}</span>
                    <span>
                      <b className="col-name">{name.main}</b>
                      <button
                        type="button"
                        className="col-info-btn"
                        aria-expanded={info.has(s.code)}
                        aria-controls={`col-info-${s.code}`}
                        aria-label={t("board.colInfo.label", { stage: name.main })}
                        title={t("board.colInfo.label", { stage: name.main })}
                        onClick={() => toggleInfo(s.code)}
                      >
                        <Icon name="info" size={14} />
                        <span className="col-info-txt no-cap" aria-hidden="true">
                          {t("board.colInfo.short")}
                        </span>
                      </button>
                      {name.sub && <span className="col-sub">{name.sub}</span>}
                    </span>
                    <span
                      className="col-count"
                      title={total > cards.length ? t("board.totalIn", { n: total }) : undefined}
                    >
                      {cards.length}
                      {total > cards.length && <small> / {total}</small>}
                    </span>
                    {st && cards.length > 0 && (
                      <span className="col-stats" title={t("board.stats.hint")}>
                        {st.totalEur > 0 && <b>{eur(st.totalEur, true)}</b>}
                        {st.unconverted > 0 && (
                          <span title={t("board.stats.unconverted", { n: st.unconverted })}>*</span>
                        )}
                        <span>{t("board.stats.avgDays", { n: st.avgDays })}</span>
                      </span>
                    )}
                  </div>
                  {info.has(s.code) && (
                    <p className="col-info" id={`col-info-${s.code}`} role="note">
                      {t(`board.colInfo.${s.code}`)}
                    </p>
                  )}
                  <div className="col-body">
                    {/* Yalnız eskisi olan sütunda "Boş" yazılmaz; sürüklerken bırakma yeri yine görünür. */}
                    {cards.length === 0 && ((dragging && canDrop) || older === 0) && (
                      <div className="col-empty">
                        {/* Boş sütun nasıl dolduğunu söyler (2026-12-01); sürüklerken bırakma yeri. */}
                        {dragging && canDrop ? t("board.dropHere") : t(`board.emptyHint.${s.code}`)}
                      </div>
                    )}
                    {cards.map((l) => cardFor(l, s))}
                    {older > 0 && (
                      <button
                        type="button"
                        className="link-btn kb-older no-cap"
                        title={t("board.olderClosedHint", { days: fold?.closedDays ?? 0 })}
                        onClick={() => setHashParams("list", new URLSearchParams({ stage: s.code }))}
                      >
                        {t("board.olderClosed", { n: older })}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {dialog}
      {contact.dialog}
    </section>
  );
}
