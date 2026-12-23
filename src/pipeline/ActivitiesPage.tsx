import { useState } from "react";
import { onTabKey } from "../components/tabKeys";
import { Button, Empty, Icon, Skeleton } from "../components/ui";
import { useLang } from "../i18n";
import type { ActivityTypeDto, TodayDto, TodayItemDto } from "../modules/sales-pipeline/api/dto";
import { useCrm } from "../state/CrmContext";
import { ACTIVITY_ICON, ACTIVITY_TYPES, ActivityItem } from "./activityBits";
import { pipelineApi } from "./api";
import { SelectBox } from "./bulk/SelectBox";
import { checkState, type BulkLead } from "./bulk/selection";
import { useBulk } from "./bulk/useBulk";
import { useActivityEditor } from "./EditActivityDialog";
import { useErrorText, useNow, useTeamNames, useToday } from "./hooks";
import { ContactHistory } from "./contact/ContactHistory";
import { useLogContact } from "./contact/useLogContact";
import { canActOn } from "./list/cellEdit";
import { OwnerOptions } from "./ownerGroups";
import { setHashParams } from "../router";

const GROUPS = ["overdue", "today", "upcoming"] as const satisfies readonly (keyof TodayDto)[];

/**
 * "Bugün" (Faz 6a, 7g): iki sekme. Yapılacaklar: görünür lead'lerin açık işleri üç kümede (Kaybedildi'deki lead'in
 * işi sunucudan gelmez, 2026-12-17); "Tamamla…" Temas kaydet diyaloğunu tamamlama modunda açar; hiç ulaşılmamış sıcak
 * lead varsa şerit. Temas geçmişi: Excel TEMAS GEÇMİŞİ. Kutucuklarla seçilen lead'ler toplu değişir; yönetici önce
 * Sorumlu süzgeciyle (`?owner=`) bir kişinin işlerine iner (2026-12-22).
 */
export function ActivitiesPage({ params }: { params: URLSearchParams }) {
  const tab = params.get("tab") === "history" ? "history" : "todo";
  const { t } = useLang();
  return (
    <section className="pl-page today-page" aria-labelledby="today-h">
      <div className="today-bar">
        <h1 id="today-h">{t("today.title")}</h1>
        <div className="tabs" role="tablist" aria-label={t("today.title")}>
          {(["todo", "history"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={`today-tab-${k}`}
              aria-selected={tab === k}
              aria-controls="today-panel"
              tabIndex={tab === k ? 0 : -1}
              onKeyDown={onTabKey}
              className={"tab" + (tab === k ? " on" : "")}
              onClick={() =>
                setHashParams("activities", new URLSearchParams(k === "history" ? "tab=history" : ""), true)
              }
            >
              {t(`today.tab.${k}`)}
            </button>
          ))}
        </div>
      </div>
      <div id="today-panel" className="today-panel" role="tabpanel" aria-labelledby={`today-tab-${tab}`}>
        {tab === "history" ? <ContactHistory /> : <TodoList params={params} />}
      </div>
    </section>
  );
}

const toBulk = (x: TodayItemDto): BulkLead => ({
  id: x.lead.id,
  name: x.lead.fullName,
  stage: x.lead.currentStage,
  status: x.lead.customerStatus,
  ownerId: x.lead.assignedUserId,
  contacted: !!x.lead.lastType,
});

