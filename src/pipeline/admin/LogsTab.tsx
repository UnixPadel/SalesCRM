import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Empty, Icon, Skeleton, fmtDate } from "../../components/ui";
import { useLang } from "../../i18n";
import type {
  ActionLogDto,
  ActionLogPageDto,
  ActionResultDto,
  ActionTypeDto,
} from "../../modules/sales-pipeline/api/dto.actionLog";
import { useCrm } from "../../state/CrmContext";
import { useErrorText, useReference, useTeamNames } from "../hooks";
import { downloadCsv, toCsv } from "../list/csv";
import { adminApi } from "./adminApi";
import { LoadError, SectionHead } from "./bits";

/**
 * Yönetim > Loglar (2026-11-20; 2026-11-27 bütün işlemler): kim, ne zaman, ne yaptı. Her satır bir cümledir ("… adlı
 * satışçı … leadinin aşamasını … aşamasına taşıdı."); cümle arayüz diline göre kurulur, lead adı lead sayfasına gider.
 * Lead işlemleri, yönetim paneli, elle başlatılan aktarımlar, oturumlar ve reddedilen denemeler aynı listededir.
 * Toplu işlem (2026-12-22) tek satırdır; açılınca içindeki lead'ler listelenir. Tek lead'in geçmişinde ve indirilen
 * dosyada lead başına satır kalır, "Toplu işlem" diye işaretlenir.
 * Kayıtlar yalnız okunur: arayüzde silme ya da düzenleme yoktur, sunucu ve veritabanı da reddeder.
 * Sekme yalnız oturumu `seesLogs` olan kişiye görünür; sunucu da izinsiz isteği 403 ile reddeder.
 * `#/admin?tab=logs&lead=<id>` tek bir lead'in geçmişini açar (lead sayfasındaki bağlantı).
 */

/** Süzgeçteki işlem grupları → işlem kodları. */
const GROUPS: Record<string, readonly ActionTypeDto[]> = {
  stage: ["stage.changed", "stage.undone"],
  info: ["lead.created", "lead.fields_updated", "lead.status_changed", "lead.deleted", "lead.restored"],
  contact: [
    "contact.logged",
    "contact.undone",
    "contact.deleted",
    "contact.updated",
    "activity.planned",
    "activity.updated",
    "activity.done",
    "activity.reopened",
    "activity.deleted",
  ],
  files: ["attachment.added", "attachment.deleted"],
  assign: ["lead.assigned", "vacation.started", "vacation.updated", "vacation.ended"],
  warnings: ["warning.checked", "warning.unchecked"],
  people: [
    "organization.created",
    "organization.updated",
    "organization.archived",
    "organization.unarchived",
    "person.merged",
  ],
  admin: [
    "territory.updated",
    "territory.deleted",
    "territory.applied_to_pool",
    "territory.reassigned",
    "pool.distributed",
    "product_catalog.imported",
    "settings.updated",
    "stage_mapping.updated",
    "field_mapping.updated",
    "field_mapping.deleted",
    "fx_rates.updated",
    "fx_rates.refreshed",
    "outbox.requeued",
    "inbox.requeued",
    "provider.outbound_updated",
    "checkpoint.restored",
  ],
  sync: ["sheet_sync.run", "st_customer_sync.run", "st_proforma.marked", "mail_stats.run"],
  session: ["auth.login", "auth.login_failed", "auth.logout"],
  other: ["request.other"],
};
const RESULTS: readonly ActionResultDto[] = ["ok", "denied", "rejected", "error"];

const PAGE = 100;
/** İndirme: sunucunun sayfa üst sınırıyla çekilir; dosya en çok bu kadar satır taşır (Excel rahat açar). */
const EXPORT_PAGE = 500;
const EXPORT_MAX = 20000;
/** Çeviride kullanıcı ve hedefin (lead, ülke, ayar…) yerini tutan işaretler; cümle bunlardan bölünüp kalın ad konur. */
const USER = "";
const LEAD = "";
/** Toplu işlem başkasının lead'lerindeyse o kişi ("Yuşa adına"). */
const OWNER = "\ue002";
const MARKS = /([\ue000-\ue002])/;
const ANONYMOUS = "anonymous";
/** Zamanlı işin aktörü (application/lostReturn.ts `SYSTEM_ACTOR`). */
const SYSTEM = "system";

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" ? v : 0);
/** Yerel takvim günü (YYYY-MM-DD) → o günün başlangıcı; `plusDays` ile sonraki gün. */
function dayStart(day: string, plusDays = 0): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const d = new Date(day + "T00:00:00");
  d.setDate(d.getDate() + plusDays);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}
