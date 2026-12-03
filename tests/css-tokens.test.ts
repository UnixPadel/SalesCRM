// Tanımsız CSS değişkeni sessizce yok sayılır (2026-12-03 denetimi: okunmamış bildirimin noktası görünmüyordu).
// Her `var(--ad)` bir CSS dosyasında ya da bileşenin `style`'ında tanımlı olmalı.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

const files = (ext: RegExp): string[] =>
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((f) => ext.test(f))
    .map((f) => readFileSync(join(SRC, f), "utf8"));

const all = (texts: string[], re: RegExp): Set<string> =>
  new Set(texts.flatMap((s) => [...s.matchAll(re)].map((m) => m[1]!)));

describe("CSS değişkenleri", () => {
  it("kullanılan her değişken tanımlı", () => {
    const css = files(/\.css$/);
    expect(css.length).toBeGreaterThan(3);
    const defined = all(css, /(--[a-z0-9-]+)\s*:/g);
    for (const name of all(files(/\.tsx$/), /"(--[a-z0-9-]+)"/g)) defined.add(name);
    const missing = [...all(css, /var\((--[a-z0-9-]+)/g)].filter((n) => !defined.has(n));
    expect(missing).toEqual([]);
  });
});
