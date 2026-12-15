/**
 * ntfy altyapısı (2026-12-01): kanal deposu (migration 0029 `ntfy_channels`), HTTP göndericisi ve güvenli rastgele
 * kanal adı. Kanal adı gizlidir (bilen dinleyebilir): loglara ve hata iletilerine yazılmaz.
 */
import { randomInt } from "node:crypto";
import type { Queryable } from "../../shared/db";
import {
  pushLangOf,
  type NtfyChannel,
  type NtfyChannelStore,
  type NtfyTransport,
  type PushLang,
  type TopicGenerator,
} from "../application";

interface Row extends Record<string, unknown> {
  user_id: string;
  topic: string;
  lang: string;
  created_at: Date | string;
  updated_at: Date | string;
}

const date = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));
const lang = (v: string): PushLang => pushLangOf(v);

const fromRow = (r: Row): NtfyChannel => ({
  userId: r.user_id,
  topic: r.topic,
  lang: lang(r.lang),
  createdAt: date(r.created_at),
  updatedAt: date(r.updated_at),
});

export function pgNtfyChannelStore(q: Queryable): NtfyChannelStore {
  return {
    async get(userId) {
      const rows = await q.query<Row>(
        "SELECT user_id, topic, lang, created_at, updated_at FROM ntfy_channels WHERE user_id = $1",
        [userId],
      );
      return rows[0] ? fromRow(rows[0]) : undefined;
    },
    async upsert(c) {
      await q.query(
        `INSERT INTO ntfy_channels (user_id, topic, lang, created_at, updated_at) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (user_id) DO UPDATE
           SET topic = EXCLUDED.topic, lang = EXCLUDED.lang, updated_at = EXCLUDED.updated_at`,
        [c.userId, c.topic, c.lang, c.createdAt, c.updatedAt],
      );
    },
    async remove(userId) {
      await q.query("DELETE FROM ntfy_channels WHERE user_id = $1", [userId]);
    },
  };
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** `unx-` + 20 karakter (~103 bit): tahmin edilemez kanal adı. */
export function cryptoTopicGenerator(): TopicGenerator {
  return {
    next() {
      let s = "unx-";
      for (let i = 0; i < 20; i++) s += ALPHABET[randomInt(ALPHABET.length)];
      return s;
    },
  };
}

export interface NtfyTransportOptions {
  /** ntfy sunucusu kökü, ör. https://ntfy.sh */
  baseUrl: string;
  /** Kendi ntfy sunucusunda erişim belirteci; ntfy.sh ücretsiz kullanımda boş. */
  token?: string | undefined;
  timeoutMs?: number | undefined;
  /** Testler. */
  fetch?: typeof fetch | undefined;
}

/**
 * JSON ile yayın: kök adrese POST (başlıklarda Türkçe / Arapça karakter sorunu olmaz). Önbellek kapalı (`cache:no`
 * başlığı) değil: telefon kısa süre çevrimdışıysa mesaj ntfy'da bekleyip sonra gelsin.
 */
export function createNtfyTransport(opts: NtfyTransportOptions): NtfyTransport {
  const doFetch = opts.fetch ?? fetch;
  const url = `${opts.baseUrl.replace(/\/+$/, "")}/`;
  return {
    async publish(m) {
      const body: Record<string, unknown> = {
        topic: m.topic,
        title: m.title,
        message: m.message,
        priority: m.priority,
        tags: m.tags,
      };
      if (m.click) body["click"] = m.click;
      const headers: Record<string, string> = { "Content-Type": "application/json; charset=utf-8" };
      if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
      const res = await doFetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
      // Kanal adı iletiye girmez (gizli).
      if (!res.ok) throw new Error(`ntfy ${res.status}`);
    },
  };
}
