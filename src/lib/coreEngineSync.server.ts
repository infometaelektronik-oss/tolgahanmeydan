/**
 * Core Stream Engine -> TG NexoRA TV Sunucu Tarafı Sync İstemcisi
 *
 * Firebase/Google yönetici girişine dokunmadan sunucudan sunucuya
 * X-API-Key (process.env.CORE_ENGINE_API_KEY) ile manifest, full sync,
 * delta sync (updated_after), EPG ve M3U uçlarına bağlanır.
 */
import { loadStore, saveStore } from "../db/native-db.ts";
import { resolvePlayableUrl } from "./coreEnginePlayer.ts";

export interface CoreEngineStream {
  id: string;
  title: string;
  normalized_title: string;
  type: "live_tv" | "movie" | "series" | "news" | "program" | "radio" | string;
  category: string | null;
  iptv_group: string | null;
  genres: string[];
  stream_url: string;      // Ham CDN URL (tarayıcıda CORS/403/404 verebilir)
  playback_url: string;    // Proxy'li oynatılabilir URL (/api/public/v1/stream/:id)
  poster_image_url: string | null;
  resolution: string | null;
  quality_tier: string | null;
  bitrate_kbps: number | null;
  release_year: number | null;
  broadcaster: string | null;
  season_number: number | null;
  episode_number: number | null;
  audio_lang: string | null;
  platform_brand: string | null;
  origin_scope: string | null;
  media_kind: string | null;
  geo_country: string | null;
  source: string | null;
  source_website: string | null;
  failover_group: string | null;
  custom_headers: Record<string, string>;
  status: "active" | "quarantined" | "inactive" | string;
  is_active: boolean;
  failure_count: number;
  quarantine_reason: string | null;
  last_checked_at: string | null;
  updated_at: string | null;
}

export interface CoreEngineSyncResponse {
  ok: boolean;
  schemaVersion: number;
  serverTime: string;
  mode: "full" | "delta";
  total: number;
  limit: number;
  offset: number;
  returned: number;
  hasMore: boolean;
  nextOffset: number | null;
  nextUrl: string | null;
  items: CoreEngineStream[];
}

export const CORE_ENGINE_LAST_SERVER_TIME_KEY = "core_engine_last_server_time";

export function normalizeCoreEngineBaseUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    return parsed.origin;
  } catch {
    return trimmed.replace(/\/console(?:\/.*)?$/i, "").replace(/\/+$/, "");
  }
}

export function getCoreEngineRemoteConfig() {
  const baseUrl = normalizeCoreEngineBaseUrl(
    process.env.CORE_STREAM_BASE_URL || process.env.CORE_ENGINE_BASE_URL
  );
  const apiKey = (
    process.env.CORE_STREAM_API_KEY ||
    process.env.CORE_ENGINE_API_KEY ||
    ""
  ).trim();
  return { baseUrl, apiKey, configured: Boolean(baseUrl) };
}

function getRequiredConfig() {
  const { baseUrl, apiKey } = getCoreEngineRemoteConfig();
  if (!baseUrl) {
    throw new Error("CORE_STREAM_BASE_URL / CORE_ENGINE_BASE_URL ortam değişkeni ayarlı değil.");
  }
  return { baseUrl, apiKey };
}

export function buildCoreEngineHeaders(apiKey: string): Record<string, string> {
  const h: Record<string, string> = { Accept: "application/json" };
  if (apiKey) h["X-API-Key"] = apiKey;
  return h;
}

export async function fetchCoreEngineManifest() {
  const { baseUrl, apiKey } = getRequiredConfig();
  const res = await fetch(`${baseUrl}/api/public/v1/sync/manifest`, {
    headers: buildCoreEngineHeaders(apiKey),
  });
  if (!res.ok) throw new Error(`Manifest hatası: HTTP ${res.status}`);
  return res.json();
}

