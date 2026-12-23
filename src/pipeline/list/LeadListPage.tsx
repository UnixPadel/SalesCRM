import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Button, Empty, Icon, IconButton, Skeleton } from "../../components/ui";
import { usePhone } from "../../components/useMediaQuery";
import { countryName } from "../../domain/constants";
import { dirOf, localeOf, refName, translate, useLang, type Lang } from "../../i18n";
import type { LeadDto, LeadListDto } from "../../modules/sales-pipeline/api/dto";
import { setHashParams } from "../../router";
import { useCrm } from "../../state/CrmContext";
import { pipelineApi } from "../api";
import { OldFormFilter } from "../bits";
import { SelectBox } from "../bulk/SelectBox";
import { checkState } from "../bulk/selection";
import { useBulk } from "../bulk/useBulk";
import { contactApi } from "../contact/contactApi";
import { productNamesOf } from "../contact/trackingView";
import { useErrorText, useNow, useReference, useTeamNames } from "../hooks";
import { useAwayLabel } from "../vacation";
import { CellEditors, type CellEditorsApi } from "./CellEditors";
import { ColumnFilterPopover } from "./ColumnFilterPopover";
import { ExcelImportDialog } from "./ExcelImportDialog";
import { LeadCard } from "./LeadCard";
import { LeadRows, stickyOf, type GroupLayout, type RowActions, type RowEnv } from "./LeadRows";
import { SheetSyncBadge } from "./SheetSyncBadge";
import { ToolMenu } from "./ToolMenu";
import { revealFocus } from "./useRowKeys";
import { cellPerms, frozenRows } from "./cellEdit";
import { downloadBlob } from "./csv";
import { XLSX_MIME, buildWorkbook } from "./excelFile";
import { EXCEL_COLUMNS, excelHeader, excelRow, excelTexts, isEditable } from "./excelSync";
import { COLUMNS, GROUPS, PINNED_COLUMNS, columnRuns, type ColumnDef, type Ctx, type GroupId } from "./listColumns";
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
import { reuseRows } from "./reuseRows";
import { useStableActions } from "./useStableActions";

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
  const { ref } = useReference();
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

  // Değişmeyen lead'ler eski nesneleriyle kalır (`reuseRows`): yenileme yalnız değişen satırları çizdirir.
  const load = useCallback(() => {
    const n = ++seq.current;
    contactApi
      .leads(new URLSearchParams(serverKey))
      .then(
        (r) =>
          n === seq.current &&
          (setRows((cur) => reuseRows(cur, r)), setLoadedKey(serverKey), setError(null), setRetrying(false)),
      )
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
  // Arama kutusu: yazarken 250 ms bekler. Baştaki ve sondaki boşluk aramayı değiştirmez.
  useEffect(() => {
    const id = setTimeout(() => {
      const q = search.trim();
      if ((params.get("q") ?? "").trim() !== q) set({ q: q || null });
    }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const filters = useMemo(() => clientFilters(params, user?.id ?? null), [params, user?.id]);
  // Süzgeci olan gizli sütunlar: şeridin ipucunda "(süzülü)" yazar. Metin olarak tutulur ki başka süzgeç değişince
  // düzen (ve bütün satırlar) yeniden kurulmasın.
  const filteredGaps = hiddenCols.filter((id) => filters.has(id)).join();
  // Kampanya sütunu yalnız izinli kişilere (sunucu da kampanya adlarını göndermez).
  const seesCampaign = user?.seesCampaign === true;
  // Kullanıcının gizlediği sütunlar çift çizgili dar şerit olarak yerinde kalır (yan yana olanlar tek şerit).
  const layout = useMemo(
    () =>
      GROUPS.filter((g) => !g.adminOnly || isAdmin).map((g): GroupLayout => {
        const cols = COLUMNS.filter((c) => c.group === g.id && !c.hidden && (c.id !== "campaign" || seesCampaign));
        return {
          id: g.id,
          label: g.label,
          fixed: !!g.fixed,
          collapsed: collapsed.includes(g.id),
          runs: columnRuns(cols, hiddenCols).map((r) => {
            if (r.kind === "col") return r;
            const filtered = r.cols.some((c) => filteredGaps.split(",").includes(c.id));
            const title = t("list.showCols", { names: r.cols.map((c) => t(c.label)).join(", ") });
            return { ...r, title: title + (filtered ? ` (${t("list.filtered")})` : "") };
          }),
        };
      }),
    [isAdmin, seesCampaign, collapsed, hiddenCols, filteredGaps, t],
  );
  const nHidden = layout.reduce(
    (n, g) => n + g.runs.reduce((m, r) => m + (r.kind === "gap" ? r.cols.length : 0), 0),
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
  const query = params.get("q");
  const order = params.get("sort");
  const base = useMemo(() => (rows ? searchRows(rows, query) : []), [rows, query]);
  // `live` süzgece uyan satırlar (dışa aktarım bunu kullanır); `shown` ekranda duran satırlar.
  const live = useMemo(() => sortRows(applyFilters(base, filters, ctx), order, ctx), [base, filters, order, ctx]);
  const shown = useMemo(
    () => (rows && frozen?.key === viewKey ? frozenRows(frozen.ids, rows, frozen.extra) : live),
    [rows, frozen, viewKey, live],
  );
  view.current = {
    key: viewKey,
    shown,
    serverFiltered: [...new URLSearchParams(serverKey).keys()].some((k) => k !== "limit"),
  };
  const size = Number(params.get("size")) || 100;
  const pages = Math.max(1, Math.ceil(shown.length / size));
  const page = Math.min(pages, Math.max(1, Number(params.get("page")) || 1));
  const pageRows = useMemo(() => shown.slice((page - 1) * size, page * size), [shown, page, size]);
  const nFilters = activeFilterCount(params);
  const withTest = params.get("includeTest") === "1";
  const sort = order || "-createdAt";
  const gapFiltered = (cols: readonly ColumnDef[]) => cols.some((c) => filters.has(c.id));
  // Başlık menüsünün sayıları yalnız menü açılınca hesaplanır.
  const countsOf = (c: ColumnDef) => valueCounts(applyFilters(base, filters, ctx, c.id), c, ctx);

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
  const repsEditProducts = !!ref?.permissions?.repsEditProducts;
  const userId = user?.id ?? null;
  const who = useMemo(
    () => ({ userId, isAdmin, isViewer, repsEditProducts }),
    [userId, isAdmin, isViewer, repsEditProducts],
  );
  // Toplu işlem (2026-12-22): kutucuk, üzerinde işlem yetkisi olan satırlarda. Süzgeç değişince seçim ekranla kesişir.
  const pageIds = useMemo(() => pageRows.filter((l) => cellPerms(l, who).canAct).map((l) => l.id), [pageRows, who]);
  const bulkRows = useMemo(
    () =>
      shown
        .filter((l) => cellPerms(l, who).canAct)
        .map((l) => ({
          id: l.id,
          name: l.fullName,
          stage: l.currentStage,
          status: l.customerStatus,
          ownerId: l.assignedUserId,
          contacted: l.contact.count > 0,
        })),
    [shown, who],
  );
  const bulk = useBulk({
    rows: bulkRows,
    page: pageIds,
    onChanged: () => {
      setFrozen(null);
      load();
    },
  });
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
  const act = useStableActions<RowActions>({
    toggle: (id, on) => bulk.toggle([id], on),
    save: saveLead,
    take,
    showCols,
    log: (o) => editors.current?.log(o),
    quick: async (...a) => editors.current?.quick(...a),
    moveStage: (...a) => editors.current?.moveStage(...a),
    setStatus: (...a) => editors.current?.setStatus(...a),
    form: (...a) => editors.current?.form(...a),
  });
  const env = useMemo<RowEnv>(
    () => ({ ctx, lang, who, refData: ref, awayLabel, team, layout, act }),
    [ctx, lang, who, ref, awayLabel, team, layout, act],
  );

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
              {layout
                .filter((g) => !g.fixed)
                .map((g) => (
                  <label key={g.id} className="menu-item">
                    <input type="checkbox" checked={!g.collapsed} onChange={() => toggleGroup(g.id)} /> {t(g.label)}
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
                  <LeadCard key={l.id} l={l} picked={bulk.selected.has(l.id)} env={env} />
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
                {layout.map((g) => (
                  <colgroup key={g.id} span={g.collapsed ? 1 : g.runs.length} className={`cg-${g.id}`} />
                ))}
                <thead>
                  <tr className="ll-groups">
                    {layout.map((g) => (
                      <th key={g.id} scope="colgroup" colSpan={g.collapsed ? 1 : g.runs.length} className={`g-${g.id}`}>
                        {g.fixed ? (
                          <span>{t(g.label)}</span>
                        ) : (
                          <button
                            type="button"
                            className="g-btn"
                            aria-expanded={!g.collapsed}
                            onClick={() => toggleGroup(g.id)}
                          >
                            <Icon name="chevron" size={12} className={g.collapsed ? "rot" : ""} /> {t(g.label)}
                          </button>
                        )}
                      </th>
                    ))}
                  </tr>
                  <tr className="ll-cols">
                    {layout.map((g) =>
                      g.collapsed ? (
                        <th key={g.id} scope="col" className={`g-${g.id}`}>
                          <span className="ll-sel-cell">
                            {g.id === "lead" && selectPage()}
                            <span className="muted">{t("list.summary")}</span>
                          </span>
                        </th>
                      ) : (
                        g.runs.map((r) => {
                          if (r.kind === "gap") {
                            const label = r.title;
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
                                  counts={() => countsOf(c)}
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
                <LeadRows rows={pageRows} selected={bulk.selected} env={env} />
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
