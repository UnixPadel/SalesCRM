import { describe, expect, it } from "vitest";
import { capitalI } from "../src/i18n/capitalI";

describe("capitalI", () => {
  it("kelime başındaki i harfini noktalı İ yapar", () => {
    expect(capitalI("Kazanıldı olarak işaretle", "tr")).toBe("Kazanıldı olarak İşaretle");
    expect(capitalI("ilk eşitleme", "tr")).toBe("İlk eşitleme");
    expect(capitalI("Teklif tutarı (isteğe bağlı)", "tr")).toBe("Teklif tutarı (İsteğe bağlı)");
    expect(capitalI("Lead/iletişim", "tr")).toBe("Lead/İletişim");
  });

  it("kelime içindeki i harflerine dokunmaz", () => {
    expect(capitalI("Bilgiler", "tr")).toBe("Bilgiler");
    expect(capitalI("Excel'den içe aktar", "tr")).toBe("Excel'den İçe aktar");
    expect(capitalI("x'ig 3ih x_ik", "tr")).toBe("x'ig 3ih x_ik");
  });

  it("önceki karakter harfse metnin ilk i harfini kelime içi sayar", () => {
    expect(capitalI("içe", "tr", "n")).toBe("içe");
    expect(capitalI("içe", "tr", " ")).toBe("İçe");
  });

  it('öteki dillerde noktasız I yapar: İngilizcede "Sign İn" çıkmasın', () => {
    expect(capitalI("Sign in", "en")).toBe("Sign In");
    expect(capitalI("Working on it", "en")).toBe("Working on It");
    expect(capitalI("Filter items (in list)", "en")).toBe("Filter Items (In list)");
    expect(capitalI("import من Excel", "ar")).toBe("Import من Excel");
  });
});