export async function fetchAllCoreEngineStreams(opts?: {
  updatedAfter?: string | null;
  type?: string;
  status?: "active" | "all";
  limit?: number;
  onPage?: (page: CoreEngineStream[], meta: { offset: number; total: number }) => Promise<void> | void;
}): Promise<{ serverTime: string; totalSynced: number }> {
  const { baseUrl, apiKey } = getRequiredConfig();
  const limit = Math.min(500, Math.max(1, opts?.limit || 250));
  const status = opts?.status || (opts?.updatedAfter ? "all" : "active");
  let offset = 0;
  let totalSynced = 0;
  let serverTime = new Date().toISOString();

  while (true) {
    const sp = new URLSearchParams({
      status,
      limit: String(limit),
      offset: String(offset),
      proxied: "1",
    });
    if (opts?.type && opts.type !== "all") sp.set("type", opts.type);
    if (opts?.updatedAfter) sp.set("updated_after", opts.updatedAfter);

    const res = await fetch(`${baseUrl}/api/public/v1/sync?${sp.toString()}`, {
      headers: buildCoreEngineHeaders(apiKey),
    });
    if (!res.ok) throw new Error(`Sync hatası: HTTP ${res.status}`);
    const data = (await res.json()) as CoreEngineSyncResponse;
    if (offset === 0 && data.serverTime) serverTime = data.serverTime;

    const items = Array.isArray(data.items) ? data.items : [];
    if (opts?.onPage && items.length > 0) {
      await opts.onPage(items, { offset, total: data.total });
    }
    totalSynced += items.length;

    if (!data.hasMore || data.nextOffset === null || items.length === 0) break;
    offset = data.nextOffset;
  }

  return { serverTime, totalSynced };
}

// Kategoriye göre TG NEXORA TV yerleşim eşlemesi
export function mapCoreEngineSection(
  item: CoreEngineStream
): "live" | "movies" | "series" | "news" | "programs" | "radio" {
  switch (item.type) {
    case "movie":
      return "movies";
    case "series":
      return "series";
    case "news":
      return "news";
    case "program":
      return "programs";
    case "radio":
      return "radio";
    default:
      return "live";
  }
}

function sectionToNexoraCategory(section: ReturnType<typeof mapCoreEngineSection>): {
  category: string;
  streamType: string;
} {
  switch (section) {
    case "movies":
      return { category: "Movies", streamType: "vod" };
    case "series":
      return { category: "Series", streamType: "series" };
    case "programs":
      return { category: "TV Programs", streamType: "vod" };
    case "radio":
      return { category: "Radio", streamType: "radio" };
    case "news":
      return { category: "Live TV", streamType: "live" };
    default:
      return { category: "Live TV", streamType: "live" };
  }
}

function normalizeSeriesKey(item: CoreEngineStream): string {
  const base = String(item.normalized_title || item.title || "")
    .toLowerCase()
    .replace(/\b\d{1,2}\.?\s*sezon\b.*$/i, "")
    .replace(/\b\d{1,3}\.?\s*b[oö]l[uü]m\b.*$/i, "")
    .replace(/\bs\d{1,2}e\d{1,3}\b.*$/i, "")
    .replace(/[^a-z0-9ğüşıöç]+/gi, "-")
    .replace(/^-+|-+$/g, "");
  return base || item.id;
}

export function getLastCoreEngineServerTime(): string | null {
  const store = loadStore();
  const row = (store.app_settings || []).find(
    (s: any) => s.key === CORE_ENGINE_LAST_SERVER_TIME_KEY
  );
  const val = row?.value;
  return typeof val === "string" && val.trim() ? val.trim() : null;
}

export function setLastCoreEngineServerTime(serverTime: string): void {
  const store = loadStore(true);
  if (!Array.isArray(store.app_settings)) store.app_settings = [];
  const nowIso = new Date().toISOString();
  const existing = store.app_settings.find(
    (s: any) => s.key === CORE_ENGINE_LAST_SERVER_TIME_KEY
  );
  if (existing) {
    existing.value = serverTime;
    existing.updated_at = nowIso;
  } else {
    store.app_settings.push({
      key: CORE_ENGINE_LAST_SERVER_TIME_KEY,
      value: serverTime,
      updated_at: nowIso,
    });
  }
  saveStore(store);
}

export interface UpsertCoreEngineStats {
  inserted: number;
  updated: number;
  deactivated: number;
  bySection: Record<string, number>;
}

/**
 * Core Stream Engine kayıtlarını `id` üzerinden kalıcı store'a upsert eder.
 * Kayıtları asla silmez; `is_active === false` veya `status !== "active"` olanları pasife alır.
 * Sadece Core Stream Engine kayıtları için `resolvePlayableUrl(item, process.env.CORE_ENGINE_BASE_URL)` kullanır.
 */
