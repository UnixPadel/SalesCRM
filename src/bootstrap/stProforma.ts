/**
 * UnixPadelST proforma işareti (2026-12-10). Öteki programda (UnixPadelST, MySQL) satışçı proformayı müşteriye
 * gönderir ve siparişi "Proforma gönderildi" olarak işaretler; müşteri onaylayınca sipariş muhasebeye geçer.
 * 2026-12-18'den beri proforma kayıttan hemen açıktır (Genel Müdür'ün Sipariş Kontrolü onayı beklenmez).
 * Lead "Sıcak lead"e taşınırken aynı işaret buradan da verilebilir:
 *
 *  - Lead'in ST müşterisi `st_customer_links` bağından, yoksa ST'den gelmiş lead'in kimliğinden
 *    (`mysql:musteri:<MusteriID>`) bulunur. Bağ yoksa soru sorulmaz (boş liste).
 *  - Yalnız lead'in sorumlusu ve yönetici görür ve işaretler; görüntüleyici hiçbirini. Satışçı yalnız ST'de kendi
 *    açtığı siparişi işaretler (ST'deki kural), yönetici müşterinin bütün bekleyen siparişlerini.
 *  - İşaret tek transaction'dır: koşullu UPDATE (`ProformaGonderim='Bekliyor'`, reddedilmemiş) ve `SiparisOlay`
 *    satırı (`Kaynak='SalesCRM'`). Bu arada ST'de işaretlenmiş, reddedilmiş ya da silinmiş sipariş değişmez.
 *  - Aşama değişikliği geri alınsa da ST'deki işaret kalır (ST'de muhasebe onayına kadar oradan geri alınır).
 *  - ST henüz bu sürüme geçmediyse (kolon yok) liste boş döner; pencere eskisi gibi açılır.
 * Kişisel veri ve tutar dönmez, loglanmaz: yalnız lead kimliği, sipariş no ve sayılar.
 */
import { Router, type Request, type Response } from "express";
import type { Db } from "../modules/shared/db";
import { readSecret, type Logger } from "../modules/shared/kernel";
import type {
  StProformaOrderDto,
  StProformaOrdersDto,
  StProformaSentBody,
  StProformaSentDto,
} from "../modules/sales-pipeline/api/dto.stProforma";
import { actorFromSession, type SessionLike } from "./salesPipeline";

const IMPORTED_PREFIX = "mysql:musteri:";
/** Tek istekte işaretlenebilecek en çok sipariş. */
export const ST_PROFORMA_MAX = 20;

export interface StProformaMark {
  orderId: number;
  musteriId: number;
  /** Satışçı: yalnız kendi siparişi. Yönetici: null (müşterinin bütün siparişleri). */
  ownerUserId: number | null;
  /** İşareti koyan ST kullanıcısı; ST'de karşılığı yoksa null. */
  userId: number | null;
  at: Date;
}

/** Öteki programın sipariş tablosu. Gerçeği MySQL (`createMysqlStOrderStore`), testlerde bellek. */
export interface StOrderStore {
  listWaitingProforma(musteriId: number, ownerUserId: number | null): Promise<StProformaOrderDto[]>;
  /** Koşul tutuyorsa işaretler ve olayı yazar; tutmuyorsa hiçbir şey yazmaz ve false döner. */
  markProformaSent(mark: StProformaMark): Promise<boolean>;
  close?(): Promise<void>;
}

