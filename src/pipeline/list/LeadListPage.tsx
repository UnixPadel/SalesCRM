import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button, Empty, Icon, IconButton, Skeleton, StatusTag, relDays } from "../../components/ui";
import { usePhone } from "../../components/useMediaQuery";
import { countryName, countryOptions } from "../../domain/constants";
import { dirOf, localeOf, refName, translate, useLang, type Lang } from "../../i18n";
import type {
  ActivityOutcomeDto,
  ActivityTypeDto,
  LeadDto,
  LeadListDto,
  StageCodeDto,
  UpdateLeadBody,
} from "../../modules/sales-pipeline/api/dto";
import { navigate, setHashParams } from "../../router";
import { useCrm } from "../../state/CrmContext";
import { pipelineApi } from "../api";
import { ACTIVITY_ICON, dueState, followUpLabel } from "../activityBits";
import { OldFormFilter, SourceBadge, StageMark, StageTag } from "../bits";
import { OLD_FORM_SOURCE } from "../boardFilter";
import { SelectBox } from "../bulk/SelectBox";
import { checkState } from "../bulk/selection";
import { useBulk } from "../bulk/useBulk";
import { stageLook, statusLook } from "../choiceLook";
import { contactApi } from "../contact/contactApi";
import { ContactLinks } from "../contact/ContactQuickBar";
import { ANSWER_LIST, CustomerStatusTag } from "../contact/LeadSections";
import {
  dateText,
  daysAgo,
  openWarnings,
  phoneText,
  productLine,
  productNamesOf,
  sourceText,
  warningText,
} from "../contact/trackingView";
import { ageTone, useErrorText, useNow, useReference, useTeamNames } from "../hooks";
import { useAwayLabel } from "../vacation";
import { CellEditors, type CellEditorsApi } from "./CellEditors";
import { ColumnFilterPopover } from "./ColumnFilterPopover";
import { ExcelImportDialog } from "./ExcelImportDialog";
import { PickCell, type PickOption } from "./PickCell";
import { SheetSyncBadge } from "./SheetSyncBadge";
import { ToolMenu } from "./ToolMenu";
import { revealFocus, useRowKeys } from "./useRowKeys";
import { SEGMENT_ICON, SEGMENT_TONE } from "../cleanup/cleanupView";
import { ANSWER_COLUMNS, cellAction, cellPerms, forwardStages, frozenRows, type CellAction } from "./cellEdit";
import { downloadBlob } from "./csv";
import { XLSX_MIME, buildWorkbook } from "./excelFile";
import { EXCEL_COLUMNS, excelHeader, excelRow, excelTexts, isEditable } from "./excelSync";
import {
  COLUMNS,
  GROUPS,
  PINNED_COLUMNS,
  columnRuns,
  groupSummary,
  otherReply,
  type ColumnDef,
  type Ctx,
  type GroupId,
} from "./listColumns";
import {
  activeFilterCount,
  applyFilters,
  clearFilters,
  clientFilters,
  hasFilterParams,
  searchRows,
  serverParams,
  sortRows,
  valueCounts,
} from "./listFilter";
import { groupOwners } from "../ownerGroups";

const COLLAPSE_KEY = "unixcrm.v2.listColumns";
const FILTER_KEY = "unixcrm.v2.listFilter";
const HIDDEN_KEY = "unixcrm.v2.listHidden";
const SIZES = [100, 200, 500] as const;
const DEFAULT_COLLAPSED: readonly GroupId[] = ["reach", "proposal", "form", "check"];

const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* yalnız kolaylık */
  }
};

/** Seçili değer listede yoksa (eski kullanıcı, tanınmayan ülke) kutu boş görünmesin. */
const withCurrent = (options: PickOption[], value: string, label: string): PickOption[] =>
  value && !options.some((o) => o.value === value) ? [{ value, label }, ...options] : options;

/** Düzenlemeden sonra görünüm değişene kadar korunan satır sırası (`frozenRows`). */
interface FrozenView {
  key: string;
  ids: string[];
  extra: ReadonlyMap<string, LeadListDto>;
}

/**
 * Lead listesi (Faz 7g, iş emri §5.4): Excel SATIŞ TAKİP'in karşılığı ve açılış sayfası. Sütun grupları Excel'deki
 * gibi; başlık menüleri otomatik süzgeç gibi; ✔/✘ Excel'in sembolleri. Ulaşım, dönüş, teklif ve takip sütunları temas
 * kayıtlarından türetilir (elle yazılmaz). Hücreye tıklamak o hücrenin düzenlemesini açar: temas sütunlarında ön
 * seçimli "İletişim kaydet", tek değerli alanlarda yerinde seçim, diğerlerinde küçük form (`cellEdit`).
 */