export function upsertCoreEngineStreams(items: CoreEngineStream[]): UpsertCoreEngineStats {
  const store = loadStore(true);
  if (!Array.isArray(store.user_streams)) store.user_streams = [];
  const byId = new Map<string, any>();
  const byUrl = new Map<string, any>();
  for (const row of store.user_streams) {
    if (row?.id) byId.set(String(row.id), row);
    const u = String(row?.source_url || "").trim().toLowerCase();
    if (u && !byUrl.has(u)) byUrl.set(u, row);
  }

  const engineBaseUrl = normalizeCoreEngineBaseUrl(
    process.env.CORE_STREAM_BASE_URL || process.env.CORE_ENGINE_BASE_URL
  );
  let inserted = 0;
  let updated = 0;
  let deactivated = 0;
  const bySection: Record<string, number> = {};
  const nowIso = new Date().toISOString();

  for (const item of items) {
    if (!item?.id) continue;
    const section = mapCoreEngineSection(item);
    const { category, streamType } = sectionToNexoraCategory(section);
    const isActive = item.is_active === true && item.status === "active";
    const foreign =
      String(item.origin_scope || "").toLowerCase() === "yabanci" ||
      (item.geo_country ? !["TR", "TUR"].includes(item.geo_country.toUpperCase()) : false);
    const subCategory =
      section === "news"
        ? foreign
          ? "Yabancı Haber"
          : "Haber"
        : item.platform_brand || item.broadcaster || item.iptv_group || item.category || (foreign ? "Yabancı" : "Ulusal");

    // Always keep server-proxied playback_url path so browser never hits raw CDN or sees API key
    const proxyPlaybackUrl = `/api/public/v1/stream/${encodeURIComponent(item.id)}`;
    const resolvedRemotePlaybackUrl = resolvePlayableUrl(
      {
        id: item.id,
        playback_url: item.playback_url && /^https?:\/\//i.test(item.playback_url) ? item.playback_url : null,
        stream_url: item.stream_url,
        source_website: item.source_website,
      },
      engineBaseUrl
    );
    const existing = byId.get(item.id);
    const mapped = {
      id: item.id,
      title: item.title,
      normalized_title: item.normalized_title || null,
      source_url: item.stream_url || proxyPlaybackUrl,
      playback_url: proxyPlaybackUrl,
      remote_playback_url: resolvedRemotePlaybackUrl || item.playback_url || null,
      category,
      section,
      stream_type: streamType,
      sub_category: subCategory,
      iptv_group: item.iptv_group || null,
      genres: Array.isArray(item.genres) ? item.genres : [],
      channel_group: item.broadcaster || item.platform_brand || subCategory,
      platform_group: item.platform_brand || null,
      series_group_key: section === "series" ? normalizeSeriesKey(item) : null,
      season: item.season_number ?? null,
      episode: item.episode_number ?? null,
      release_year: item.release_year ?? null,
      broadcaster: item.broadcaster || null,
      audio_lang: item.audio_lang || null,
      poster_url: item.poster_image_url || null,
      logo_url: section === "live" || section === "news" || section === "radio" ? item.poster_image_url || null : null,
      backdrop_url: item.poster_image_url || null,
      resolution: item.resolution || null,
      quality_tier: item.quality_tier || null,
      bitrate_kbps: item.bitrate_kbps ?? null,
      country: foreign ? item.geo_country || "Uluslararası" : "Türkiye",
      is_foreign: foreign,
      source: item.source || "remote_core",
      engine_source: "remote_core",
      source_website: item.source_website || null,
      failover_group: item.failover_group || null,
      custom_headers: item.custom_headers || {},
      status: item.status || (isActive ? "active" : "inactive"),
      is_active: isActive,
      failure_count: Number(item.failure_count || 0),
      quarantine_reason: item.quarantine_reason || null,
      last_checked_at: item.last_checked_at || null,
      updated_at: item.updated_at || nowIso,
      created_at: existing?.created_at || nowIso,
      deleted_at: null,
    };

    const urlKey = String(item.stream_url || "").trim().toLowerCase();
    const existingByUrl = urlKey ? byUrl.get(urlKey) : undefined;

    if (existing) {
      // Never resurrect deleted streams
      if (existing.deleted_at) continue;
      // Preserve curated fields when manually locked — only refresh stream URLs/health metadata
      if (existing.manual_lock) {
        existing.remote_playback_url = mapped.remote_playback_url || existing.remote_playback_url || null;
        if (mapped.source_website && !existing.source_website) existing.source_website = mapped.source_website;
        existing.status = mapped.status;
        existing.is_active = mapped.is_active;
        existing.last_checked_at = mapped.last_checked_at;
        existing.updated_at = mapped.updated_at;
      } else {
        // Keep existing curated Belgesel/Eğitim/TV Programs categories & existing posters/logos
        const keepCuratedCat =
          ["Belgesel", "Eğitim", "TV Programs"].includes(String(existing.category || "")) ||
          ["Belgesel", "Yabancı Belgesel", "Eğitim"].includes(String(existing.sub_category || ""));
        Object.assign(existing, {
          ...mapped,
          category: keepCuratedCat ? existing.category : mapped.category,
          sub_category: keepCuratedCat ? existing.sub_category : mapped.sub_category,
          poster_url: mapped.poster_url || existing.poster_url || null,
          logo_url: mapped.logo_url || existing.logo_url || null,
          backdrop_url: mapped.backdrop_url || existing.backdrop_url || null,
          referer: existing.referer || mapped.source_website || null,
        });
      }
      updated++;
    } else if (existingByUrl && existingByUrl.engine_source === "embedded_engine" && !existingByUrl.deleted_at) {
      // Avoid duplicating an URL already managed by the embedded engine; enrich remote playback fallback only
      if (!existingByUrl.remote_playback_url && mapped.remote_playback_url) {
        existingByUrl.remote_playback_url = mapped.remote_playback_url;
      }
      updated++;
    } else {
      store.user_streams.push(mapped);
      byId.set(item.id, mapped);
      if (urlKey) byUrl.set(urlKey, mapped);
      inserted++;
    }

    if (!isActive) deactivated++;
    bySection[section] = (bySection[section] || 0) + 1;
  }

  saveStore(store);
  return { inserted, updated, deactivated, bySection };
}