export interface StLeadLink {
  musteriId: number | null;
  assignedUserId: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lead'in ST müşterisi ve sorumlusu; lead yoksa (ya da silinmişse) null. */
export async function stLinkOfLead(db: Db, leadId: string): Promise<StLeadLink | null> {
  if (!UUID.test(leadId)) return null;
  const rows = await db.query(
    `SELECT l.platform_lead_id, l.assigned_user_id, s.musteri_id
       FROM leads l
       LEFT JOIN st_customer_links s ON s.lead_id = l.id
      WHERE l.id = $1 AND l.deleted_at IS NULL`,
    [leadId],
  );
  const r = rows[0];
  if (!r) return null;
  let musteriId = r["musteri_id"] == null ? null : Number(r["musteri_id"]);
  const platformId = (r["platform_lead_id"] as string | null) ?? "";
  if (musteriId === null && platformId.startsWith(IMPORTED_PREFIX)) {
    musteriId = Number(platformId.slice(IMPORTED_PREFIX.length));
  }
  return {
    musteriId: musteriId !== null && Number.isInteger(musteriId) && musteriId > 0 ? musteriId : null,
    assignedUserId: (r["assigned_user_id"] as string | null) ?? null,
  };
}

/** ST saatleri saat dilimsiz `DATETIME` (sunucu saati, UTC): "YYYY-MM-DD HH:MM:SS". */
export const stDateTime = (d: Date): string => d.toISOString().slice(0, 19).replace("T", " ");

/** ST `DATETIME` metni ("YYYY-MM-DD HH:MM:SS", UTC) → ISO 8601; boş ya da bozuksa null. */
export const stIso = (v: unknown): string | null => {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(typeof v === "string" ? v : "");
  return m ? `${m[1]}T${m[2]}Z` : null;
};

/** ST OrderWorkflow.ProformaGonderimi ile aynı: reddedilen (eski akış) kayıt revize edilene kadar beklemez. */
const WAITING_WHERE = `Silindi = 0 AND Kontrol <> 'Reddet' AND ProformaGonderim = 'Bekliyor'
       AND SiparisMiTeklifMi IN ('Teklif', 'Siparis')`;

/**
 * Müşteri eşleşmesi (iki `?`: aynı MusteriID). UnixPadelST'nin web ekranı 2026-10'dan v1.3.0'a kadar siparişe
 * müşteri kimliğini yazmadı, yalnız adını yazdı. Kimliği boş siparişler müşteri kartındaki adla eşleşir.
 */
const CUSTOMER_MATCH = `(MusteriId = ? OR (MusteriId IS NULL
       AND TRIM(MusteriAd) = (SELECT TRIM(m.MusteriAd) FROM MusteriBilgileri m WHERE m.MusteriID = ?)))`;

/** MySQL (UnixPadelST). Bağlantı ilk kullanımda açılır; şifre ve sunucu adı loglanmaz. */
export function createMysqlStOrderStore(url: string): StOrderStore {
  type Pool = import("mysql2/promise").Pool;
  let pool: Pool | null = null;
  const conn = async (): Promise<Pool> => {
    if (pool) return pool;
    const mysql = await import("mysql2/promise");
    const u = new URL(url);
    pool = mysql.createPool({
      host: u.hostname,
      port: Number(u.port) || 3306,
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: u.pathname.replace(/^\//, ""),
      connectionLimit: 2,
      connectTimeout: 10000,
      dateStrings: true,
    });
    return pool;
  };
  return {
    listWaitingProforma: async (musteriId, ownerUserId) => {
      const [rows] = await (
        await conn()
      ).query(
        // Bekleme başlangıcı: kayıt / revize (ProformaBeklemeTarihi), eski akışta Genel Müdür onayı.
        `SELECT SiparisAlID, SiparisNo, TeklifNo, SiparisMiTeklifMi,
                COALESCE(ProformaBeklemeTarihi, KontrolOnayTarihi) AS BeklemeTarihi
           FROM SiparisAlTablo
          WHERE ${CUSTOMER_MATCH} AND ${WAITING_WHERE} AND (? IS NULL OR KullaniciID = ?)
          ORDER BY BeklemeTarihi, SiparisAlID
          LIMIT ${ST_PROFORMA_MAX}`,
        [musteriId, musteriId, ownerUserId, ownerUserId],
      );
      return (rows as Record<string, unknown>[]).map((r) => {
        const quote = r["SiparisMiTeklifMi"] === "Teklif";
        return {
          id: Number(r["SiparisAlID"]),
          no: String((quote ? r["TeklifNo"] : r["SiparisNo"]) || r["SiparisNo"] || r["TeklifNo"] || ""),
          kind: quote ? ("quote" as const) : ("order" as const),
          waitingSince: stIso(r["BeklemeTarihi"]),
        };
      });
    },
    markProformaSent: async (m) => {
      const c = await (await conn()).getConnection();
      try {
        await c.beginTransaction();
        const at = stDateTime(m.at);
        const [res] = await c.query(
          `UPDATE SiparisAlTablo
              SET ProformaGonderim = 'Gonderildi', ProformaGonderimTarihi = ?, ProformaGonderenKullaniciID = ?
            WHERE SiparisAlID = ? AND ${CUSTOMER_MATCH} AND ${WAITING_WHERE} AND (? IS NULL OR KullaniciID = ?)`,
          [at, m.userId, m.orderId, m.musteriId, m.musteriId, m.ownerUserId, m.ownerUserId],
        );
        if ((res as { affectedRows: number }).affectedRows !== 1) {
          await c.rollback();
          return false;
        }
        await c.query(
          `INSERT INTO SiparisOlay (SiparisAlID, Tur, Tarih, KullaniciID, Kaynak, Aciklama)
           VALUES (?, 'ProformaGonderildi', ?, ?, 'SalesCRM', NULL)`,
          [m.orderId, at, m.userId],
        );
        await c.commit();
        return true;
      } catch (e) {
        await c.rollback().catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    close: async () => {
      await pool?.end();
      pool = null;
    },
  };
}

export interface StProformaActor {
  userId: string;
  isAdmin: boolean;
  readOnly: boolean;
}

export interface StProformaRouterDeps {
  db: Db;
  store: StOrderStore;
  logger: Logger;
  actorOf(req: Request): StProformaActor | undefined;
  now?: () => Date;
}

const stUserId = (userId: string): number | null => (/^\d+$/.test(userId) ? Number(userId) : null);

/** `/api/pipeline` altına, modül router'ından önce bağlanır; eşleşmeyen yollar ona geçer. */
export function createStProformaRouter(deps: StProformaRouterDeps): Router {
  const r = Router();
  const now = deps.now ?? (() => new Date());

  /** Kişi bu lead için işaret verebilir mi; verebiliyorsa müşteri ve sahip süzgeci. */
  const scope = async (
    req: Request,
    res: Response,
  ): Promise<{ actor: StProformaActor; musteriId: number; ownerUserId: number | null } | "none" | undefined> => {
    const actor = deps.actorOf(req);
    if (!actor) {
      res.status(401).json({ error: "Oturum açılmamış.", code: "unauthorized" });
      return undefined;
    }
    const link = await stLinkOfLead(deps.db, String(req.params["id"]));
    if (!link) {
      res.status(404).json({ error: "Lead bulunamadı.", code: "lead.not_found" });
      return undefined;
    }
    if (actor.readOnly || link.musteriId === null) return "none";
    // Görüntüleyici `isAdmin` görünürlüğü taşır ama yukarıda elendi: buradaki isAdmin gerçek yöneticidir.
    if (actor.isAdmin) return { actor, musteriId: link.musteriId, ownerUserId: null };
    const own = stUserId(actor.userId);
    if (link.assignedUserId !== actor.userId || own === null) return "none";
    return { actor, musteriId: link.musteriId, ownerUserId: own };
  };

  r.get("/leads/:id/st-proforma-orders", async (req, res) => {
    const s = await scope(req, res);
    if (!s) return;
    const body: StProformaOrdersDto = { orders: [] };
    if (s !== "none") {
      try {
        body.orders = await deps.store.listWaitingProforma(s.musteriId, s.ownerUserId);
      } catch (e) {
        // ST erişilemiyor ya da henüz bu sürüme geçmedi: soru sorulmaz, aşama değişikliği engellenmez.
        deps.logger.warn("ST proforma bekleyenleri okunamadı", {
          leadId: String(req.params["id"]),
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    res.json(body);
  });

  r.post("/leads/:id/st-proforma-sent", async (req, res) => {
    const s = await scope(req, res);
    if (!s) return;
    if (s === "none") {
      return res.status(403).json({ error: "Bu lead için proforma işareti veremezsiniz.", code: "lead.forbidden" });
    }
    const raw = ((req.body ?? {}) as Partial<StProformaSentBody>).orderIds;
    const ids = Array.isArray(raw) ? [...new Set(raw.filter((n) => Number.isInteger(n) && n > 0))] : [];
    if (!ids.length || ids.length > ST_PROFORMA_MAX || ids.length !== (Array.isArray(raw) ? raw.length : 0)) {
      return res.status(422).json({ error: "Sipariş seçimi geçersiz.", code: "st_proforma.invalid" });
    }
    const out: StProformaSentDto = { marked: [], failed: [] };
    const at = now();
    for (const orderId of ids) {
      try {
        const ok = await deps.store.markProformaSent({
          orderId,
          musteriId: s.musteriId,
          ownerUserId: s.ownerUserId,
          userId: stUserId(s.actor.userId),
          at,
        });
        (ok ? out.marked : out.failed).push(orderId);
      } catch (e) {
        out.failed.push(orderId);
        deps.logger.warn("ST proforma işareti yazılamadı", {
          leadId: String(req.params["id"]),
          orderId,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    if (out.marked.length) {
      deps.logger.info("ST proforma işaretlendi", {
        leadId: String(req.params["id"]),
        marked: out.marked.length,
        failed: out.failed.length,
      });
    }
    res.json(out);
  });

  return r;
}

/** Sunucu bağlantısı: ST_PROFORMA=0 değilse ve ST_DB_URL ya da AUTH_DB_URL bir MySQL adresiyse açılır; yoksa null. */
export function bootStProforma(app: {
  db: Db;
  config: { stCustomerSync: { dbUrlSecretNames: readonly string[] } };
  logger: Logger;
}): { router: Router; store: StOrderStore } | null {
  if (readSecret("ST_PROFORMA").trim() === "0") return null;
  const url = app.config.stCustomerSync.dbUrlSecretNames.map((n) => readSecret(n).trim()).find(Boolean) ?? "";
  if (!/^mysql/.test(url)) return null;
  const store = createMysqlStOrderStore(url);
  return {
    store,
    router: createStProformaRouter({
      db: app.db,
      store,
      logger: app.logger.child({ module: "st-proforma" }),
      actorOf: (req) => actorFromSession((req as Request & { session?: SessionLike }).session),
    }),
  };
}