function TodoList({ params }: { params: URLSearchParams }) {
  const { t } = useLang();
  const { toast, isViewer, isAdmin, user } = useCrm();
  const { data, error, reload } = useToday();
  const contact = useLogContact(reload);
  const editor = useActivityEditor(reload);
  const { team, nameOf } = useTeamNames();
  const errText = useErrorText();
  const now = useNow(30_000);
  const [types, setTypes] = useState<Partial<Record<ActivityTypeDto, boolean>>>({});
  const typeOn = Object.values(types).some(Boolean);
  // Sorumlu süzgeci yalnız yöneticide: satışçı zaten yalnız kendi işlerini görür.
  const owner = isAdmin ? (params.get("owner") ?? "") : "";
  const mine = (items: TodayItemDto[]) =>
    owner ? items.filter((x) => (x.lead.assignedUserId ?? "pool") === owner) : items;
  const visible = (items: TodayItemDto[]) => mine(items).filter((x) => !typeOn || types[x.activity.type]);
  const who = { userId: user?.id ?? null, isAdmin, isViewer };
  const selectable = (items: TodayItemDto[]) => items.filter((x) => canActOn(x.lead.assignedUserId, who));
  const bulk = useBulk({
    rows: data ? GROUPS.flatMap((g) => selectable(visible(data[g]))).map(toBulk) : [],
    onChanged: reload,
  });

  if (error) {
    return (
      <Empty title={errText(error)}>
        <Button onClick={reload} icon="refresh">
          {t("common.retry")}
        </Button>
      </Empty>
    );
  }
  if (!data) {
    return (
      <div className="pl-page today-page" aria-busy="true">
        <Skeleton h={40} w={320} />
        <Skeleton h={120} />
        <Skeleton h={120} />
      </div>
    );
  }

  const all = [...data.overdue, ...data.today, ...data.upcoming];
  // Teklif hazırlama ve Saha ziyareti çipleri sayıları 0 iken gizli [U-M10].
  const chipTypes = ACTIVITY_TYPES.filter(
    (k) => (k !== "proposal_sent" && k !== "site_visit") || all.some((x) => x.activity.type === k),
  );
  const toggle = async (x: TodayItemDto, done: boolean) => {
    try {
      await pipelineApi.setActivityDone(x.activity.id, done);
      toast(done ? t("activity.done") : t("activity.reopened"));
      reload();
    } catch (e) {
      toast(errText(e), { bad: true });
    }
  };

  return (
    <>
      {data.hotUncontacted > 0 && (
        <div className="hot-banner" role="note">
          <Icon name="flame" size={18} />
          <span>{t("today.hot", { n: data.hotUncontacted })}</span>
          <a
            className="btn btn-sec btn-md"
            href="#/list?from=today&hot=1&contact=never"
            onClick={(e) => {
              e.preventDefault();
              setHashParams("list", new URLSearchParams("from=today&hot=1&contact=never"));
            }}
          >
            {t("today.openList")}
          </a>
        </div>
      )}
      <div className="today-bar">
        <p className="muted">
          {t("today.summary", {
            overdue: mine(data.overdue).length,
            today: mine(data.today).length,
            upcoming: mine(data.upcoming).length,
          })}
        </p>
        {isAdmin && (
          <label className="today-owner">
            {t("board.filter.owner")}
            <select
              value={owner}
              onChange={(e) => {
                const p = new URLSearchParams(params);
                if (e.target.value) p.set("owner", e.target.value);
                else p.delete("owner");
                setHashParams("activities", p, true);
              }}
            >
              <option value="">{t("board.filter.allOwners")}</option>
              <option value="pool">{t("common.pool")}</option>
              <OwnerOptions team={team} />
              {/* Listede olmayan kişi (pasif kullanıcı) bağlantıdan gelirse kutu boş görünmesin. */}
              {owner && owner !== "pool" && !team.some((m) => m.id === owner) && (
                <option value={owner}>{nameOf(owner)}</option>
              )}
            </select>
          </label>
        )}
        <div className="filters" role="group" aria-label={t("activity.type")}>
          {chipTypes.map((k) => (
            <button
              key={k}
              type="button"
              className="chip"
              aria-pressed={!!types[k]}
              onClick={() => setTypes({ ...types, [k]: !types[k] })}
            >
              <Icon name={ACTIVITY_ICON[k]} size={14} /> {t(`activity.type.${k}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="agroups">
        {GROUPS.map((g) => {
          const items = visible(data[g]);
          const ids = [...new Set(selectable(items).map((x) => x.lead.id))];
          return (
            <section key={g} className={"agroup " + g} aria-labelledby={`ag-${g}`}>
              <div className="agroup-head">
                <h2 id={`ag-${g}`}>
                  {t(`activity.${g}`)} <span className="count">{items.length}</span>
                </h2>
                {ids.length > 0 && (
                  <SelectBox
                    state={checkState(bulk.selected, ids)}
                    label={`${t("bulk.selectAll")}: ${t(`activity.${g}`)}`}
                    onChange={(on) => bulk.toggle(ids, on)}
                  >
                    {t("bulk.selectAll")}
                  </SelectBox>
                )}
              </div>
              {items.length ? (
                <div className="alist">
                  {items.map((x) => (
                    <ActivityItem
                      key={x.activity.id}
                      a={x.activity}
                      lead={{
                        ...x.lead,
                        company: isAdmin && x.lead.assignedUserId ? nameOf(x.lead.assignedUserId) : x.lead.company,
                      }}
                      canEdit={!isViewer}
                      select={
                        canActOn(x.lead.assignedUserId, who) && (
                          <SelectBox
                            state={bulk.selected.has(x.lead.id) ? "all" : "none"}
                            label={t("bulk.selectLead", { name: x.lead.fullName })}
                            onChange={(on) => bulk.toggle([x.lead.id], on)}
                          />
                        )
                      }
                      onToggle={(done) => toggle(x, done)}
                      onEdit={() => editor.edit(x.activity)}
                      onComplete={() =>
                        contact.openDialog({
                          leadId: x.lead.id,
                          leadName: x.lead.fullName,
                          type: x.activity.type,
                          activityId: x.activity.id,
                        })
                      }
                      lastLabel={
                        x.lead.lastOutcome
                          ? t("today.last", { outcome: t(`activity.outcome.${x.lead.lastOutcome}`) })
                          : undefined
                      }
                      now={now}
                    />
                  ))}
                </div>
              ) : g === "overdue" ? (
                <Empty title={t("today.emptyOverdue")} tone="ok" />
              ) : (
                <p className="tl-empty">{t(g === "today" ? "today.emptyToday" : "today.emptyUpcoming")}</p>
              )}
            </section>
          );
        })}
      </div>
      {contact.dialog}
      {editor.dialog}
      {bulk.node}
    </>
  );
}