/**
 * Remote Core Stream Engine API'den full veya delta sync çalıştırır.
 * Kayıtları `id` üzerinden upsert eder; `is_active === false` olanları SİLMEZ, pasife alır.
 * Oynatıcı için `playback_url` alanını (/api/public/v1/stream/:id) saklar.
 */
export async function runRemoteCoreEngineSync(opts?: {
  mode?: "auto" | "full" | "delta";
  type?: string;
  limit?: number;
}): Promise<{
  ok: boolean;
  mode: "full" | "delta";
  serverTime: string;
  previousServerTime: string | null;
  totalSynced: number;
  inserted: number;
  updated: number;
  deactivated: number;
  bySection: Record<string, number>;
}> {
  const previousServerTime = getLastCoreEngineServerTime();
  const mode: "full" | "delta" =
    opts?.mode === "full"
      ? "full"
      : opts?.mode === "delta" || Boolean(previousServerTime)
      ? "delta"
      : "full";
  const updatedAfter = mode === "delta" ? previousServerTime : null;
  const status = mode === "delta" ? "all" : "active";

  let inserted = 0;
  let updated = 0;
  let deactivated = 0;
  const bySection: Record<string, number> = {};

  const { serverTime, totalSynced } = await fetchAllCoreEngineStreams({
    updatedAfter,
    type: opts?.type,
    status,
    limit: opts?.limit || 250,
    onPage: (page) => {
      const stats = upsertCoreEngineStreams(page);
      inserted += stats.inserted;
      updated += stats.updated;
      deactivated += stats.deactivated;
      for (const [sec, count] of Object.entries(stats.bySection)) {
        bySection[sec] = (bySection[sec] || 0) + count;
      }
    },
  });

  setLastCoreEngineServerTime(serverTime);

  return {
    ok: true,
    mode,
    serverTime,
    previousServerTime,
    totalSynced,
    inserted,
    updated,
    deactivated,
    bySection,
  };
}

export function getCoreEnginePublicUrls() {
  const { baseUrl, apiKey } = getCoreEngineRemoteConfig();
  return {
    configured: Boolean(baseUrl),
    hasApiKey: Boolean(apiKey),
    lastServerTime: getLastCoreEngineServerTime(),
    epgUrl: baseUrl ? "/api/public/v1/epg.xml" : null,
    playlistUrl: baseUrl ? "/api/public/v1/playlist.m3u?unlimited=true&proxied=1" : null,
    streamProxyPattern: "/api/public/v1/stream/:id",
    corsProxyPattern: "/api/public/v1/cors-proxy?url=<encoded>",
  };
}
