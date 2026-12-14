import { describe, expect, it } from "vitest";
import type { LeadSourceDto } from "../modules/sales-pipeline/api/dto.codes";
import {
  EMPTY_FILTER,
  LIVE_SOURCES,
  OLD_FORM_SOURCE,
  SOURCES,
  filterCount,
  filterFromParams,
  filterToParams,
  hasFilterParams,
  isEmptyFilter,
} from "./boardFilter";

describe("boardFilter", () => {
  it("eski form düğmeleri: hariç listesi geri kalan bütün kaynaklardır; URL'de gidiş-dönüş, tek süzgeç sayılır", () => {
    // Yeni bir kaynak eklenip SOURCES'a yazılmazsa "hariç" düğmesi onu da gizlerdi; tip buraya eklemeyi zorlar.
    const every: Record<LeadSourceDto, true> = {
      meta_form: true,
      google_form: true,
      web_form: true,
      manual: true,
      import: true,
      campaign_sheet: true,
    };
    expect([...SOURCES].sort()).toEqual(Object.keys(every).sort());
    expect([...LIVE_SOURCES.split(","), OLD_FORM_SOURCE].sort()).toEqual([...SOURCES].sort());
    for (const source of [OLD_FORM_SOURCE, LIVE_SOURCES]) {
      const f = { ...EMPTY_FILTER, owner: "me", source };
      expect(filterFromParams(filterToParams(f))).toEqual(f);
      expect(filterCount(f)).toBe(2);
    }
  });
  it("kaynak parametresi: tanınmayan atılır, sıra sabitlenir", () => {
    const source = (v: string) => filterFromParams(new URLSearchParams({ source: v })).source;
    expect(source("import, meta_form,yok")).toBe("meta_form,import");
    expect(source("yok")).toBe("");
  });
  it("hızlı çipler URL'de: contact=never, hot=1, warning=1; gidiş-dönüş", () => {
    const f = { ...EMPTY_FILTER, owner: "me", rotting: true, never: true, hot: true, warning: true };
    const p = filterToParams(f);
    expect(p.toString()).toBe("owner=me&rotting=1&contact=never&hot=1&warning=1");
    expect(filterFromParams(p)).toEqual(f);
    expect(filterCount(f)).toBe(5);
  });
  it("görünüm anahtarları filtre sayılmaz; from varken hatırlanan uygulanmaz", () => {
    expect(hasFilterParams(new URLSearchParams("view=board&sort=x"))).toBe(false);
    expect(hasFilterParams(new URLSearchParams("from=report"))).toBe(true);
    expect(hasFilterParams(new URLSearchParams("hot=1"))).toBe(true);
  });
  it("Eskileri göster: URL'de old=1; süzgeç sayılmaz ama hatırlanır", () => {
    const f = { ...EMPTY_FILTER, old: true };
    expect(filterToParams(f).toString()).toBe("old=1");
    expect(filterFromParams(new URLSearchParams("old=1"))).toEqual(f);
    expect(filterCount(f)).toBe(0);
    expect(isEmptyFilter(f)).toBe(false);
    expect(hasFilterParams(new URLSearchParams("old=1"))).toBe(true);
  });
});
