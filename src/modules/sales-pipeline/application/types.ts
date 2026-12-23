import type { Clock, IdGenerator, Logger } from "../../shared/kernel";
import type { ActionRecorder } from "./actionLog";
import type { DomainEventPublisher, EurRates, FollowUpChains, PlatformRegistry, UnitOfWork } from "../domain";

/** İsteği yapan kişi; oturumdan gelir (api katmanı çevirir). */
export interface Actor {
  userId: string;
  isAdmin: boolean;
}

export interface UseCaseDeps {
  uow: UnitOfWork;
  clock: Clock;
  ids: IdGenerator;
  platforms: PlatformRegistry;
  events: DomainEventPublisher;
  logger: Logger;
  /** Dağıtıcı bekleme süresi = geri al penceresi (Genel plan). */
  undoWindowMs: number;
  /** Satış ekibinin takvimi ("bugün", otomatik takip saati); verilmezse Europe/Istanbul. */
  timeZone?: string | undefined;
  /** Pano toplamları için para birimi → EUR çarpanları; verilmezse DEFAULT_EUR_RATES. */
  eurRates?: EurRates | undefined;
  /**
   * Faz 7b: kurların güncel kaynağı (yönetim ekranındaki ayar → ortam değişkeni → varsayılan). Verilirse `eurRates`
   * yerine her sorguda bu okunur; önbellek kaynağın işidir.
   */
  eurRatesSource?: (() => Promise<EurRates>) | undefined;
  /** Ekip dizini (Faz 7g): rapor satırları ve bölge atamasında pasif kullanıcı. Yoksa ya da null dönerse süzme yok. */
  team?: TeamDirectory | undefined;
  /** İşlem günlüğü (yönetimdeki "Loglar" sekmesi); verilmezse kayıt tutulmaz. */
  actions?: ActionRecorder | undefined;
  /** Yetki ve kural anahtarları (Faz 7g, D4; lead temizliği); verilmezse hepsi kapalı. */
  policy?: { repsEditProducts: boolean; requireNextStep?: boolean | undefined } | undefined;
  /**
   * Hatırlatma zincirleri (bildirim ayarıyla aynı eşikler): listede ve detayda "Sonraki adım" zincir tarihini
   * gösterir. Verilmezse zincir gösterilmez.
   */
  followUpChains?: FollowUpChains | undefined;
  /** Tatil yüzünden havuza düşen lead'ler için ekip uyarısı (2026-12-10); verilmezse uyarı gitmez. */
  poolAlerts?: PoolAlerts | undefined;
  /** [0, 1) rastgele sayı (havuzu dağıtma); verilmezse Math.random. Testler sabit dizi verir. */
  random?: (() => number) | undefined;
}

/** Kişi başına tek özet giden uyarılar: tatil, havuz dağıtımı, toplu atama (LeadNotifier uygular). */
export interface PoolAlerts {
  /** Tatile çıkan kişinin açık lead'leri havuza bırakıldı: ekibe tek özet. */
  leadsReleased(input: { forUserId: string; leadIds: readonly string[]; actorUserId: string }): Promise<void>;
  /** Tatilin süresi doldu: kişiye "yeni lead'ler yine sana geliyor". */
  vacationEnded(userId: string): Promise<void>;
  /** Yönetici havuzu dağıttı: her kişiye aldığı lead sayısıyla tek özet. */
  poolDistributed(input: { byUser: readonly { userId: string; count: number }[]; actorUserId: string }): Promise<void>;
  /** Yönetici seçtiği lead'leri toplu olarak bir kişiye verdi: o kişiye tek özet. */
  leadsAssigned(input: { userId: string; count: number; actorUserId: string }): Promise<void>;
  /** Kaybedildi'den bir yıl sonra Yeni lead'e dönenler: her sorumluya kendi lead sayısıyla tek özet. */
  leadsReturned(input: { byUser: readonly { userId: string; count: number }[] }): Promise<void>;
}

/** Sorgu anındaki kurlar: kaynak varsa ondan, yoksa sabit değer (o da yoksa çağıran varsayılanı kullanır). */
export const currentEurRates = (
  deps: Pick<UseCaseDeps, "eurRates" | "eurRatesSource">,
): Promise<EurRates | undefined> => (deps.eurRatesSource ? deps.eurRatesSource() : Promise.resolve(deps.eurRates));

/** Kullanıcı tablosundan okunan ekip bilgisi; hata ya da kapalı DB'de null (fail-open). */
export interface TeamDirectory {
  /** Aktif satış kullanıcıları (yönetici + temsilci). */
  activeSalesUserIds(): Promise<string[] | null>;
  /**
   * Aktif satış temsilcileri, yöneticiler hariç (2026-12-17): "Havuzu dağıt" yalnız bunlara dağıtır. Verilmezse
   * yönetici ayrımı yapılmaz.
   */
  activeRepUserIds?(): Promise<string[] | null>;
  /** Pasif kullanıcılar (bölge kuralında atlanır). */
  inactiveUserIds?(): Promise<ReadonlySet<string> | null>;
}
