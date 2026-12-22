/**
 * Rusça sözlük: `../dict.ts` içindeki bütün anahtarlar. Eksik anahtarı `../dict.ts` içindeki tip denetimi derlemede
 * yakalar; fazla anahtarı ve yer tutucu uyumunu `tests/i18n-parity.test.ts` denetler.
 */
import { RU_ADMIN } from "./admin";
import { RU_BULK } from "./bulk";
import { RU_CLEANUP } from "./cleanup";
import { RU_CONTACT } from "./contact";
import { RU_CORE } from "./core";
import { RU_LIST } from "./list";
import { RU_REPORT } from "./report";

export const RU = { ...RU_CORE, ...RU_CONTACT, ...RU_LIST, ...RU_REPORT, ...RU_ADMIN, ...RU_CLEANUP, ...RU_BULK };

/** Aşama ve kayıp nedeni adları (API yalnız Türkçe ve İngilizce verir); anahtar `stage.<kod>` / `reason.<kod>`. */
export const RU_REF: Readonly<Record<string, string>> = {
  "stage.NEW": "Новый лид",
  "stage.CONTACTED": "Контакт установлен",
  "stage.QUALIFIED": "В работе",
  "stage.PROPOSAL": "Горячий лид",
  "stage.WON": "Выиграно",
  "stage.LOST": "Проиграно",
  "reason.price_too_high": "Высокая цена",
  "reason.competitor": "Выбрал конкурента",
  "reason.postponed": "Проект отложен / отменён",
  "reason.no_budget": "Нет бюджета / финансирования",
  "reason.no_response": "Не отвечает",
  "reason.site_permit": "Проблема с участком / разрешением",
  "reason.unqualified": "Нецелевой (вне целевой аудитории)",
  "reason.not_interested": "Не заинтересован",
};
