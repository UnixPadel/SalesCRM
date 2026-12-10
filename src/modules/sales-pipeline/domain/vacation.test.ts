/** Satışçı tatili (2026-12-10): süre, bitiş günü kuralları ve tatildeki sahibin lead'inin havuza düşmesi. */
import { describe, expect, it } from "vitest";
import { chooseAssignee, resolveAssignee } from "./assignment";
import { VACATION_MAX_DAYS, isVacationActive, parseVacationEnd, shiftDay } from "./vacation";

const TODAY = "2026-12-10";

describe("tatil süresi", () => {
  it("bitiş günü dahil sürer; kapatana kadar olan hep sürer", () => {
    expect(isVacationActive({ endsOn: null }, TODAY)).toBe(true);
    expect(isVacationActive({ endsOn: TODAY }, TODAY)).toBe(true);
    expect(isVacationActive({ endsOn: "2026-12-11" }, TODAY)).toBe(true);
    expect(isVacationActive({ endsOn: "2026-12-09" }, TODAY)).toBe(false);
  });

  it("shiftDay ay ve yıl sınırını geçer", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay(TODAY, 0)).toBe(TODAY);
  });
});

describe("parseVacationEnd", () => {
  const code = (raw: unknown) => {
    const r = parseVacationEnd(raw, TODAY);
    return r.ok ? r.value : r.error.code;
  };

  it("boş ya da null = kapatana kadar", () => {
    expect(code(null)).toBeNull();
    expect(code(undefined)).toBeNull();
    expect(code("")).toBeNull();
  });

  it("bugün ile bugün + 365 arası geçerli", () => {
    expect(code(TODAY)).toBe(TODAY);
    expect(code(" 2026-12-17 ")).toBe("2026-12-17");
    expect(code(shiftDay(TODAY, VACATION_MAX_DAYS))).toBe("2027-12-10");
  });

  it("geçmiş gün, çok uzak gün ve bozuk tarih reddedilir", () => {
    expect(code("2026-12-09")).toBe("vacation.date_past");
    expect(code(shiftDay(TODAY, VACATION_MAX_DAYS + 1))).toBe("vacation.date_too_far");
    expect(code("2026-02-30")).toBe("vacation.invalid_date");
    expect(code("10.12.2026")).toBe("vacation.invalid_date");
    expect(code(20261210)).toBe("vacation.invalid_date");
  });
});

describe("chooseAssignee: tatildeki sahip", () => {
  const rules = [
    { countryCode: "TR", assignedUserId: "u-tr", fallbackUserId: "u-tr2" },
    { countryCode: "GB", assignedUserId: "u-gb", fallbackUserId: null },
  ];
  const none = new Set<string>();

  it("sahip tatildeyse lead yedeğe değil havuza düşer ve kimin yerine düştüğü bilinir", () => {
    expect(chooseAssignee("TR", rules, none, new Set(["u-tr"]))).toEqual({ userId: null, pooledForUserId: "u-tr" });
    expect(resolveAssignee("TR", rules, none, new Set(["u-tr"]))).toBeNull();
  });

  it("sahip pasif, yedek tatildeyse havuz (yedeğin yerine)", () => {
    expect(chooseAssignee("TR", rules, new Set(["u-tr"]), new Set(["u-tr2"]))).toEqual({
      userId: null,
      pooledForUserId: "u-tr2",
    });
  });

  it("pasif sahipte eski kural aynen: yedek, o da yoksa havuz (ekip uyarısı yok)", () => {
    expect(chooseAssignee("TR", rules, new Set(["u-tr"]))).toEqual({ userId: "u-tr2", pooledForUserId: null });
    expect(chooseAssignee("GB", rules, new Set(["u-gb"]))).toEqual({ userId: null, pooledForUserId: null });
    expect(chooseAssignee("DE", rules, none, new Set(["u-tr"]))).toEqual({ userId: null, pooledForUserId: null });
  });

  it("başka birinin tatili atamayı etkilemez", () => {
    expect(chooseAssignee("TR", rules, none, new Set(["u-gb"]))).toEqual({ userId: "u-tr", pooledForUserId: null });
  });
});
