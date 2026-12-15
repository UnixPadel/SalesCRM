import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../../shared/db";
import { createNtfyTransport, cryptoTopicGenerator, pgNtfyChannelStore } from "./ntfy";

/** Migration 0029 (PGlite) ve ntfy HTTP göndericisi (2026-12-01). */
let db: Db;
const T = new Date("2026-12-01T09:00:00Z");

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db, readMigrations(MIGRATIONS_DIR));
});
afterAll(() => db.close());

describe("ntfy kanal deposu", () => {
  it("yazar, kişi başına tek satır tutar (ad ve dil değişir, açılış tarihi kalır), siler", async () => {
    const store = pgNtfyChannelStore(db);
    expect(await store.get("12")).toBeUndefined();
    await store.upsert({ userId: "12", topic: "unx-aaaaaaaaaaaaaaaaaaaa", lang: "tr", createdAt: T, updatedAt: T });
    const later = new Date(T.getTime() + 60_000);
    await store.upsert({
      userId: "12",
      topic: "unx-bbbbbbbbbbbbbbbbbbbb",
      lang: "ar",
      createdAt: later,
      updatedAt: later,
    });
    expect(await store.get("12")).toEqual({
      userId: "12",
      topic: "unx-bbbbbbbbbbbbbbbbbbbb",
      lang: "ar",
      createdAt: T,
      updatedAt: later,
    });
    // Rusça saklanır ve geri okunur (Türkçeye düşmez).
    await store.upsert({ userId: "14", topic: "unx-cccccccccccccccccccc", lang: "ru", createdAt: T, updatedAt: T });
    expect((await store.get("14"))?.lang).toBe("ru");
    await store.remove("14");
    // Aynı kanal adı iki kişiye verilemez.
    await expect(
      store.upsert({ userId: "13", topic: "unx-bbbbbbbbbbbbbbbbbbbb", lang: "tr", createdAt: T, updatedAt: T }),
    ).rejects.toThrow();
    await store.remove("12");
    expect(await store.get("12")).toBeUndefined();
  });

  it("rastgele kanal adı biçimi ve tekilliği", () => {
    const gen = cryptoTopicGenerator();
    const names = Array.from({ length: 50 }, () => gen.next());
    expect(names.every((n) => /^unx-[a-z0-9]{20}$/.test(n))).toBe(true);
    expect(new Set(names).size).toBe(50);
  });
});

describe("ntfy HTTP göndericisi", () => {
  const capture = () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let status = 200;
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response("{}", { status });
    }) as typeof fetch;
    return { calls, fake, fail: (s: number) => (status = s) };
  };

  it("kök adrese JSON gönderir (UTF-8 başlık sorunu olmasın); belirteç varsa yetki başlığı ekler", async () => {
    const c = capture();
    const t = createNtfyTransport({ baseUrl: "https://ntfy.sh/", token: "tk_test", fetch: c.fake });
    await t.publish({
      topic: "unx-aaaaaaaaaaaaaaaaaaaa",
      title: "Unixpadel CRM · Acil",
      message: "Bir lead 2 saattir dönüşünüzü bekliyor.",
      priority: 5,
      click: "https://crm.example.com/#/lead/1",
      tags: ["rotating_light"],
    });
    expect(c.calls[0]!.url).toBe("https://ntfy.sh/");
    expect(c.calls[0]!.init.method).toBe("POST");
    expect((c.calls[0]!.init.headers as Record<string, string>)["Authorization"]).toBe("Bearer tk_test");
    expect(JSON.parse(String(c.calls[0]!.init.body))).toEqual({
      topic: "unx-aaaaaaaaaaaaaaaaaaaa",
      title: "Unixpadel CRM · Acil",
      message: "Bir lead 2 saattir dönüşünüzü bekliyor.",
      priority: 5,
      click: "https://crm.example.com/#/lead/1",
      tags: ["rotating_light"],
    });
  });

  it("bağlantısız mesajda click yok; hata durum koduyla fırlar, kanal adı iletiye girmez", async () => {
    const c = capture();
    const t = createNtfyTransport({ baseUrl: "https://ntfy.sh", fetch: c.fake });
    const m = { topic: "unx-aaaaaaaaaaaaaaaaaaaa", title: "x", message: "y", priority: 5, tags: [] };
    await t.publish(m);
    expect(JSON.parse(String(c.calls[0]!.init.body))).not.toHaveProperty("click");
    expect((c.calls[0]!.init.headers as Record<string, string>)["Authorization"]).toBeUndefined();
    c.fail(429);
    const e = await t.publish(m).then(
      () => null,
      (x: unknown) => x as Error,
    );
    expect(e?.message).toBe("ntfy 429");
    expect(e?.message).not.toContain("unx-");
  });
});
