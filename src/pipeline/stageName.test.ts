import { describe, expect, it } from "vitest";
import { splitStageName } from "./stageName";

describe("splitStageName", () => {
  it("parantez içi alt satır olur; parantezsiz ad aynen kalır", () => {
    expect(splitStageName("Sıcak lead (teklif gönderildi)")).toEqual({ main: "Sıcak lead", sub: "teklif gönderildi" });
    expect(splitStageName("Cold lead (contacted)")).toEqual({ main: "Cold lead", sub: "contacted" });
    expect(splitStageName("عميل محتمل ساخن (أُرسل عرض السعر)")).toEqual({
      main: "عميل محتمل ساخن",
      sub: "أُرسل عرض السعر",
    });
    expect(splitStageName("Potansiyel müşteri")).toEqual({ main: "Potansiyel müşteri", sub: null });
  });
});
