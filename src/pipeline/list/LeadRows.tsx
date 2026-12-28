import { Fragment, memo, type ReactNode } from "react";
import { Button, Icon, StatusTag } from "../../components/ui";
import { countryName, countryOptions } from "../../domain/constants";
import type { Lang } from "../../i18n";
import { DAY_MONTH, DAY_MONTH_TIME, formatDate } from "../../i18n/formatDate";
import type {
  LeadDto,
  LeadListDto,
  ReferenceDto,
  StageCodeDto,
  UpdateLeadBody,
} from "../../modules/sales-pipeline/api/dto";
import { navigate } from "../../router";
import { ACTIVITY_ICON, dueState, followUpLabel } from "../activityBits";
import { pipelineApi } from "../api";
import { SourceBadge, StageMark, StageTag } from "../bits";
import { OLD_FORM_SOURCE } from "../boardFilter";
import { SelectBox } from "../bulk/SelectBox";
import { stageLook, statusLook } from "../choiceLook";
import { SEGMENT_ICON, SEGMENT_TONE } from "../cleanup/cleanupView";
import { ContactLinks } from "../contact/ContactQuickBar";
import { ANSWER_LIST, CustomerStatusTag, WaitingProposalTag } from "../contact/LeadSections";
import {
  dateText,
  daysAgo,
  openWarnings,
  phoneText,
  productLine,
  sourceText,
  warningText,
} from "../contact/trackingView";
import { ageTone, type useTeamNames } from "../hooks";
import { groupOwners } from "../ownerGroups";
import type { CellEditorsApi } from "./CellEditors";
import { PickCell, type PickOption } from "./PickCell";
import { ANSWER_COLUMNS, cellAction, cellPerms, forwardStages, type CellAction } from "./cellEdit";
import {
  PINNED_COLUMNS,
  groupSummary,
  otherReply,
  type ColumnDef,
  type ColumnRun,
  type Ctx,
  type GroupId,
} from "./listColumns";
import { useRowKeys } from "./useRowKeys";

/** Satırların çağırdığı işler. Kimlikleri sabittir (`useStableActions`), satırı yeniden çizdirmez. */
export interface RowActions extends CellEditorsApi {
  toggle: (id: string, on: boolean) => void;
  save: (l: LeadListDto, run: () => Promise<LeadDto>, message: string) => Promise<void>;
  take: (l: LeadListDto) => Promise<void>;
  showCols: (ids: readonly string[]) => void;
}

/** Bir sütun grubunun ekrandaki hâli: katlı, ya da sütunlar ve gizli sütun şeritleri. */
export interface GroupLayout {
  id: GroupId;
  label: string;
  fixed: boolean;
  collapsed: boolean;
  runs: readonly (ColumnRun & { title?: string })[];
}

/** Bütün satırlarda aynı olan her şey; tek nesnedir, değişmedikçe satırlar yeniden çizilmez. */
export interface RowEnv {
  ctx: Ctx;
  lang: Lang;
  who: { userId: string | null; isAdmin: boolean; isViewer: boolean; repsEditProducts: boolean };
  refData: ReferenceDto | null;
  awayLabel: (userId: string | null | undefined, name: string) => string;
  team: ReturnType<typeof useTeamNames>["team"];
  layout: readonly GroupLayout[];
  act: RowActions;
}

interface RowProps {
  l: LeadListDto;
  picked: boolean;
  env: RowEnv;
}

export const stickyOf = (c: ColumnDef) => {
  const i = PINNED_COLUMNS.indexOf(c.id);
  return i < 0 ? "" : ` sticky s${i}`;
};

/** Seçili değer listede yoksa (eski kullanıcı, tanınmayan ülke) kutu boş görünmesin. */
const withCurrent = (options: PickOption[], value: string, label: string): PickOption[] =>
  value && !options.some((o) => o.value === value) ? [{ value, label }, ...options] : options;

