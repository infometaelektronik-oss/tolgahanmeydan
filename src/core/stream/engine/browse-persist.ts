import crypto from "node:crypto";
import { getRawDb, listStreamsFiltered } from "./db.ts";

export type BrowseTargetType = "auto" | "live_tv" | "movie" | "series" | "news" | "program";

const TRAP_PATTERNS = [
  /doubleclick\.net/i,
  /googlesyndication\.com/i,
  /google-analytics\.com/i,
  /googletagmanager\.com/i,
  /facebook\.com\/tr/i,
  /\.woff2?(\?|$)/i,
  /\.(css|js|svg|ico|png|jpg|jpeg|webp|gif)(\?|$)/i,
  /favicon/i,
  /recaptcha/i,
  /cloudflareinsights/i,
];

export function isNonMediaTrapUrl(url: string): boolean {
  if (!url || typeof url !== "string") return true;
  if (!/^https?:\/\//i.test(url)) return true;
  return TRAP_PATTERNS.some((re) => re.test(url));
}

export interface PersistCapturedInput {
  url: string;
  title: string;
  referer?: string;
  cookies?: string;
  userAgent?: string;
  mimeType?: string;
  type?: string;
  targetType?: BrowseTargetType;
  quality?: string;
  resolution?: string;
  bitrateKbps?: number | null;
  variants?: unknown[];
  responseMs?: number;
  source?: string;
}

export function persistCapturedStreamToDb(
  input: PersistCapturedInput,
): { id: string; persistedTitle: string; persistedCategory: string; persistedType: string } | null {
  try {
    if (!input?.url || isNonMediaTrapUrl(input.url)) return null;
    const db = getRawDb();
    const id = `tvbro-${crypto.createHash("sha256").update(input.url).digest("hex").slice(0, 16)}`;
    const now = new Date().toISOString();
    const mappedType = input.targetType === "auto" || !input.targetType ? "live_tv" : input.targetType;
    const title = input.title || "Untitled";
    db.prepare(
      `INSERT INTO streams (id, title, stream_url, type, status, source_label, updated_at, created_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, title = excluded.title`,
    ).run(id, title, input.url, mappedType, input.source || "tvbro-agent", now, now);
    return {
      id,
      persistedTitle: title,
      persistedCategory: mappedType === "movie" ? "Movies" : mappedType === "series" ? "Series" : "Live TV",
      persistedType: mappedType,
    };
  } catch {
    return null;
  }
}

export function listTvBroDbStreams(limit = 40): Array<Record<string, unknown>> {
  try {
    const res = listStreamsFiltered({ limit });
    return Array.isArray((res as unknown as { items?: unknown[] })?.items)
      ? ((res as unknown as { items: Array<Record<string, unknown>> }).items)
      : [];
  } catch {
    return [];
  }
}