const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Dosyadaki tarih: yerel saat, Excel'in tarih diye tanıyıp sıraladığı biçim. */
const localStamp = (iso: string) => {
  const d = new Date(iso);
  return `${localDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const isBulk = (e: ActionLogDto) => e.details["bulk"] === true;
const groupOf = (action: ActionTypeDto) => Object.keys(GROUPS).find((g) => GROUPS[g]!.includes(action));

export function LogsTab({ lead = "", level = 2 }: { lead?: string | undefined; level?: 1 | 2 }) {
  const { t } = useLang();
  const errText = useErrorText();
  const { nameOf } = useTeamNames();
  const { stageName } = useReference();
  const [actor, setActor] = useState("");
  const [group, setGroup] = useState("");
  const [result, setResult] = useState<ActionResultDto | "">("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // Lead sayfasından gelince yalnız o lead'in geçmişi (adres çubuğundaki `lead`).
  const [leadId, setLeadId] = useState(lead);
  const [page, setPage] = useState<ActionLogPageDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const { toast } = useCrm();
  const seq = useRef(0);

  // Arama kutusu yazarken her tuşta sunucuya gitmez.
  useEffect(() => {
    const h = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(h);
  }, [search]);

  const query = useCallback(
    (before?: string, limit = PAGE, grouped = true) =>
      adminApi.actionLogs({
        actor: actor || undefined,
        actions: group ? GROUPS[group] : undefined,
        target: leadId ? "lead" : undefined,
        targetId: leadId || undefined,
        q: q || undefined,
        result: result || undefined,
        from: dayStart(from),
        to: dayStart(to, 1),
        before,
        limit,
        grouped: grouped && !leadId,
      }),
    [actor, group, leadId, q, result, from, to],
  );

  // Bitiş başlangıçtan önceyse istek atılmaz: boş liste "hiçbir şey olmadı" sanılmasın, nedeni yazılır.
  const badRange = !!from && !!to && from > to;
  const reload = useCallback(() => {
    const n = ++seq.current;
    if (badRange) return Promise.resolve();
    return query()
      .then((p) => {
        if (n !== seq.current) return;
        setPage(p);
        setError(null);
      })
      .catch((e: unknown) => {
        if (n === seq.current) setError(e);
      });
  }, [query, badRange]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const more = async () => {
    if (!page?.next) return;
    const n = seq.current;
    setLoadingMore(true);
    try {
      const p = await query(page.next);
      if (n === seq.current) setPage({ items: [...page.items, ...p.items], next: p.next, actors: p.actors });
    } catch (e) {
      if (n === seq.current) setError(e);
    } finally {
      setLoadingMore(false);
    }
  };

  /** Sözlükte karşılığı olmayan kod olduğu gibi görünür. */
  const label = (prefix: string, code: string) => {
    const key = `${prefix}.${code}`;
    const out = t(key);
    return out === key ? code : out;
  };
  const who = (id: string) => (id === ANONYMOUS ? t("logs.anonymous") : id === SYSTEM ? t("logs.system") : nameOf(id));
  const fieldList = (v: unknown, prefix: string) =>
    (Array.isArray(v) ? v.map((f) => label(prefix, str(f))) : []).join(t("logs.listSep"));
  /** Cümledeki hedefin görünen adı: lead adı, ülke kodu, sağlayıcı… */
  const targetName = (e: ActionLogDto) =>
    e.targetType === "lead" ? e.leadName || e.targetLabel || t("logs.unnamedLead") : e.targetLabel || e.targetId || "";

  /** Cümle metni; kullanıcı ve hedefin yerinde USER / LEAD işaretleri durur. */
  const phrase = (e: ActionLogDto): string => {
    const d = e.details;
    const vars: Record<string, string> = { user: USER, lead: LEAD };
    let key: string = e.action;
    switch (e.action) {
      case "stage.changed":
        vars["to"] = stageName(str(d["to"]));
        if (str(d["from"])) vars["from"] = stageName(str(d["from"]));
        else key = "stage.changedTo";
        // Kaybedildi'den bir yıl sonra otomatik dönüş (2026-12-23): yapan kişi yok, boşalan müşteri durumu yazılır.
        if (d["auto"] === true) {
          key = str(d["previousStatus"]) ? "stage.returnedStatus" : "stage.returned";
          vars["status"] = label("customerStatus", str(d["previousStatus"]));
        }
        break;
      case "stage.undone":
        vars["to"] = stageName(str(d["to"]));
        break;
      case "lead.assigned": {
        const target = str(d["to"]);
        if (!target) key = d["auto"] === true ? "lead.autoReleased" : "lead.released";
        else if (target === e.actorUserId) key = "lead.claimed";
        else vars["to"] = nameOf(target);
        break;
      }
      case "lead.fields_updated":
        vars["fields"] = fieldList(d["fields"], "logs.field");
        break;
      case "lead.status_changed":
        if (str(d["status"])) vars["status"] = label("customerStatus", str(d["status"]));
        else key = "lead.status_cleared";
        break;
      case "contact.logged":
        if (str(d["type"]) && str(d["outcome"])) {
          vars["type"] = label("activity.type", str(d["type"]));
          vars["outcome"] = label("activity.outcome", str(d["outcome"]));
        } else key = "contact.loggedPlain";
        break;
      case "contact.deleted":
        vars["reason"] = str(d["reason"]);
        break;
      case "contact.updated":
      case "activity.updated":
        vars["type"] = label("activity.type", str(d["type"]) || "other");
        vars["fields"] = fieldList(d["fields"], "logs.afield");
        break;
      case "activity.planned":
      case "activity.done":
      case "activity.reopened":
      case "activity.deleted":
        vars["type"] = label("activity.type", str(d["type"]) || "other");
        break;
      case "attachment.added":
        key = d["image"] === true ? "attachment.image" : "attachment.file";
        vars["file"] = str(d["fileName"]);
        break;
      case "attachment.deleted":
        vars["file"] = str(d["fileName"]);
        break;
      case "lead.deleted":
        vars["reason"] = str(d["reason"]);
        break;
      case "warning.checked":
      case "warning.unchecked":
        vars["code"] = label("logs.warning", str(d["code"]));
        break;
      case "organization.updated":
        vars["fields"] = fieldList(d["fields"], "logs.ofield");
        break;
      case "territory.updated":
        vars["to"] = str(d["assignedUserId"]) ? nameOf(str(d["assignedUserId"])) : t("logs.pool");
        break;
      case "vacation.started":
      case "vacation.updated":
      case "vacation.ended": {
        // Kendi tatili mi, yöneticinin başkası için yaptığı mı; süresi dolunca kendiliğinden bitti mi.
        const subject = str(d["userId"]) || e.targetId || "";
        vars["who"] = nameOf(subject);
        vars["when"] = str(d["endsOn"])
          ? t("vacation.until", { date: fmtDate(str(d["endsOn"])) })
          : t("vacation.untilOff");
        vars["n"] = String(num(d["released"]));
        if (d["auto"] === true) key = "vacation.expired";
        else if (subject === e.actorUserId) key = `${e.action}.self`;
        if (e.action === "vacation.started" && num(d["released"]) > 0) key = `${key}.released`;
        break;
      }
      case "pool.distributed":
        vars["n"] = String(num(d["total"]));
        vars["k"] = String(num(d["users"]));
        break;
      case "product_catalog.imported":
        vars["n"] = String(num(d["rows"]));
        break;
      case "settings.updated":
        vars["fields"] = fieldList(d["fields"], "logs.sfield");
        break;
      case "provider.outbound_updated":
        key = d["enabled"] === true ? "provider.outbound_on" : "provider.outbound_off";
        break;
      case "auth.login_failed":
        vars["reason"] = label("logs.loginReason", str(d["reason"]));
        break;
      case "request.other":
        vars["method"] = str(d["method"]);
        vars["path"] = str(d["path"]);
        break;
      default:
        break;
    }
    return t(`logs.a.${key}`, vars);
  };

  /** Birden çok lead'i temsil eden toplu işlem satırı. */
  const bulkPhrase = (e: ActionLogDto, n: number): string => {
    const d = e.details;
    const vars: Record<string, string> = { user: USER, n: String(n) };
    let key: string = e.action;
    if (e.action === "stage.changed") vars["to"] = stageName(str(d["to"]));
    if (e.action === "lead.assigned") {
      const target = str(d["to"]);
      if (!target) key = "lead.released";
      else if (target === e.actorUserId) key = "lead.claimed";
      else vars["to"] = nameOf(target);
    }
    if (e.behalfOf) {
      key += ".for";
      vars["owner"] = OWNER;
    }
    return t(`logs.b.${key}`, vars);
  };
  /** Açılan listede lead adının yanındaki kısa bilgi: önceki aşama, önceki sorumlu… */
  const memberNote = (e: ActionLogDto, showOwner: boolean): string =>
    [memberDetail(e), showOwner && e.behalfOf ? t("logs.bulk.behalf", { owner: nameOf(e.behalfOf) }) : ""]
      .filter(Boolean)
      .join(" · ");
  const memberDetail = (e: ActionLogDto): string => {
    const d = e.details;
    switch (e.action) {
      case "stage.changed":
        return t("logs.bulk.fromStage", { v: stageName(str(d["from"])) });
      case "stage.undone":
        return t("logs.bulk.backTo", { v: stageName(str(d["to"])) });
      case "lead.assigned":
        return t("logs.bulk.fromOwner", { v: str(d["from"]) ? nameOf(str(d["from"])) : t("logs.pool") });
      default:
        return str(d["status"]) ? label("customerStatus", str(d["status"])) : "";
    }
  };

  /** Tek lead'lik satır: cümle, başkasının lead'iyse sonunda "· Yuşa adına". */
  const phraseFor = (e: ActionLogDto) =>
    phrase(e) + (e.behalfOf ? ` · ${t("logs.bulk.behalf", { owner: OWNER })}` : "");
  const sentence = (e: ActionLogDto): ReactNode => {
    const text = (e.bulkTotal ?? 0) > 1 ? bulkPhrase(e, e.bulkTotal!) : phraseFor(e);
    const name = targetName(e);
    return text.split(MARKS).map((part, i) =>
      part === USER ? (
        <b key={i}>
          <bdi>{who(e.actorUserId)}</bdi>
        </b>
      ) : part === OWNER ? (
        <b key={i}>
          <bdi>{nameOf(e.behalfOf ?? "")}</bdi>
        </b>
      ) : part === LEAD ? (
        e.targetType === "lead" && e.leadId ? (
          <a key={i} className="log-lead" href={`#/lead/${encodeURIComponent(e.leadId)}`}>
            <bdi>{name}</bdi>
          </a>
        ) : (
          <b key={i}>
            <bdi>{name}</bdi>
          </b>
        )
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );
  };
  const plain = (e: ActionLogDto) =>
    phraseFor(e)
      .split(USER)
      .join(who(e.actorUserId))
      .split(LEAD)
      .join(targetName(e))
      .split(OWNER)
      .join(nameOf(e.behalfOf ?? ""));

  /** Süzgece uyan bütün kayıtlar (yalnız ekrana yüklenenler değil) Excel'in açtığı CSV olarak iner. */
  const download = async () => {
    setDownloading(true);
    try {
      const items: ActionLogDto[] = [];
      let before: string | undefined;
      do {
        const p = await query(before, EXPORT_PAGE, false);
        items.push(...p.items);
        before = p.next ?? undefined;
      } while (before && items.length < EXPORT_MAX);
      const rows = items.map((e) => {
        const g = groupOf(e.action);
        return [
          localStamp(e.occurredAt),
          who(e.actorUserId),
          g ? t(`logs.group.${g}`) : e.action,
          targetName(e),
          t(`logs.result.${e.result}`),
          plain(e),
          isBulk(e) ? t("bulk.tag") : "",
        ];
      });
      const header = [
        t("logs.col.date"),
        t("logs.filter.user"),
        t("logs.filter.action"),
        t("logs.col.lead"),
        t("logs.filter.result"),
        t("logs.col.text"),
        t("bulk.tag"),
      ];
      downloadCsv(`loglar-${localDay(new Date())}.csv`, toCsv(header, rows));
      toast(t(before ? "logs.downloadCapped" : "logs.downloaded", { n: items.length }));
    } catch (e) {
      toast(errText(e), { bad: true });
    } finally {
      setDownloading(false);
    }
  };

  const filtered = Boolean(actor || group || result || q || from || to || leadId);
  const leadTitle = leadId ? page?.items.find((e) => e.targetId === leadId)?.leadName : undefined;
  return (
    <div className="adm-stack">
      <SectionHead title={t("logs.title")} help={t("logs.help")} level={level}>
        <Button
          icon="download"
          onClick={() => void download()}
          disabled={badRange || !page?.items.length}
          loading={downloading}
        >
          {t("logs.download")}
        </Button>
        <Button icon="refresh" onClick={() => void reload()}>
          {t("admin.refresh")}
        </Button>
      </SectionHead>
      {leadId && (
        <p className="log-scope">
          {t("logs.leadScope", { lead: leadTitle || t("logs.unnamedLead") })}{" "}
          <Button variant="ghost" onClick={() => setLeadId("")}>
            {t("logs.leadScopeClear")}
          </Button>
        </p>
      )}
      <div className="log-filters">
        <label className="field">
          <span className="field-l">{t("logs.filter.search")}</span>
          <input
            type="search"
            value={search}
            maxLength={100}
            placeholder={t("logs.filter.searchHint")}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-l">{t("logs.filter.user")}</span>
          <select value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="">{t("logs.filter.allUsers")}</option>
            {(page?.actors ?? (actor ? [actor] : []))
              .map((id) => ({ id, name: who(id) }))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          <span className="field-l">{t("logs.filter.action")}</span>
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">{t("logs.filter.allActions")}</option>
            {Object.keys(GROUPS).map((g) => (
              <option key={g} value={g}>
                {t(`logs.group.${g}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-l">{t("logs.filter.result")}</span>
          <select value={result} onChange={(e) => setResult(e.target.value as ActionResultDto | "")}>
            <option value="">{t("logs.filter.allResults")}</option>
            {RESULTS.map((r) => (
              <option key={r} value={r}>
                {t(`logs.result.${r}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-l">{t("logs.filter.from")}</span>
          <input
            type="date"
            value={from}
            max={to || undefined}
            aria-invalid={badRange || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-l">{t("logs.filter.to")}</span>
          <input
            type="date"
            value={to}
            min={from || undefined}
            aria-invalid={badRange || undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => {
              setActor("");
              setGroup("");
              setResult("");
              setSearch("");
              setQ("");
              setFrom("");
              setTo("");
              setLeadId("");
            }}
          >
            {t("logs.filter.clear")}
          </Button>
        )}
      </div>
      {badRange ? (
        <p className="sr-invalid" role="alert">
          <Icon name="warn" size={16} /> {t("reports.period.invalid")}
        </p>
      ) : error ? (
        <LoadError message={errText(error)} onRetry={() => void reload()} />
      ) : !page ? (
        <div aria-busy="true">
          <Skeleton h={240} />
        </div>
      ) : page.items.length === 0 ? (
        <Empty title={t(filtered ? "logs.emptyFiltered" : "logs.empty")} level={level === 1 ? 2 : 3}>
          {t(filtered ? "logs.emptyFilteredHint" : "logs.emptyHint")}
        </Empty>
      ) : (
        <>
          <ol className="log-list" aria-label={t("logs.title")}>
            {page.items.map((e) => (
              <li key={e.id}>
                <time dateTime={e.occurredAt}>{fmtDate(e.occurredAt, true)}</time>
                <span className="log-text">
                  {e.result !== "ok" && (
                    <span className={`tag log-result log-result-${e.result}`}>{t(`logs.result.${e.result}`)}</span>
                  )}
                  {(e.bulkTotal ?? 0) > 1 ? (
                    <BulkRow id={e.id} note={(m) => memberNote(m, !e.behalfOf)}>
                      {sentence(e)}
                    </BulkRow>
                  ) : (
                    <>
                      {isBulk(e) && <span className="tag log-result">{t("bulk.tag")}</span>}
                      {sentence(e)}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ol>
          {page.next && (
            <div>
              <Button onClick={() => void more()} loading={loadingMore}>
                {t("logs.more")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Toplu işlem satırı: cümle görünür, tıklanınca lead'ler yüklenip altında açılır. */
function BulkRow({ id, note, children }: { id: string; note: (e: ActionLogDto) => string; children: ReactNode }) {
  const { t } = useLang();
  const errText = useErrorText();
  const [items, setItems] = useState<ActionLogDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = () => {
    setError(null);
    adminApi.actionLogBulk(id).then(setItems, setError);
  };
  return (
    <details className="log-bulk" onToggle={(ev) => ev.currentTarget.open && !items && load()}>
      <summary>
        <Icon name="chevron" size={16} />
        <span>{children}</span>
      </summary>
      {error ? (
        <LoadError message={errText(error)} onRetry={load} />
      ) : !items ? (
        <div aria-busy="true">
          <Skeleton h={48} />
        </div>
      ) : (
        <ul>
          {items.map((e) => (
            <li key={e.id}>
              <a className="log-lead" href={`#/lead/${encodeURIComponent(e.leadId ?? "")}`}>
                <bdi>{e.leadName || t("logs.unnamedLead")}</bdi>
              </a>{" "}
              <small className="muted">{note(e)}</small>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