/** Toplu işlem kutucuğu; yalnız işlem yetkisi olan satırda çizilir. */
export function RowSelect({ l, picked, env }: RowProps) {
  return (
    <SelectBox
      state={picked ? "all" : "none"}
      label={env.ctx.t("bulk.selectLead", { name: l.fullName })}
      onChange={(on) => env.act.toggle(l.id, on)}
    />
  );
}

/**
 * Tablonun gövdesi ve klavye gezinmesi. Sayfadan ayrıdır: aramaya yazmak, bildirim çıkması ya da menü açılması
 * yüzlerce satırı yeniden çizdirmez.
 */
export const LeadRows = memo(function LeadRows({
  rows,
  selected,
  env,
}: {
  rows: readonly LeadListDto[];
  selected: ReadonlySet<string>;
  env: RowEnv;
}) {
  const rowKeys = useRowKeys(rows, env);
  return (
    <tbody {...rowKeys}>
      {rows.map((l) => (
        <LeadRow key={l.id} l={l} picked={selected.has(l.id)} env={env} />
      ))}
    </tbody>
  );
});

/** Tek satır: yalnız kendi lead'i, seçimi ya da ortak bilgi değişince yeniden çizilir. */
const LeadRow = memo(function LeadRow({ l, picked, env }: RowProps) {
  const { ctx, lang, who, refData, awayLabel, team, layout, act } = env;
  const { t, now, nameOf, stageName } = ctx;
  const perms = cellPerms(l, who);
  const runAction = (a: Exclude<CellAction, { kind: "pick" }>) =>
    a.kind === "log" ? act.log({ leadId: l.id, leadName: l.fullName, ...a.preset }) : act.form(a.form, l.id);

  const cell = (c: ColumnDef) => {
    const ch = l.contact.channels;
    const yes = (b: boolean, extra?: string) =>
      b ? (
        <span className="yes">
          <Icon name="check" size={14} /> <span className="sr-only">{t("common.yes")}</span>
          {extra && <span>{extra}</span>}
        </span>
      ) : (
        // "Yok": Excel'deki gibi çarpı (ekip isteği, 2026-11-20), ✔ ile aynı çizgide; ekran okuyucu "Hayır" okur.
        <span className="no">
          <Icon name="x" size={14} />
          <span className="sr-only">{t("common.no")}</span>
        </span>
      );
    const short = (iso: string) => formatDate(iso, lang, DAY_MONTH);
    // Kanal hücresi: gönderim işareti, altında dönüş alındıysa "✔ dönüş 12.03" (tahminiyse ≈).
    const reachCell = (sent: ReactNode, replyAt: string | null, estimated: boolean) =>
      replyAt ? (
        <span className="ll-reach">
          {sent}
          <span className="ll-reply">
            <Icon name="check" size={12} /> {t("list.reply")} {estimated ? "≈ " : ""}
            {short(replyAt)}
          </span>
        </span>
      ) : (
        sent
      );
    const action = cellAction(c.id, l, perms);
    const column = t(c.label);
    // Temas ve form hücreleri: hücrenin tamamı tıklanır. Eylem yoksa içerik düz metin kalır.
    const editable = (content: ReactNode, state = c.csv(l, ctx) || "—") => {
      if (!action || action.kind === "pick") return content;
      const isLog = action.kind === "log";
      return (
        <button
          type="button"
          className="ll-cell"
          title={t(isLog ? "list.cell.logTip" : "list.cell.editTip", { column })}
          aria-label={
            isLog
              ? t("list.reach.log", { channel: column, state, name: l.fullName })
              : t("list.cell.edit", { column, state, name: l.fullName })
          }
          onClick={() => runAction(action)}
        >
          {content}
        </button>
      );
    };
    // Tek değerli hücreler: yerinde seçim.
    const pick = (
      content: ReactNode,
      value: string,
      state: string,
      options: () => PickOption[],
      onPick: (v: string) => unknown,
      menu = false,
    ) =>
      action?.kind === "pick" ? (
        <PickCell
          column={column}
          leadName={l.fullName}
          state={state}
          value={value}
          options={options}
          menu={menu}
          onPick={onPick}
        >
          {content}
        </PickCell>
      ) : (
        content
      );
    switch (c.id) {
      case "createdAt": {
        const tone = ageTone(l, now);
        return (
          <span className="ll-sel-cell">
            {perms.canAct && <RowSelect l={l} picked={picked} env={env} />}
            <span className="ll-date">
              {dateText(l.createdAt, false, t, lang)}
              {tone && (
                <>
                  <span className="ll-dot"> · </span>
                  <span className={"age age-" + tone}>{daysAgo(l.createdAt, now, lang)}</span>
                </>
              )}
            </span>
          </span>
        );
      }
      case "name":
        return (
          <span className="ll-name">
            <span className="ll-name-top">
              <StageMark code={l.currentStage} />
              <a
                href={`#/lead/${encodeURIComponent(l.id)}`}
                title={l.fullName}
                onClick={(e) => (e.preventDefault(), navigate("lead", undefined, l.id))}
              >
                {l.fullName}
              </a>
              {l.hot && (
                <span className="hot" title={t("hot.label")}>
                  <Icon name="flame" size={14} />
                  <span className="sr-only">{t("hot.short")}</span>
                </span>
              )}
            </span>
            <span className="ll-name-foot">
              {perms.canAct && (
                <button
                  type="button"
                  className="ll-log"
                  aria-label={t("contact.logFor", { name: l.fullName })}
                  onClick={() => act.log({ leadId: l.id, leadName: l.fullName })}
                >
                  <Icon name="edit" size={14} /> {t("contact.log")}
                </button>
              )}
              {l.source === OLD_FORM_SOURCE && <SourceBadge source={l.source} />}
              <WaitingProposalTag lead={l} />
            </span>
          </span>
        );
      case "phone": {
        // Boş hücrede yönetici numarayı ekler. Doluysa numara (seçilip kopyalanabilir), arama ve WhatsApp bağlantıları;
        // yönetici yanındaki kalemle düzeltir.
        if (!l.phoneE164) return editable("—");
        return (
          <span className="ll-phone">
            <span className="ll-with-pen">
              <span className="num">{phoneText(l.phoneE164)}</span>
              {action?.kind === "form" && (
                <button
                  type="button"
                  className="ll-pen"
                  title={t("lead.editContact")}
                  aria-label={`${t("lead.editContact")}: ${l.fullName}`}
                  onClick={() => runAction(action)}
                >
                  <Icon name="edit" size={14} />
                </button>
              )}
            </span>
            <ContactLinks
              compact
              phone={l.phoneE164}
              email={null}
              canLog={perms.canAct}
              onQuick={(type, outcome) => act.quick(l.id, type, outcome)}
              onDetails={(type, outcome, focus) =>
                act.log({ leadId: l.id, leadName: l.fullName, type, outcome, ...(focus ? { focus } : {}) })
              }
            />
          </span>
        );
      }
      case "excelNo":
        return String(l.extraAnswers?.["excel_no"] ?? "");
      case "country": {
        const text = l.country ? `${countryName(l.country)} (${l.country})` : "—";
        return pick(
          text,
          l.country ?? "",
          text,
          () =>
            withCurrent(
              [
                { value: "", label: "—" },
                ...countryOptions(lang).map(([code, name]) => ({ value: code, label: `${name} (${code})` })),
              ],
              l.country ?? "",
              text,
            ),
          (v) => act.save(l, () => pipelineApi.update(l.id, { country: v || null }), t("lead.saved")),
        );
      }
      case "owner": {
        const xo = typeof l.extraAnswers?.["excel_owner"] === "string" ? String(l.extraAnswers["excel_owner"]) : "";
        const owner = nameOf(l.assignedUserId);
        return pick(
          l.assignedUserId ? (
            awayLabel(l.assignedUserId, owner)
          ) : (
            // Excel sorumlusu satır içinde yazılmaz (sütunu uzatıyordu, 2026-11-19); ipucunda ve kendi sütununda.
            <span className="ll-pool" title={xo ? t("list.excelOwnerHint", { name: xo }) : undefined}>
              {t("common.pool")}
              {!who.isViewer && !who.isAdmin && (
                <Button size="sm" onClick={() => act.take(l)}>
                  {t("lead.take")}
                </Button>
              )}
            </span>
          ),
          l.assignedUserId ?? "",
          owner,
          () =>
            withCurrent(
              [
                { value: "", label: t("common.pool") },
                ...groupOwners(team).reps.map((m) => ({
                  value: m.id,
                  label: awayLabel(m.id, m.name),
                  group: t("team.group.reps"),
                })),
                ...groupOwners(team).managers.map((m) => ({
                  value: m.id,
                  label: awayLabel(m.id, m.name),
                  group: t("team.group.managers"),
                })),
              ],
              l.assignedUserId ?? "",
              owner,
            ),
          (v) => act.save(l, () => pipelineApi.assign(l.id, { toUserId: v || null }), t("lead.assigned")),
        );
      }
      case "excelOwner":
        return String(l.extraAnswers?.["excel_owner"] ?? "");
      case "source":
        return sourceText(l, t, t(`source.${l.source}`));
      case "email":
        // Boş hücrede yönetici bilgiyi ekler; doluysa bağlantılar ve hızlı kayıt çubuğu çalışır.
        if (action) return editable("—");
        return (
          <ContactLinks
            compact
            phone={null}
            email={l.email}
            canLog={perms.canAct}
            onQuick={(type, outcome) => act.quick(l.id, type, outcome)}
            onDetails={(type, outcome, focus) =>
              act.log({ leadId: l.id, leadName: l.fullName, type, outcome, ...(focus ? { focus } : {}) })
            }
          />
        );
      case "mail":
      case "wa": {
        const k = c.id === "mail" ? "email" : "whatsapp";
        if (!ch[k] && l.contact.state === "legacy") {
          const legacy = t("summary.legacyShort");
          return editable(<span className="muted">{legacy}</span>, legacy);
        }
        const n = ch[k]?.count ?? 0;
        const r = ch[k]?.firstReplyAt ?? null;
        return editable(
          reachCell(yes(n > 0, n > 1 ? `${n}` : undefined), r, !!ch[k]?.firstReplyEstimated),
          (n > 1 ? `${t("common.yes")} (${n})` : t(n ? "common.yes" : "common.no")) +
            (r ? ` · ${t("list.reply")} ${short(r)}` : ""),
        );
      }
      case "other": {
        const parts = (["call", "meeting", "site_visit", "proposal_sent", "other"] as const)
          .filter((x) => ch[x])
          .map((x) => `${t(`activity.type.${x}`)} ${ch[x]!.count}`);
        // Geçmişi bilinmeyen eski kayıtta "yok" denemez: Mail ve WhatsApp gibi "Kayıt yok (eski)".
        if (!parts.length && l.contact.state === "legacy") {
          const legacy = t("summary.legacyShort");
          return editable(<span className="muted">{legacy}</span>, legacy);
        }
        const r = otherReply(l);
        // "Diğer kanal" en sık telefondur; Toplantı ve Diğer diyalogda yanında durur.
        return editable(
          reachCell(yes(parts.length > 0, parts.join(" · ")), r, false),
          (parts.length ? parts.join(" · ") : t("common.no")) + (r ? ` · ${t("list.reply")} ${short(r)}` : ""),
        );
      }
      case "status":
        return pick(
          <CustomerStatusTag status={l.customerStatus} />,
          l.customerStatus ?? "",
          l.customerStatus ? t(`customerStatus.${l.customerStatus}`) : t("customerStatus.none"),
          () => [
            { value: "", label: t("customerStatus.none"), look: statusLook(null) },
            ...(refData?.customerStatuses ?? []).map((s) => ({
              value: s.code,
              label: t(`customerStatus.${s.code}`),
              look: statusLook(s.code),
            })),
          ],
          (v) => act.setStatus(l, v || null),
          true,
        );
      case "stage":
        return pick(
          <StageTag code={l.currentStage} />,
          l.currentStage,
          stageName(l.currentStage),
          () =>
            [l.currentStage, ...forwardStages(refData?.stages ?? [], l.currentStage)].map((s) => ({
              value: s,
              label: stageName(s),
              look: stageLook(s),
            })),
          (v) => act.moveStage(l, v as StageCodeDto),
          true,
        );
      case "proposal":
        return editable(l.proposal.given ? yes(true, l.proposal.at ? short(l.proposal.at) : undefined) : yes(false));
      case "products": {
        // İlk iki ürün yazılır, fazlası "+3" etiketiyle; tamamı ipucunda.
        const all = productLine(l.products, ctx.productName);
        const more = l.products.length - 2;
        return editable(
          l.products.length ? (
            <span className="ll-products-cell" title={all}>
              <span className="ll-products">{productLine(l.products.slice(0, 2), ctx.productName)}</span>
              {more > 0 && <span className="ll-more">+{more}</span>}
            </span>
          ) : (
            "—"
          ),
          all || "—",
        );
      }
      case "last":
        return editable(
          l.contact.lastAt ? (
            `${l.contact.lastAtEstimated ? "≈ " : ""}${short(l.contact.lastAt)} · ${daysAgo(l.contact.lastAt, now, lang)}`
          ) : l.contact.state === "legacy" ? (
            <span className="muted">{t("summary.legacyShort")}</span>
          ) : (
            <StatusTag tone="bad" icon="warn">
              {t("list.never")}
            </StatusTag>
          ),
        );
      case "first":
        return editable(
          l.contact.firstAt ? `${l.contact.firstAtEstimated ? "≈ " : ""}${short(l.contact.firstAt)}` : "—",
        );
      case "count":
        return editable(<span className="num">{l.contact.count}</span>);
      case "next": {
        if (l.currentStage === "WON") return "—";
        const when = (iso: string) => formatDate(iso, lang, DAY_MONTH_TIME);
        if (l.nextActivity) {
          // Renk panodaki kartla aynı: gecikmiş kırmızı, bugün yeşil, ileri tarih sakin. Gecikme yalnız renkle
          // anlatılmaz: simgesi uyarıya döner, ekran okuyucu "Gecikmiş" okur.
          const due = dueState(l.nextActivity.dueAt, now);
          const text = `${t(`activity.type.${l.nextActivity.type}`)} · ${when(l.nextActivity.dueAt)}`;
          return editable(
            <span className={"ll-due is-" + due}>
              <Icon name={due === "overdue" ? "warn" : ACTIVITY_ICON[l.nextActivity.type]} size={13} />
              {text}
            </span>,
            due === "overdue" ? `${t("activity.overdue")}, ${text}` : text,
          );
        }
        // Zincirdeki sonraki hatırlatma (2026-12-07): tıklayınca not zorunlu tarih değişikliği.
        if (l.followUp) {
          const label = followUpLabel(l.followUp, t);
          return editable(
            <span className="ll-chain" title={t("followUp.hint")}>
              <Icon name="bell" size={13} />
              <span>
                {label} · {when(l.followUp.at)}
              </span>
            </span>,
            `${label} · ${when(l.followUp.at)}`,
          );
        }
        if (l.currentStage === "LOST") return "—";
        return editable(
          <StatusTag tone="bad" icon="clock">
            {t("activity.rotting")}
          </StatusTag>,
          t("activity.rotting"),
        );
      }
      case "cleanup": {
        if (!l.cleanup) return "—";
        const seg = l.cleanup.segment;
        const hint =
          seg === "new"
            ? t("cleanup.ageDays", { n: l.cleanup.ageDays })
            : seg === "unreached"
              ? t("cleanup.channels", { n: l.cleanup.channelsTried })
              : t("cleanup.sinceContact", { n: l.cleanup.ageDays });
        return (
          <StatusTag tone={SEGMENT_TONE[seg]} icon={SEGMENT_ICON[seg]} title={hint}>
            {t(`cleanup.seg.${seg}`)}
            {l.cleanup.closeSuggested ? ` · ${t("cleanup.closeSuggested")}` : ""}
          </StatusTag>
        );
      }
      case "note": {
        const text = l.notes.length > 40 ? l.notes.slice(0, 40) + "…" : l.notes;
        return editable(
          l.notes ? (
            <span className="ll-note" title={l.notes} tabIndex={action ? undefined : 0}>
              {text}
            </span>
          ) : (
            ""
          ),
          text || "—",
        );
      }
      case "warn": {
        const ws = openWarnings(l.warnings);
        return editable(
          ws.length ? (
            <span
              className="inline-warn"
              title={ws.map((w) => warningText(w, t, stageName)).join("\n")}
              tabIndex={action ? undefined : 0}
            >
              <Icon name="warn" size={14} /> {ws.length}
            </span>
          ) : (
            "—"
          ),
        );
      }
      default: {
        const v = c.values?.(l, ctx)[0];
        const text = v && v !== "none" ? (c.valueLabel ? c.valueLabel(v, ctx) : v) : "—";
        const field = ANSWER_COLUMNS[c.id as keyof typeof ANSWER_COLUMNS];
        const answer = field && ANSWER_LIST.find((a) => a.key === field);
        if (!answer) return text;
        return pick(
          text,
          l[field] ?? "",
          text,
          () => [
            { value: "", label: "—" },
            ...(refData?.[answer.ref] ?? [])
              .map((x) => (typeof x === "string" ? x : x.code))
              .map((code) => ({ value: code, label: t(`${answer.prefix}.${code}`) })),
          ],
          (next) =>
            act.save(l, () => pipelineApi.update(l.id, { [field]: next || null } as UpdateLeadBody), t("lead.saved")),
        );
      }
    }
  };

  // Ad hücresi satırın başlığıdır: ekran okuyucu öteki hücrelerde kimin satırında olduğunu söyler.
  const bodyCell = (c: ColumnDef, g: GroupId) => {
    const className = `g-${g} c-${c.id}` + stickyOf(c);
    return c.id === "name" ? (
      <th key={c.id} scope="row" className={className}>
        {cell(c)}
      </th>
    ) : (
      <td key={c.id} className={className}>
        {cell(c)}
      </td>
    );
  };

  return (
    <tr className={picked ? "is-picked" : undefined}>
      {layout.map((g) =>
        g.collapsed ? (
          <td key={g.id} className={`g-${g.id}`}>
            {g.id === "lead" ? (
              <span className="ll-sel-cell">
                {perms.canAct && <RowSelect l={l} picked={picked} env={env} />}
                <span>{groupSummary(g.id, l, ctx) || l.fullName}</span>
              </span>
            ) : (
              groupSummary(g.id, l, ctx)
            )}
          </td>
        ) : (
          <Fragment key={g.id}>
            {g.runs.map((r) =>
              r.kind === "gap" ? (
                <td
                  key={`gap-${r.cols[0]!.id}`}
                  className={`g-${g.id} ll-gap`}
                  data-gap={r.cols[0]!.id}
                  title={r.title}
                  onClick={() => act.showCols(r.cols.map((c) => c.id))}
                />
              ) : (
                bodyCell(r.col, g.id)
              ),
            )}
          </Fragment>
        ),
      )}
    </tr>
  );
});