export function LeadListPage({ params }: { params: URLSearchParams }) {
  const { t, lang } = useLang();
  const { user, isAdmin, isViewer, toast } = useCrm();
  const { ref, stageName } = useReference();
  const { team, nameOf } = useTeamNames();
  const awayLabel = useAwayLabel();
  const errText = useErrorText();
  const now = useNow(60_000);
  // Telefonda tablo yerine kart listesi; hücre düzenleme tablet ve masaüstünde kalır.
  const phone = usePhone();
  const [rows, setRows] = useState<LeadListDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  // Ekrandaki satırların okunduğu sunucu süzgeci: yenileme başarısızsa yalnız aynı süzgecin satırları ekranda kalır.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [collapsed, setCollapsed] = useState<GroupId[]>(() =>
    // Varsayılan görünüm sade (2026-11-20): kim, ne zaman, hangi aşama, son temas, sıradaki iş açık; ulaşım
    // kanalları, teklif, form cevapları ve kontrol tek özet hücresine katlı. "Sütunlar" menüsünden açılır, seçim
    // tarayıcıda kalır. Sabit gruplar (Ürünler) hiç daralmaz; tarayıcıda kalmış eski daraltma kaydı da yok sayılır.
    read<GroupId[]>(COLLAPSE_KEY, [
      ...DEFAULT_COLLAPSED,
      ...(window.innerWidth < 768 ? ["customer" as const] : []),
    ]).filter((g) => !GROUPS.find((x) => x.id === g)?.fixed),
  );
  const [hiddenCols, setHiddenCols] = useState<string[]>(() => read<string[]>(HIDDEN_KEY, []));
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [frozen, setFrozen] = useState<FrozenView | null>(null);
  const editors = useRef<CellEditorsApi>(null);
  const rowKeys = useRowKeys();
  const seq = useRef(0);
  const serverKey = serverParams(params).toString();
  const viewKey = params.toString();
  const view = useRef<{ key: string; shown: LeadListDto[]; serverFiltered: boolean }>({
    key: viewKey,
    shown: [],
    serverFiltered: false,
  });

  // Filtre hatırlama: URL'de süzgeç yoksa ve rapordan gelinmediyse son süzgeç uygulanır.
  useEffect(() => {
    if (hasFilterParams(params)) return;
    const saved = read<string>(FILTER_KEY, "");
    if (saved) setHashParams("list", new URLSearchParams(saved), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!params.has("from")) {
      const keep = new URLSearchParams(params);
      keep.delete("page");
      write(FILTER_KEY, activeFilterCount(keep) ? keep.toString() : "");
    }
  }, [params]);

  const load = useCallback(() => {
    const n = ++seq.current;
    contactApi
      .leads(new URLSearchParams(serverKey))
      .then((r) => n === seq.current && (setRows(r), setLoadedKey(serverKey), setError(null), setRetrying(false)))
      .catch((e) => n === seq.current && (setError(e), setRetrying(false)));
  }, [serverKey]);
  useEffect(load, [load]);
  // Yenileme başarısız: eldeki satırlar silinmez, üstte uyarı durur. Hiç satır yoksa (ya da satırlar başka süzgecinse)
  // listenin yerinde hata yazar.
  const stale = !!error && rows !== null && loadedKey === serverKey;
  const failed = !!error && !stale;
  const retry = useCallback(() => {
    setRetrying(true);
    load();
  }, [load]);
  // Uyarı listenin üstündedir; aşağıda çalışan kişi de bildirimle görür.
  useEffect(() => {
    if (stale) toast(t("list.stale"), { bad: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);
  // Bağlantı geri gelince liste kendiliğinden yenilenir.
  useEffect(() => {
    if (!error) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [error, retry]);
  // Süzgeç, sıralama, arama ya da sayfa değişince satırlar yeniden kurala uyar.
  useEffect(() => setFrozen((f) => (f && f.key !== viewKey ? null : f)), [viewKey]);

  // Hücre düzenlemesi kaydedildi: satırlar yerinde kalır, yanıt hemen işlenir, liste arka planda yenilenir.
  const afterEdit = useCallback(
    (leadId?: string, lead?: LeadDto) => {
      const v = view.current;
      const merge = (row: LeadListDto): LeadListDto => (lead && row.id === lead.id ? { ...row, ...lead } : row);
      setFrozen((f) => {
        const base: FrozenView = f?.key === v.key ? f : { key: v.key, ids: v.shown.map((r) => r.id), extra: new Map() };
        const row = v.serverFiltered && leadId ? v.shown.find((r) => r.id === leadId) : undefined;
        return row ? { ...base, extra: new Map(base.extra).set(row.id, merge(row)) } : base;
      });
      if (lead) setRows((cur) => cur?.map(merge) ?? cur);
      load();
      // Sunucu süzgecinin dışına düşen satır listede gelmez; güncel hâli ayrıca okunur.
      if (leadId && v.serverFiltered) {
        const setExtra = (row: LeadListDto | null) =>
          setFrozen((f) => {
            if (f?.key !== v.key) return f;
            const extra = new Map(f.extra);
            if (row) extra.set(leadId, row);
            else extra.delete(leadId);
            return { ...f, extra };
          });
        pipelineApi
          .get(leadId)
          .then((d) => setExtra(d.lead))
          .catch(() => setExtra(null));
      }
    },
    [load],
  );

  const tz = ref?.timeZone ?? "Europe/Istanbul";
  const fmtDay = useMemo(() => new Intl.DateTimeFormat("en-CA", { timeZone: tz }), [tz]);
  // Bağlam dile göre kurulur: liste arayüz diliyle çizilir, içe aktarılan Excel kendi dışa aktarıldığı dille okunur.
  const ctxFor = useCallback(
    (l: Lang): Ctx => ({
      t: (key, vars) => translate(l, key, vars),
      lang: l,
      day: (iso: string) => fmtDay.format(new Date(iso)),
      nameOf,
      stageName: (c: string) => {
        const s = ref?.stages.find((x) => x.code === c);
        return s ? refName(l, "stage", s) : c;
      },
      countryName: (c: string) => countryName(c, l),
      sourceName: (s: string) => translate(l, `source.${s}`),
      productName: productNamesOf(ref?.products),
      now,
    }),
    [fmtDay, nameOf, ref, now],
  );
  const ctx = useMemo(() => ctxFor(lang), [ctxFor, lang]);

  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    // Süzgeç, sıralama ya da sayfa boyu değişince ilk sayfaya döner; sayfa okları `page`i kendisi yazar.
    p.delete("page");
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") p.delete(k);
      else p.set(k, v);
    }
    setHashParams("list", p, true);
  };
  // Arama kutusu: yazarken 250 ms bekler.
  useEffect(() => {
    const id = setTimeout(() => {
      if ((params.get("q") ?? "") !== search) set({ q: search || null });
    }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const groups = GROUPS.filter((g) => !g.adminOnly || isAdmin);
  // Kampanya sütunu yalnız izinli kişilere (sunucu da kampanya adlarını göndermez).
  const visibleCols = (g: GroupId) =>
    COLUMNS.filter((c) => c.group === g && !c.hidden && (c.id !== "campaign" || user?.seesCampaign === true));
  // Kullanıcının gizlediği sütunlar çift çizgili dar şerit olarak yerinde kalır (yan yana olanlar tek şerit).
  const runs = (g: GroupId) => columnRuns(visibleCols(g), hiddenCols);
  const nHidden = groups.reduce(
    (n, g) => n + runs(g.id).reduce((m, r) => m + (r.kind === "gap" ? r.cols.length : 0), 0),
    0,
  );
  const changeHidden = (change: (cur: string[]) => string[]) =>
    setHiddenCols((cur) => {
      const next = change(cur);
      write(HIDDEN_KEY, next);
      return next;
    });
  const showCols = (ids: readonly string[]) => changeHidden((cur) => cur.filter((id) => !ids.includes(id)));
  const hideCol = (c: ColumnDef) => {
    changeHidden((cur) => [...cur.filter((id) => id !== c.id), c.id]);
    toast(t("list.colHidden", { name: t(c.label) }), {
      action: { label: t("contact.undo"), run: () => showCols([c.id]) },
    });
  };
  // Şeridin bir hücresine gelince bütün şerit (başlık + satırlar) birlikte vurgulanır. Yeniden çizim yapmadan,
  // doğrudan sınıf ekleyerek: yüzlerce satırlık tabloda fare her geçişte React'i çalıştırmasın.
  const gapHover = (e: MouseEvent<HTMLTableElement>) => {
    const key = (e.target as HTMLElement).closest<HTMLElement>(".ll-gap")?.dataset["gap"];
    if (!key) return;
    for (const el of e.currentTarget.querySelectorAll(`.ll-gap[data-gap="${key}"]`)) {
      el.classList.toggle("hover", e.type === "mouseover");
    }
  };
  const stickyOf = (c: ColumnDef) => {
    const i = PINNED_COLUMNS.indexOf(c.id);
    return i < 0 ? "" : ` sticky s${i}`;
  };
  const filters = clientFilters(params, user?.id ?? null);
  const base = rows ? searchRows(rows, params.get("q")) : [];
  // `live` süzgece uyan satırlar (dışa aktarım bunu kullanır); `shown` ekranda duran satırlar.
  const live = rows ? sortRows(applyFilters(base, filters, ctx), params.get("sort"), ctx) : [];
  const shown = rows && frozen?.key === viewKey ? frozenRows(frozen.ids, rows, frozen.extra) : live;
  view.current = {
    key: viewKey,
    shown,
    serverFiltered: [...new URLSearchParams(serverKey).keys()].some((k) => k !== "limit"),
  };
  const size = Number(params.get("size")) || 100;
  const pages = Math.max(1, Math.ceil(shown.length / size));
  const page = Math.min(pages, Math.max(1, Number(params.get("page")) || 1));
  const pageRows = shown.slice((page - 1) * size, page * size);
  const nFilters = activeFilterCount(params);
  const withTest = params.get("includeTest") === "1";
  const sort = params.get("sort") || "-createdAt";
  const gapFiltered = (cols: readonly ColumnDef[]) => cols.some((c) => filters.has(c.id));
  const gapLabel = (cols: readonly ColumnDef[]) =>
    t("list.showCols", { names: cols.map((c) => t(c.label)).join(", ") }) +
    (gapFiltered(cols) ? ` (${t("list.filtered")})` : "");

  const toggleGroup = (g: GroupId) => {
    const next = collapsed.includes(g) ? collapsed.filter((x) => x !== g) : [...collapsed, g];
    setCollapsed(next);
    write(COLLAPSE_KEY, next);
  };
  // Excel'e aktar: süzülmüş satırlar, her zaman tam sütun düzeniyle (katlı grup ve gizli sütun dosyayı değiştirmez;
  // içe aktarım bu düzeni birebir arar). Yeşil başlık: içe alınan sütun, gri başlık: programın hesapladığı sütun.
  const exportXlsx = async () => {
    setExporting(true);
    try {
      const editable = EXCEL_COLUMNS.map((c) => isEditable(c.id));
      const data = await buildWorkbook({
        sheetName: t("list.title"),
        header: excelHeader(t),
        editable: [...editable, false],
        rows: live.map((l) => excelRow(l, ctx)),
        snapshot: live.map((l) => excelTexts(l, ctx)),
        rtl: dirOf(lang) === "rtl",
        info: {
          sheetName: t("xl.sheet.info"),
          lines: [
            t("xl.info.exported", {
              date: new Date().toLocaleString(localeOf(lang), {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: tz,
              }),
            }),
            t("xl.info.editable", {
              names: EXCEL_COLUMNS.filter((_, i) => editable[i])
                .map((c) => t(c.label))
                .join(", "),
            }),
            t("xl.info.readonly"),
            t("xl.info.layout"),
            t("xl.info.id"),
          ],
        },
      });
      downloadBlob(`satis-takip-${fmtDay.format(new Date())}.xlsx`, new Blob([data], { type: XLSX_MIME }));
      toast(t("xl.exported", { n: live.length }));
    } catch {
      toast(t("xl.exportFailed"), { bad: true });
    } finally {
      setExporting(false);
    }
  };
  const who = {
    userId: user?.id ?? null,
    isAdmin,
    isViewer,
    repsEditProducts: !!ref?.permissions?.repsEditProducts,
  };
  // Toplu işlem (2026-12-22): kutucuk, üzerinde işlem yetkisi olan satırlarda. Süzgeç değişince seçim ekranla kesişir.
  const selectable = (list: readonly LeadListDto[]) => list.filter((l) => cellPerms(l, who).canAct);
  const pageIds = selectable(pageRows).map((l) => l.id);
  const bulk = useBulk({
    rows: selectable(shown).map((l) => ({
      id: l.id,
      name: l.fullName,
      stage: l.currentStage,
      status: l.customerStatus,
      ownerId: l.assignedUserId,
      contacted: l.contact.count > 0,
    })),
    page: pageIds,
    onChanged: () => {
      setFrozen(null);
      load();
    },
  });
  const selectLead = (l: LeadListDto) =>
    cellPerms(l, who).canAct && (
      <SelectBox
        state={bulk.selected.has(l.id) ? "all" : "none"}
        label={t("bulk.selectLead", { name: l.fullName })}
        onChange={(on) => bulk.toggle([l.id], on)}
      />
    );
  const selectPage = (text?: string) =>
    pageIds.length > 0 && (
      <SelectBox
        state={checkState(bulk.selected, pageIds)}
        label={t("bulk.selectPage")}
        onChange={(on) => bulk.toggle(pageIds, on)}
      >
        {text}
      </SelectBox>
    );
  const saveLead = async (l: LeadListDto, run: () => Promise<LeadDto>, message: string) => {
    try {
      const saved = await run();
      toast(message);
      afterEdit(l.id, saved);
    } catch (e) {
      toast(errText(e), { bad: true });
    }
  };
  // Olumlu durum Üzerinde çalışılıyor'a taşır, İlgisiz Kaybedildi penceresiyle kaydedilir: akış CellEditors'ta.
  const setStatus = (l: LeadListDto, v: string) => editors.current?.setStatus(l, v || null);
  const take = async (l: LeadListDto) => {
    try {
      afterEdit(l.id, await pipelineApi.assign(l.id, { toUserId: user!.id }));
      toast(t("lead.taken"));
    } catch (e) {
      toast(errText(e), { bad: true });
      // Başkası az önce üstlendi: eski satır listeden kalksın.
      if ((e as { code?: string }).code === "assign.already_taken") load();
    }
  };
  const runAction = (a: Exclude<CellAction, { kind: "pick" }>, l: LeadListDto) =>
    a.kind === "log"
      ? editors.current?.log({ leadId: l.id, leadName: l.fullName, ...a.preset })
      : editors.current?.form(a.form, l.id);

  // Süzgecin simgesi, satırlardaki uyarının rengindedir: kırmızı ihmal, turuncu dikkat.
  const chip = (key: string, value: string, label: string, icon: string, tone?: "bad" | "warn") => {
    const on = params.get(key) === value;
    return (
      <button
        type="button"
        className={"chip hit" + (tone ? ` chip-${tone}` : "")}
        aria-pressed={on}
        onClick={() => set({ [key]: on ? null : value })}
      >
        <Icon name={icon} size={14} /> {label}
      </button>
    );
  };

  const cell = (c: ColumnDef, l: LeadListDto) => {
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
    const short = (iso: string) =>
      new Date(iso).toLocaleDateString(localeOf(lang), { day: "2-digit", month: "2-digit" });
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
    const perms = cellPerms(l, who);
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
          onClick={() => runAction(action, l)}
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
            {selectLead(l)}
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
                  onClick={() => editors.current?.log({ leadId: l.id, leadName: l.fullName })}
                >
                  <Icon name="edit" size={14} /> {t("contact.log")}
                </button>
              )}
              {l.source === OLD_FORM_SOURCE && <SourceBadge source={l.source} />}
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
                  onClick={() => runAction(action, l)}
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
              onQuick={(type, outcome) => editors.current?.quick(l.id, type, outcome)}
              onDetails={(type, outcome, focus) =>
                editors.current?.log({ leadId: l.id, leadName: l.fullName, type, outcome, ...(focus ? { focus } : {}) })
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
          (v) => saveLead(l, () => pipelineApi.update(l.id, { country: v || null }), t("lead.saved")),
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
              {!isViewer && !isAdmin && (
                <Button size="sm" onClick={() => take(l)}>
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
          (v) => saveLead(l, () => pipelineApi.assign(l.id, { toUserId: v || null }), t("lead.assigned")),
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
            onQuick={(type, outcome) => editors.current?.quick(l.id, type, outcome)}
            onDetails={(type, outcome, focus) =>
              editors.current?.log({ leadId: l.id, leadName: l.fullName, type, outcome, ...(focus ? { focus } : {}) })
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
            ...(ref?.customerStatuses ?? []).map((s) => ({
              value: s.code,
              label: t(`customerStatus.${s.code}`),
              look: statusLook(s.code),
            })),
          ],
          (v) => setStatus(l, v),
          true,
        );
      case "stage":
        return pick(
          <StageTag code={l.currentStage} />,
          l.currentStage,
          stageName(l.currentStage),
          () =>
            [l.currentStage, ...forwardStages(ref?.stages ?? [], l.currentStage)].map((s) => ({
              value: s,
              label: stageName(s),
              look: stageLook(s),
            })),
          (v) => editors.current?.moveStage(l, v as StageCodeDto),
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
        const when = (iso: string) =>
          new Date(iso).toLocaleString(localeOf(lang), {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          });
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
            ...(ref?.[answer.ref] ?? [])
              .map((x) => (typeof x === "string" ? x : x.code))
              .map((code) => ({ value: code, label: t(`${answer.prefix}.${code}`) })),
          ],
          (next) =>
            saveLead(l, () => pipelineApi.update(l.id, { [field]: next || null } as UpdateLeadBody), t("lead.saved")),
        );
      }
    }
  };

  // Ad hücresi satırın başlığıdır: ekran okuyucu öteki hücrelerde kimin satırında olduğunu söyler.
  const bodyCell = (c: ColumnDef, g: GroupId, l: LeadListDto) => {
    const className = `g-${g} c-${c.id}` + stickyOf(c);
    return c.id === "name" ? (
      <th key={c.id} scope="row" className={className}>
        {cell(c, l)}
      </th>
    ) : (
      <td key={c.id} className={className}>
        {cell(c, l)}
      </td>
    );
  };

  const fromReport = params.get("from");
  // Süzünce, arayınca ya da sayfa değişince sonuç ekran okuyucuya da söylenir; metin değişmezse yeniden okunmaz.
  const announce = failed
    ? t(retrying ? "common.loading" : "list.loadError")
    : rows
      ? t("list.count", { n: shown.length }) + (pages > 1 ? ` · ${t("list.page", { p: page, n: pages })}` : "")
      : "";
  return (
    <section className="pl-page ll-page" aria-labelledby="ll-h">
      <p className="sr-only" role="status">
        {announce}
      </p>
      <div className="ll-toolbar">
        {/* Üst satır: liste ve araçlar. Alt satır: yalnız listeyi daraltan süzgeçler ve sayfalama. */}
        <div className="ll-bar">
          <h1 id="ll-h">
            {t("list.title")}
            {rows && <span className="muted"> · {t("list.count", { n: shown.length })}</span>}
          </h1>
          <input
            className="ll-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("list.search")}
            aria-label={t("list.search")}
          />
          {phone && (
            <label className="ll-sort">
              {t("list.sortBy")}
              <select value={sort} onChange={(e) => set({ sort: e.target.value })}>
                {[
                  ["-createdAt", "list.sort.newest"],
                  ["createdAt", "list.sort.oldest"],
                  ["name", "list.sort.name"],
                ].map(([v, k]) => (
                  <option key={v} value={v}>
                    {t(k!)}
                  </option>
                ))}
                {!["-createdAt", "createdAt", "name"].includes(sort) && (
                  <option value={sort}>{t("list.sort.custom")}</option>
                )}
              </select>
            </label>
          )}
          <div className="ll-tools">
            {isAdmin && <SheetSyncBadge now={now} onSynced={load} />}
            <ToolMenu
              className="ll-cols"
              icon="columns"
              label={t("list.columns")}
              badge={
                nHidden > 0 && (
                  <span className="ll-hidden-n" title={t("list.showAllCols", { n: nHidden })}>
                    <span className="sr-only">{t("list.hiddenCount", { n: nHidden })}</span>
                    <span aria-hidden="true">{nHidden}</span>
                  </span>
                )
              }
            >
              {groups
                .filter((g) => !g.fixed)
                .map((g) => (
                  <label key={g.id} className="menu-item">
                    <input type="checkbox" checked={!collapsed.includes(g.id)} onChange={() => toggleGroup(g.id)} />{" "}
                    {t(g.label)}
                  </label>
                ))}
              {nHidden > 0 && (
                <button type="button" className="menu-item ll-show-all" onClick={() => changeHidden(() => [])}>
                  <Icon name="eye" size={14} /> {t("list.showAllCols", { n: nHidden })}
                </button>
              )}
            </ToolMenu>
            {/* Dışa aktarım satışçıya da açık (gördüğü lead'ler iner) ve tek aracı olduğu için düğme olarak durur;
                yöneticinin Excel işleri ve test lead'leri "Diğer" menüsündedir. */}
            {!isAdmin && !isViewer && (
              <Button icon="download" onClick={() => void exportXlsx()} disabled={!live.length} loading={exporting}>
                {t("list.export")}
              </Button>
            )}
            {isAdmin && (
              <ToolMenu label={t("list.more")} busy={exporting}>
                <button
                  type="button"
                  className="menu-item"
                  disabled={!live.length || exporting}
                  onClick={() => void exportXlsx()}
                >
                  <Icon name="download" size={16} /> {t("list.export")}
                </button>
                {/* İçe aktarım masaüstü işi (dosya seçip sütun eşlemek); telefonda gösterilmez. */}
                {!phone && (
                  <button type="button" className="menu-item" disabled={!ref} onClick={() => setImporting(true)}>
                    <Icon name="upload" size={16} /> {t("list.import")}
                  </button>
                )}
                <label className="menu-item ll-more-test">
                  <input
                    type="checkbox"
                    checked={withTest}
                    onChange={(e) => set({ includeTest: e.target.checked ? "1" : null })}
                  />{" "}
                  {t("inbox.includeTest")}
                </label>
              </ToolMenu>
            )}
          </div>
        </div>
        <div className="ll-filters">
          <div className="chips" role="group" aria-label={t("list.quick")}>
            {chip("owner", "pool", t("common.pool"), "users")}
            {chip("contact", "never", t("list.quick.never"), "phone", "bad")}
            {chip("hot", "1", t("hot.short"), "flame", "warn")}
            {chip("rotting", "1", t("activity.rotting"), "clock", "bad")}
            {isAdmin && chip("warning", "1", t("list.quick.warning"), "warn", "warn")}
          </div>
          <OldFormFilter source={params.get("source") ?? ""} onChange={(source) => set({ source })} />
          {/* Menüdeki seçim kapalıyken de görünsün; basınca kalkar. */}
          {isAdmin && withTest && (
            <button type="button" className="chip hit" aria-pressed onClick={() => set({ includeTest: null })}>
              {t("inbox.includeTest")} <Icon name="x" size={14} />
            </button>
          )}
          {nFilters > 0 && (
            <span className="ll-active">
              {t("list.activeFilters", { n: nFilters })} ·{" "}
              <button
                type="button"
                className="link-btn"
                onClick={() => (setSearch(""), setHashParams("list", clearFilters(params), true))}
              >
                {t("board.filter.clear")}
              </button>
            </span>
          )}
          {!failed && (pages > 1 || shown.length > 100) && (
            <div className="ll-pager">
              {pages > 1 && (
                <span className="ll-pages">
                  <IconButton
                    icon="arrowL"
                    label={t("list.prevPage")}
                    disabled={page <= 1}
                    onClick={() => set({ page: String(page - 1) })}
                  />
                  {t("list.page", { p: page, n: pages })}
                  <IconButton
                    icon="arrow"
                    label={t("list.nextPage")}
                    disabled={page >= pages}
                    onClick={() => set({ page: String(page + 1) })}
                  />
                </span>
              )}
              <label>
                {t("list.pageSize")}{" "}
                <select value={size} onChange={(e) => set({ size: e.target.value })}>
                  {SIZES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      </div>
      {fromReport && (
        <div className="ll-from" role="note">
          <Icon name={fromReport === "today" ? "calendar" : "chart"} size={16} />
          <span>
            {fromReport === "today" ? t("list.fromToday") : t("list.fromReport")}
            {params.get("fromLabel") ? `: ${params.get("fromLabel")}` : ""} · {t("list.count", { n: shown.length })}
          </span>
          <a
            className="btn btn-sec btn-sm"
            href={
              fromReport === "today"
                ? "#/activities"
                : // İnilen rapor, dönemi ve süzgeçleriyle; eski bağlantılarda yalnız sekmesi.
                  `#/reports?${params.get("fromQuery") || `tab=${params.get("fromTab") === "team" ? "team" : "summary"}`}`
            }
          >
            {fromReport === "today" ? t("list.backToday") : t("list.backReport")}
          </a>
        </div>
      )}
      {rows && rows.length >= 2000 && <p className="muted">{t("list.capped")}</p>}

      {stale && (
        <div className="ll-from ll-stale" role="note">
          <Icon name="warn" size={16} />
          <span>{t("list.stale")}</span>
          <Button size="sm" icon="refresh" loading={retrying} onClick={retry}>
            {t("common.retry")}
          </Button>
        </div>
      )}

      {failed ? (
        <Empty title={t("list.loadError")} level={2}>
          <Button icon="refresh" loading={retrying} onClick={retry}>
            {t("common.retry")}
          </Button>
        </Empty>
      ) : !rows ? (
        <div className="ll-skel" aria-busy="true" aria-label={t("common.loading")}>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} h={44} />
          ))}
        </div>
      ) : shown.length === 0 && nFilters === 0 && !params.get("q") ? (
        <Empty title={t("list.none")} level={2} />
      ) : shown.length === 0 ? (
        <Empty title={t("list.empty")} level={2}>
          <Button onClick={() => (setSearch(""), setHashParams("list", clearFilters(params), true))}>
            {t("board.filter.clear")}
          </Button>
        </Empty>
      ) : (
        <>
          {phone ? (
            <>
              {selectPage(t("bulk.selectPage"))}
              <ul className="ll-cards" aria-label={t("list.caption", { n: shown.length })}>
                {pageRows.map((l) => (
                  <LeadCard
                    key={l.id}
                    l={l}
                    now={now}
                    ctx={ctx}
                    owner={l.assignedUserId ? nameOf(l.assignedUserId) : t("common.pool")}
                    canAct={cellPerms(l, who).canAct}
                    select={selectLead(l)}
                    onLog={() => editors.current?.log({ leadId: l.id, leadName: l.fullName })}
                    onQuick={(type, outcome) => editors.current?.quick(l.id, type, outcome)}
                    onDetails={(type, outcome, focus) =>
                      editors.current?.log({
                        leadId: l.id,
                        leadName: l.fullName,
                        type,
                        outcome,
                        ...(focus ? { focus } : {}),
                      })
                    }
                  />
                ))}
              </ul>
            </>
          ) : (
            <div className="ll-wrap" tabIndex={0} role="region" aria-label={t("list.title")} aria-describedby="ll-keys">
              <p id="ll-keys" className="ll-keys">
                {t("list.keys")}
              </p>
              <table
                className={"ll" + (isViewer ? "" : " can-select")}
                onMouseOver={gapHover}
                onMouseOut={gapHover}
                onFocus={revealFocus}
              >
                <caption className="sr-only">{t("list.caption", { n: shown.length })}</caption>
                {groups.map((g) => (
                  <colgroup
                    key={g.id}
                    span={collapsed.includes(g.id) ? 1 : runs(g.id).length}
                    className={`cg-${g.id}`}
                  />
                ))}
                <thead>
                  <tr className="ll-groups">
                    {groups.map((g) => (
                      <th
                        key={g.id}
                        scope="colgroup"
                        colSpan={collapsed.includes(g.id) ? 1 : runs(g.id).length}
                        className={`g-${g.id}`}
                      >
                        {g.fixed ? (
                          <span>{t(g.label)}</span>
                        ) : (
                          <button
                            type="button"
                            className="g-btn"
                            aria-expanded={!collapsed.includes(g.id)}
                            onClick={() => toggleGroup(g.id)}
                          >
                            <Icon name="chevron" size={12} className={collapsed.includes(g.id) ? "rot" : ""} />{" "}
                            {t(g.label)}
                          </button>
                        )}
                      </th>
                    ))}
                  </tr>
                  <tr className="ll-cols">
                    {groups.map((g) =>
                      collapsed.includes(g.id) ? (
                        <th key={g.id} scope="col" className={`g-${g.id}`}>
                          <span className="ll-sel-cell">
                            {g.id === "lead" && selectPage()}
                            <span className="muted">{t("list.summary")}</span>
                          </span>
                        </th>
                      ) : (
                        runs(g.id).map((r) => {
                          if (r.kind === "gap") {
                            const label = gapLabel(r.cols);
                            return (
                              <th
                                key={`gap-${r.cols[0]!.id}`}
                                scope="col"
                                className={`g-${g.id} ll-gap`}
                                data-gap={r.cols[0]!.id}
                              >
                                <button
                                  type="button"
                                  className="ll-gap-btn"
                                  aria-label={label}
                                  title={label}
                                  onClick={() => showCols(r.cols.map((c) => c.id))}
                                >
                                  <span className="ll-gap-knob">
                                    <Icon name="expand" size={12} />
                                    {gapFiltered(r.cols) && <span className="th-dot" aria-hidden="true" />}
                                  </span>
                                  {r.cols.length > 1 && (
                                    <span className="ll-gap-n" aria-hidden="true">
                                      {r.cols.length}
                                    </span>
                                  )}
                                </button>
                              </th>
                            );
                          }
                          const c = r.col;
                          const dir = sort === c.id ? "asc" : sort === `-${c.id}` ? "desc" : null;
                          const f = filters.get(c.id);
                          const others = applyFilters(base, filters, ctx, c.id);
                          return (
                            <th
                              key={c.id}
                              scope="col"
                              aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
                              className={`g-${g.id}` + stickyOf(c)}
                            >
                              <span className="th-in">
                                {c.id === "createdAt" && selectPage()}
                                <span>{t(c.label)}</span>
                                <ColumnFilterPopover
                                  col={c}
                                  label={t(c.label)}
                                  counts={c.kind === "values" ? valueCounts(others, c, ctx) : []}
                                  selected={f?.values}
                                  text={f?.text}
                                  sort={dir}
                                  onSort={(d) => set({ sort: d === "asc" ? c.id : `-${c.id}` })}
                                  onApply={(v) =>
                                    set({
                                      [c.param]:
                                        v.text !== undefined
                                          ? v.text
                                          : v.values === null || v.values === undefined
                                            ? null
                                            : v.values.join(","),
                                    })
                                  }
                                />
                                {!PINNED_COLUMNS.includes(c.id) && (
                                  <button
                                    type="button"
                                    className="th-btn"
                                    aria-label={`${t(c.label)}: ${t("list.hideCol")}`}
                                    title={t("list.hideCol")}
                                    onClick={() => hideCol(c)}
                                  >
                                    <Icon name="eyeOff" size={14} />
                                  </button>
                                )}
                              </span>
                            </th>
                          );
                        })
                      ),
                    )}
                  </tr>
                </thead>
                <tbody {...rowKeys}>
                  {pageRows.map((l) => (
                    <tr key={l.id} className={bulk.selected.has(l.id) ? "is-picked" : undefined}>
                      {groups.map((g) =>
                        collapsed.includes(g.id) ? (
                          <td key={g.id} className={`g-${g.id}`}>
                            {g.id === "lead" ? (
                              <span className="ll-sel-cell">
                                {selectLead(l)}
                                <span>{groupSummary(g.id, l, ctx) || l.fullName}</span>
                              </span>
                            ) : (
                              groupSummary(g.id, l, ctx)
                            )}
                          </td>
                        ) : (
                          <Fragment key={g.id}>
                            {runs(g.id).map((r) =>
                              r.kind === "gap" ? (
                                <td
                                  key={`gap-${r.cols[0]!.id}`}
                                  className={`g-${g.id} ll-gap`}
                                  data-gap={r.cols[0]!.id}
                                  title={gapLabel(r.cols)}
                                  onClick={() => showCols(r.cols.map((c) => c.id))}
                                />
                              ) : (
                                bodyCell(r.col, g.id, l)
                              ),
                            )}
                          </Fragment>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <CellEditors ref={editors} onChanged={afterEdit} />
      {bulk.node}
      {importing && ref && (
        <ExcelImportDialog
          ctxFor={ctxFor}
          owners={team}
          refData={{
            customerStatuses: ref.customerStatuses.map((s) => s.code),
            installSites: ref.installSites,
            installTimelines: ref.installTimelines.map((x) => x.code),
            customerProfiles: ref.customerProfiles,
            courtCountBands: ref.courtCountBands,
            productQtyMax: ref.productQtyMax,
            products: ref.products,
          }}
          onClose={() => setImporting(false)}
          onApplied={load}
        />
      )}
    </section>
  );
}

/**
 * Telefon kartı: listenin ilk bakışta gereken kısmı (ad, aşama, sorumlu, yaş, sonraki adım, ürünler) ve tek
 * dokunuşla arama / WhatsApp / iletişim kaydı. Kartın tamamı lead sayfasını açar; ayrıntılı düzenleme orada.
 */
function LeadCard({
  l,
  now,
  ctx,
  owner,
  canAct,
  select,
  onLog,
  onQuick,
  onDetails,
}: {
  l: LeadListDto;
  now: number;
  ctx: Ctx;
  owner: string;
  canAct: boolean;
  /** Toplu işlem kutucuğu; yetki yoksa boş. */
  select: ReactNode;
  onLog: () => void;
  onQuick: (type: ActivityTypeDto, outcome: ActivityOutcomeDto) => Promise<void> | void;
  onDetails: (type: ActivityTypeDto, outcome: ActivityOutcomeDto, focus?: "file") => void;
}) {
  const { t, lang } = useLang();
  const tone = ageTone(l, now);
  const products = productLine(l.products, ctx.productName, 2);
  const due = l.nextActivity && dueState(l.nextActivity.dueAt, now);
  return (
    <li className="ll-card">
      <div className="ll-card-top">
        {select}
        <a
          className="ll-card-name"
          href={`#/lead/${encodeURIComponent(l.id)}`}
          onClick={(e) => (e.preventDefault(), navigate("lead", undefined, l.id))}
        >
          {l.fullName}
          {l.hot && (
            <span className="hot" title={t("hot.label")}>
              {" "}
              <Icon name="flame" size={14} />
              <span className="sr-only">{t("hot.short")}</span>
            </span>
          )}
        </a>
        {l.source === OLD_FORM_SOURCE && <SourceBadge source={l.source} />}
        <StageTag code={l.currentStage} />
      </div>
      <div className="ll-card-meta ll-card-who">
        {l.company && <span dir="auto">{l.company}</span>}
        {l.country && <span>{countryName(l.country, lang)}</span>}
        <span>{owner}</span>
      </div>
      <div className="ll-card-meta">
        <span className="ll-date">
          {dateText(l.createdAt, false, t, lang)}
          {tone && (
            <>
              <span className="ll-dot"> · </span>
              <span className={"age age-" + tone}>{daysAgo(l.createdAt, now, lang)}</span>
            </>
          )}
        </span>
        {l.contact.state === "never" ? (
          <span className="age age-bad">{t("summary.never")}</span>
        ) : l.nextActivity ? (
          <span className={"ll-due is-" + due}>
            <Icon name={ACTIVITY_ICON[l.nextActivity.type]} size={13} />
            {due === "overdue" && <span className="sr-only">{t("activity.overdue")}, </span>}
            {t("board.nextAt", { d: relDays(l.nextActivity.dueAt) })}
          </span>
        ) : l.followUp ? (
          <span className="ll-chain" title={followUpLabel(l.followUp, t)}>
            <Icon name="bell" size={13} />
            {t("board.nextAt", { d: relDays(l.followUp.at) })}
          </span>
        ) : null}
      </div>
      {products && <div className="ll-card-sub">{products}</div>}
      {(l.phoneE164 || canAct) && (
        <div className="ll-card-acts">
          {l.phoneE164 && (
            <ContactLinks
              compact
              phone={l.phoneE164}
              email={null}
              canLog={canAct}
              onQuick={onQuick}
              onDetails={onDetails}
            />
          )}
          {canAct && (
            <button
              type="button"
              className="ll-log"
              onClick={onLog}
              aria-label={t("contact.logFor", { name: l.fullName })}
            >
              <Icon name="edit" size={14} /> {t("contact.log")}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
