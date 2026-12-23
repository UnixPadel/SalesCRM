import { describe, expect, it } from "vitest";
import { DAY_MONTH, DAY_MONTH_TIME, FULL_DATE, formatDate } from "../src/i18n/formatDate";
import { LANGS, localeOf } from "../src/i18n/lang";

const ISO = "2026-03-05T14:07:00.000Z";

describe("formatDate", () => {
  it.each(LANGS.map((l) => l.code))("%s: toLocaleString ile aynı metni verir", (lang) => {
    const d = new Date(ISO);
    const locale = localeOf(lang);
    expect(formatDate(ISO, lang, DAY_MONTH)).toBe(d.toLocaleDateString(locale, DAY_MONTH));
    expect(formatDate(ISO, lang, FULL_DATE)).toBe(d.toLocaleDateString(locale, FULL_DATE));
    expect(formatDate(ISO, lang, DAY_MONTH_TIME)).toBe(d.toLocaleString(locale, DAY_MONTH_TIME));
  });

  it("bozuk tarihte hata atmaz", () => {
    expect(formatDate("yok", "tr", DAY_MONTH)).toBe("Invalid Date");
  });
});
