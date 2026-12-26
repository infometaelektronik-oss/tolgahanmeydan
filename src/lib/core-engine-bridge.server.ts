/**
 * Core Stream Engine v2 -> TG NexoRA TV Unified Backend Bridge
 *
 * Replaces NexoRA's legacy scraper/AI/autonomous stack with the real
 * Stream-Core-Engine-v2 SQLite database, crawler, validator, NVIDIA NIM
 * agents, quarantine/retry rules, EPG sync, and webhook notifier.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { loadStore, saveStore } from "../db/native-db.ts";

// Configure Stream-Core-Engine-v2 SQLite DB path BEFORE importing db.ts
const DATA_DIR = path.resolve(process.cwd(), "data");
if (!process.env.CORE_STREAM_DB_PATH) {
  process.env.CORE_STREAM_DB_PATH = path.join(DATA_DIR, "core-engine.db");
}
if (!process.env.CORE_STREAM_BACKUP_DIR) {
  process.env.CORE_STREAM_BACKUP_DIR = path.join(DATA_DIR, "core-engine-backup");
}

import {
  getRawDb,
  withTransaction,
  quarantineStream,
  restoreQuarantineStream,
  enqueueStreamRetry,
  deleteStream,
} from "./db.ts";
import {
  startAutonomousScheduler,
  getActiveSchedulerStatus,
  getAutonomousVodHeartbeat,
  getAutonomousVodConfig,
  updateAutonomousVodConfig,
} from "./scraper/scheduler.server.ts";
import {
  runDiscovery,
  runWorker,
  runHealthCheck,
  runPendingVerification,
} from "./scraper/orchestrator.server.ts";

async function runDiscoverCycle() {
  return runDiscovery({ manual: true });
}
async function runWorkerCycle(batch = 30) {
  return runWorker({ batch });
}
async function runHealthCycle(_limit = 50) {
  return runHealthCheck();
}
async function runPendingVerifyCycle(limit = 50) {
  return runPendingVerification(limit);
}
import { syncEpg as syncCoreEngineEpg } from "./scraper/epg.server.ts";
import { notify as notifyCoreEngineWebhooks } from "./scraper/webhooks.server.ts";
import {
  isNvidiaConfigured,
  isNvidiaCoolingDown,
  getNvidiaRateBudget,
  CURATED_NVIDIA_MODELS,
} from "./scraper/nvidia-nim.server.ts";
import {
  runFullSystemConsortiumAudit,
} from "./scraper/tri-ai-consortium.server.ts";
import {
  runAutonomousTvBroAgent,
  getTvBroEngineStatus,
} from "./scraper/tvbro-agent.server.ts";
import { runForumCrawler } from "./scraper/forum-crawler.server.ts";
import {
  runTurkishMediaCrawler,
  runVodWorker,
  runNewsBotCrawler,
  getVodOverviewData,
} from "./scraper/turkish-media-crawler.server.ts";
import { upgradeLowResVodStreamsInDb } from "./scraper/vod-quality.server.ts";
import { backfillMissingVodPosters } from "./scraper/poster-resolver.server.ts";
import { classifyMovieGenres, getMovieGenreCounts } from "./scraper/movie-genre-classifier.server.ts";
import { getMasterEngineStatus, runMasterEngineCycle } from "./scraper/master-engine.server.ts";
import { getAutonomousEngineStatus, runAutonomousEngineCycle } from "./scraper/autonomous-engine.server.ts";
import { syncCinemetaTopCatalog, getCinemetaCatalogSummary } from "./scraper/cinemeta.server.ts";
import { syncJustWatchTrCatalog, getJustWatchCatalogSummary } from "./scraper/justwatch.server.ts";
import { evaluateAutonomousAction, formatNomosQuarantineReason } from "./scraper/nomos-guard.ts";
import { searchYouTube, acceptVideo } from "./scraper/youtube.server.ts";

const SEED_DIR = path.join(DATA_DIR, "core-engine-seed");

export type CoreStreamRow = {
  id: string;
  title: string;
  normalized_title?: string | null;
  type: string;
  category?: string | null;
  stream_url: string;
  poster_image_url?: string | null;
  resolution?: string | null;
  source?: string | null;
  source_website?: string | null;
  custom_headers?: string | Record<string, string> | null;
  failover_group?: string | null;
  status: string;
  failure_count?: number;
  last_checked_at?: string | null;
  is_active: number | boolean;
  bitrate_kbps?: number | null;
  quality_tier?: string | null;
  variants?: string | any[] | null;
  response_ms?: number | null;
  priority?: number | null;
  geo_country?: string | null;
  release_year?: number | null;
  broadcaster?: string | null;
  season_number?: number | null;
  episode_number?: number | null;
  audio_lang?: string | null;
  platform_brand?: string | null;
  origin_scope?: string | null;
  quarantine_reason?: string | null;
  last_http_status?: number | null;
  retry_count?: number | null;
  next_retry_at?: string | null;
  retry_queue_reason?: string | null;
  last_method_tried?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

function safeJsonObj(val: unknown): Record<string, string> {
  if (!val) return {};
  if (typeof val === "object" && !Array.isArray(val)) return val as Record<string, string>;
  if (typeof val === "string") {
    try {
      const p = JSON.parse(val);
      return p && typeof p === "object" && !Array.isArray(p) ? p : {};
    } catch {
      return {};
    }
  }
  return {};
}

function safeJsonArr(val: unknown): any[] {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const p = JSON.parse(val);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

function isForeignCountry(geo: string | null | undefined, category: string, originScope?: string | null): boolean {
  const scope = (originScope || "").toLowerCase();
  if (scope === "yerli" || scope === "tr" || scope === "turkish") return false;
  if (scope === "yabanci" || scope === "foreign") return true;
  const g = (geo || "").trim().toUpperCase();
  if (g === "TR" || g === "TUR" || g === "TÜRKİYE" || g === "TURKIYE") return false;
  const c = category.toLowerCase();
  if (/(yabancı|yabanci|foreign|\(geo\))/i.test(c)) return true;
  if (/(yeşilçam|yesilcam|türk sineması|turk sinemasi|yerli|ulusal|trt|show tv|kanal d|star tv|atv|tv8|now|tabii|blutv|gain|tod)/i.test(c)) {
    return false;
  }
  if (g && g !== "XX" && g !== "INT") return true;
  return false;
}

/**
 * Strictly maps a Stream-Core-Engine-v2 record into NexoRA TV's category schema
 * using ONLY the engine's own `type`, `category`, `broadcaster`, `platform_brand`, and `geo_country`.
 */
export function mapCoreStreamToNexora(row: CoreStreamRow): any {
  const rawType = String(row.type || "live_tv").toLowerCase().trim();
  const rawCat = String(row.category || "").trim();
  const rawCatLower = rawCat.toLowerCase();
  const foreign = isForeignCountry(row.geo_country, rawCat, row.origin_scope);

  let category = "Live TV";
  let subCategory = rawCat || "Ulusal";
  let streamType = "live";

  if (rawType === "radio" || rawCatLower === "radyo" || rawCatLower === "radyo (geo)") {
    category = "Radio";
    streamType = "radio";
    subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı Radyo" : "Yerli Radyo";
  } else if (rawType === "movie") {
    category = "Movies";
    streamType = "vod";
    if (rawCatLower.includes("yeşilçam") || rawCatLower.includes("yesilcam")) subCategory = "Yeşilçam Klasikleri";
    else if (rawCatLower.includes("yabancı") || rawCatLower.includes("yabanci") || rawCatLower.includes("foreign")) subCategory = "Yabancı Sinema";
    else if (rawCatLower.includes("türk") || rawCatLower.includes("turk") || rawCatLower.includes("yerli")) subCategory = "Yerli Sinema";
    else if (rawCatLower.includes("belgesel")) subCategory = foreign ? "Yabancı Belgesel" : "Belgesel";
    else if (rawCatLower.includes("eğitim") || rawCatLower.includes("egitim")) subCategory = "Eğitim";
    else if (row.platform_brand) subCategory = row.platform_brand;
    else subCategory = foreign ? "Yabancı Sinema" : "Yerli Sinema";
  } else if (rawType === "series") {
    category = "Series";
    streamType = "series";
    const detectSeriesChannel = (text: string): string | null => {
      if (/\bkanal\s*d\b|kanald\.com/i.test(text)) return "Kanal D";
      if (/\bshow\s*tv\b|showtv\.com/i.test(text)) return "Show TV";
      if (/\batv\b|atv\.com\.tr/i.test(text)) return "ATV";
      if (/\bstar\s*tv\b|startv\.com/i.test(text)) return "Star TV";
      if (/\btrt\s*1\b|trt1/i.test(text)) return "TRT 1";
      if (/\bnow\s*tv\b|nowtv\.com/i.test(text)) return "NOW";
      if (/\btv\s*8\b|tv8\.com/i.test(text)) return "TV8";
      if (/\btabii\b/i.test(text)) return "Tabii";
      if (/\bpuhu\s*tv\b|puhutv/i.test(text)) return "PuhuTV";
      if (/\bblu\s*tv\b|blutv/i.test(text)) return "BluTV";
      if (/\bgain\b/i.test(text)) return "Gain";
      if (/\bnetflix\b/i.test(text)) return "Netflix";
      if (/\bhbo\b|\bmax\s*\/\s*hbo\b/i.test(text)) return "Max / HBO";
      if (/\bdisney\+/i.test(text)) return "Disney+";
      return null;
    };
    const isGenericBrand = (val?: string | null) => !val || /^(ulusal\s*tv|dizi(ler)?(\s*\(tv-bro\))?|yerli\s*dizi)$/i.test(val.trim());
    if (rawCatLower.includes("yabancı") || rawCatLower.includes("yabanci") || foreign) {
      subCategory = "Yabancı Dizi";
    } else if (!isGenericBrand(row.platform_brand)) {
      subCategory = row.platform_brand!;
    } else if (!isGenericBrand(row.broadcaster)) {
      subCategory = row.broadcaster!;
    } else {
      const detected = detectSeriesChannel(`${row.title || ""} ${row.source || ""} ${row.source_website || ""} ${row.stream_url || ""}`);
      if (detected) subCategory = detected;
      else if (rawCat && !isGenericBrand(rawCat)) subCategory = rawCat;
      else subCategory = "Ulusal TV";
    }
  } else if (rawType === "program") {
    category = "TV Programs";
    streamType = "vod";
    if (rawCatLower.includes("haber")) subCategory = "Haberler";
    else if (rawCatLower.includes("komedi")) subCategory = "Komedi TV Programları";
    else if (rawCatLower.includes("yarışma") || rawCatLower.includes("yarisma") || rawCatLower.includes("reality")) subCategory = "Yarışma & Reality";
    else if (rawCatLower.includes("gündüz") || rawCatLower.includes("gunduz") || rawCatLower.includes("talk")) subCategory = "Gündüz & Talk Show";
    else subCategory = rawCat || "TV Programları";
  } else if (rawType === "news") {
    if (rawCatLower.includes("program")) {
      category = "TV Programs";
      streamType = "vod";
      subCategory = "Haberler";
    } else {
      category = "Live TV";
      streamType = "live";
      subCategory = foreign ? "Yabancı Haber" : "Haber";
    }
  } else {
    // live_tv (strictly keep Live TV channels in Live TV — never Radio or Movies)
    if (rawCatLower === "radyo" || rawCatLower === "radyo (geo)") {
      category = "Radio";
      streamType = "radio";
      subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı Radyo" : "Yerli Radyo";
    } else if (rawCatLower === "sinema") {
      category = "Live TV";
      streamType = "live";
      subCategory = "Sinema Kanalları";
    } else if (rawCatLower === "haber" || rawCatLower === "canlı haber" || rawCatLower === "haber (geo)") {
      category = "Live TV";
      streamType = "live";
      subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı Haber" : "Haber";
    } else if (rawCatLower === "spor" || rawCatLower === "spor (geo)") {
      category = "Live TV";
      streamType = "live";
      subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı Spor" : "Spor";
    } else {
      category = "Live TV";
      streamType = "live";
      subCategory = rawCat || (foreign ? "Yabancı TV" : "Ulusal");
    }
  }

  const isActive = Number(row.is_active) === 1 && row.status === "active";
  const headers = safeJsonObj(row.custom_headers);
  const urlLower = String(row.stream_url || "").toLowerCase();
  if (streamType !== "radio" && (urlLower.includes("youtube.com/watch") || urlLower.includes("youtu.be/"))) {
    streamType = "youtube";
  }

  const descParts: string[] = [];
  if (row.broadcaster) descParts.push(row.broadcaster);
  if (row.release_year) descParts.push(String(row.release_year));
  if (row.season_number) descParts.push(`${row.season_number}. Sezon`);
  if (row.episode_number) descParts.push(`${row.episode_number}. Bölüm`);
  if (row.resolution) descParts.push(row.resolution);

  return {
    id: row.id,
    title: row.title,
    source_url: row.stream_url,
    category,
    stream_type: streamType,
    sub_category: subCategory,
    channel_group: row.platform_brand || row.broadcaster || subCategory,
    platform_group: row.platform_brand || null,
    poster_url: row.poster_image_url || null,
    logo_url: category === "Live TV" || category === "Radio" ? (row.poster_image_url || null) : null,
    backdrop_url: row.poster_image_url || null,
    description: descParts.join(" · "),
    release_year: row.release_year || null,
    season: row.season_number || null,
    episode: row.episode_number || null,
    broadcaster: row.broadcaster || null,
    audio_lang: row.audio_lang || null,
    resolution: row.resolution || null,
    quality_tier: row.quality_tier || null,
    bitrate_kbps: row.bitrate_kbps || null,
    variants: safeJsonArr(row.variants),
    custom_headers: headers,
    referer: headers.Referer || headers.referer || null,
    country: foreign ? (row.geo_country || "Uluslararası") : "Türkiye",
    is_foreign: foreign,
    tags: [subCategory, row.broadcaster, row.platform_brand, row.quality_tier].filter(Boolean),
    is_active: isActive,
    status: row.status || (isActive ? "active" : "inactive"),
    quarantine_reason: row.quarantine_reason || null,
    last_http_status: row.last_http_status ?? null,
    retry_count: Number(row.retry_count || 0),
    next_retry_at: row.next_retry_at || null,
    retry_queue_reason: row.retry_queue_reason || null,
    last_method_tried: row.last_method_tried || null,
    failure_count: Number(row.failure_count || 0),
    health_score: isActive ? Math.max(60, 100 - Number(row.failure_count || 0) * 10) : 0,
    last_checked_at: row.last_checked_at || null,
    sort_order: Number(row.priority || 0),
    source: row.source || "stream-core-engine-v2",
    source_website: row.source_website || null,
    manual_lock: false,
    deleted_at: null,
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
  };
}

/**
 * Seeds `data/core-engine.db` from the authentic Stream-Core-Engine-v2 repo backup
 * (`streams_backup.clean.json.gz`, `crawl_jobs.clean.json`, `discovery_queries.json`,
 * `pool_sites.json`, `engine_settings.json`). Idempotent: skips if already seeded.
 */
export function ensureCoreEngineSeeded(): { seededStreams: number; alreadySeeded: boolean } {
  const db = getRawDb();
  const curCount = Number(
    (db.prepare("SELECT count(*) as c FROM autonomous_streams").get() as { c: number } | undefined)?.c || 0
  );
  if (curCount > 1000) {
    return { seededStreams: curCount, alreadySeeded: true };
  }

  let inserted = 0;
  const gzPath = path.join(SEED_DIR, "streams_backup.clean.json.gz");
  if (fs.existsSync(gzPath)) {
    const raw = zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8");
    const items = JSON.parse(raw) as CoreStreamRow[];
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO autonomous_streams (
        id, title, normalized_title, type, category, stream_url, poster_image_url,
        resolution, source, source_website, custom_headers, failover_group, status,
        failure_count, last_checked_at, last_pushed_at, choicely_id, is_active,
        bitrate_kbps, quality_tier, variants, response_ms, priority, geo_country,
        release_year, broadcaster, season_number, episode_number,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const nowIso = new Date().toISOString();
    withTransaction(db, () => {
      for (const s of items) {
        if (!s || !s.stream_url || !/^https?:\/\//i.test(String(s.stream_url))) continue;
        const info = stmt.run(
          s.id || `cse-${Math.random().toString(36).slice(2, 12)}`,
          s.title || "Yayın",
          s.normalized_title || null,
          s.type || "live_tv",
          s.category || null,
          s.stream_url,
          s.poster_image_url || null,
          s.resolution || null,
          s.source || "stream-core-engine-v2",
          s.source_website || null,
          typeof s.custom_headers === "string" ? s.custom_headers : JSON.stringify(s.custom_headers || {}),
          s.failover_group || null,
          s.status || (s.is_active ? "active" : "inactive"),
          Number(s.failure_count || 0),
          s.last_checked_at || null,
          null,
          null,
          s.is_active ? 1 : 0,
          s.bitrate_kbps ?? null,
          s.quality_tier || null,
          typeof s.variants === "string" ? s.variants : JSON.stringify(s.variants || []),
          s.response_ms ?? null,
          Number(s.priority || 0),
          s.geo_country || null,
          s.release_year ?? null,
          s.broadcaster || null,
          s.season_number ?? null,
          s.episode_number ?? null,
          s.created_at || nowIso,
          s.updated_at || nowIso
        );
        inserted += Number(info.changes || 0);
      }
    });
  }

  // Seed discovery queries, pool sites, crawl jobs, and engine settings
  const seedJsonTable = (file: string, fn: (rows: any[]) => void) => {
    const p = path.join(SEED_DIR, file);
    if (!fs.existsSync(p)) return;
    try {
      const rows = JSON.parse(fs.readFileSync(p, "utf8"));
      if (Array.isArray(rows) && rows.length > 0) fn(rows);
    } catch {}
  };

  seedJsonTable("discovery_queries.json", (rows) => {
    const st = db.prepare(
      `INSERT OR IGNORE INTO discovery_queries (id, query, engine, active, hit_count, last_run_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    withTransaction(db, () => {
      for (const r of rows) {
        st.run(r.id, r.query, r.engine || "duckduckgo", r.active ?? 1, r.hit_count ?? 0, r.last_run_at || null, r.created_at || new Date().toISOString());
      }
    });
  });

  seedJsonTable("pool_sites.json", (rows) => {
    const st = db.prepare(
      `INSERT OR IGNORE INTO pool_sites (id, name, base_url, kind, active, priority, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    withTransaction(db, () => {
      for (const r of rows) {
        st.run(r.id, r.name || r.label || r.base_url, r.base_url || r.url, r.kind || "vod", r.active ?? 1, r.priority ?? 50, r.notes || null, r.created_at || new Date().toISOString());
      }
    });
  });

  seedJsonTable("engine_settings.json", (rows) => {
    const st = db.prepare(
      `INSERT OR IGNORE INTO engine_settings (key, value, updated_at) VALUES (?, ?, ?)`
    );
    withTransaction(db, () => {
      for (const r of rows) {
        if (!r.key) continue;
        st.run(r.key, typeof r.value === "string" ? r.value : JSON.stringify(r.value), r.updated_at || new Date().toISOString());
      }
    });
  });

  // Always ensure all authentic crawl_jobs from repo seed are loaded (idempotent INSERT OR IGNORE)
  ensureCrawlJobsSeeded();

  return { seededStreams: inserted, alreadySeeded: false };
}

export function ensureCrawlJobsSeeded(): { inserted: number; total: number } {
  const db = getRawDb();
  const p = path.join(SEED_DIR, "crawl_jobs.clean.json");
  let inserted = 0;
  if (fs.existsSync(p)) {
    try {
      const rows = JSON.parse(fs.readFileSync(p, "utf8"));
      if (Array.isArray(rows) && rows.length > 0) {
        const st = db.prepare(
          `INSERT OR IGNORE INTO crawl_jobs (id, url, referer, depth, status, attempts, error, locked_at, finished_at, created_at, next_retry_at, error_kind)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        withTransaction(db, () => {
          for (const r of rows) {
            if (!r?.id || !r?.url) continue;
            const info = st.run(
              r.id,
              r.url,
              r.referer || null,
              Number(r.depth || 0),
              r.status || "queued",
              Number(r.attempts || 0),
              r.error || null,
              r.locked_at || null,
              r.finished_at || null,
              r.created_at || new Date().toISOString(),
              r.next_retry_at || null,
              r.error_kind || null
            );
            inserted += Number(info.changes || 0);
          }
        });
      }
    } catch {}
  }
  const total = Number((db.prepare("SELECT count(*) as c FROM crawl_jobs").get() as any)?.c || 0);
  return { inserted, total };
}

/**
 * Syncs ALL active records from Stream-Core-Engine-v2 (`core-engine.db`) into NexoRA's
 * runtime store (`data/database.json`). Quarantined/inactive/dead rows are NOT exposed
 * to end users — only strictly active records appear in `user_streams`.
 */
export function syncActiveCoreStreamsToNexoraStore(): {
  activeTotal: number;
  byCategory: Record<string, number>;
  quarantinedHidden: number;
  inactiveHidden: number;
} {
  const db = getRawDb();
  const activeRows = db
    .prepare(
      `SELECT * FROM autonomous_streams
       WHERE status = 'active' AND is_active = 1
       ORDER BY priority DESC, updated_at DESC`
    )
    .all() as CoreStreamRow[];

  const countsRow = db
    .prepare(
      `SELECT
         coalesce(sum(CASE WHEN status = 'quarantined' THEN 1 ELSE 0 END), 0) as q,
         coalesce(sum(CASE WHEN status = 'inactive' OR status = 'dead' THEN 1 ELSE 0 END), 0) as i
       FROM autonomous_streams`
    )
    .get() as { q: number; i: number } | undefined;

  const store = loadStore(true);
  // Always keep TG NexoRA TV's official channel pinned
  const official = (store.user_streams || []).find((s: any) => s.id === "tgtv-official-channel");
  const mapped: any[] = [];
  const byCategory: Record<string, number> = {};
  const seenUrls = new Set<string>();

  if (official) {
    mapped.push(official);
    seenUrls.add(String(official.source_url || "").trim().toLowerCase());
    byCategory[official.category] = (byCategory[official.category] || 0) + 1;
  }

  for (const r of activeRows) {
    const urlKey = String(r.stream_url || "").trim().toLowerCase();
    if (!urlKey || seenUrls.has(urlKey)) continue;
    seenUrls.add(urlKey);
    const m = mapCoreStreamToNexora(r);
    mapped.push(m);
    byCategory[m.category] = (byCategory[m.category] || 0) + 1;
  }

  store.user_streams = mapped;
  saveStore(store);

  return {
    activeTotal: mapped.length,
    byCategory,
    quarantinedHidden: Number(countsRow?.q || 0),
    inactiveHidden: Number(countsRow?.i || 0),
  };
}

export function getCoreEngineStats() {
  const db = getRawDb();
  const totals = db
    .prepare(
      `SELECT
         count(*) as total,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 THEN 1 ELSE 0 END), 0) as active,
         coalesce(sum(CASE WHEN status = 'quarantined' THEN 1 ELSE 0 END), 0) as quarantined,
         coalesce(sum(CASE WHEN status IN ('inactive', 'dead') THEN 1 ELSE 0 END), 0) as inactive,
         coalesce(sum(CASE WHEN next_retry_at IS NOT NULL AND status != 'active' THEN 1 ELSE 0 END), 0) as retryQueue,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'live_tv' THEN 1 ELSE 0 END), 0) as activeLiveTv,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'news' THEN 1 ELSE 0 END), 0) as activeNews,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'movie' THEN 1 ELSE 0 END), 0) as activeMovies,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'movie' AND lower(coalesce(category,'')) LIKE '%yeşilçam%' THEN 1 ELSE 0 END), 0) as activeYesilcam,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'movie' AND (lower(coalesce(category,'')) LIKE '%türk sinema%' OR lower(coalesce(category,'')) LIKE '%yerli%') THEN 1 ELSE 0 END), 0) as activeTurkSinema,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'movie' AND lower(coalesce(category,'')) NOT LIKE '%yeşilçam%' AND lower(coalesce(category,'')) NOT LIKE '%türk sinema%' AND lower(coalesce(category,'')) NOT LIKE '%yerli%' THEN 1 ELSE 0 END), 0) as activeYabanciSinema,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'series' THEN 1 ELSE 0 END), 0) as activeSeries,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'series' AND lower(coalesce(category,'')) LIKE '%yabancı%' THEN 1 ELSE 0 END), 0) as activeSeriesForeign,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'series' AND lower(coalesce(category,'')) NOT LIKE '%yabancı%' THEN 1 ELSE 0 END), 0) as activeSeriesLocal,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'program' THEN 1 ELSE 0 END), 0) as activePrograms,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'radio' THEN 1 ELSE 0 END), 0) as activeRadio
       FROM autonomous_streams`
    )
    .get() as Record<string, number>;

  const q = (sql: string) => Number((db.prepare(sql).get() as any)?.c || 0);
  const metaCounts = {
    crawlJobsTotal: q("SELECT count(*) as c FROM crawl_jobs"),
    crawlJobsQueued: q("SELECT count(*) as c FROM crawl_jobs WHERE status = 'queued'"),
    discoveryQueries: q("SELECT count(*) as c FROM discovery_queries"),
    poolSites: q("SELECT count(*) as c FROM pool_sites"),
    epgSources: q("SELECT count(*) as c FROM epg_sources"),
    epgPrograms: q("SELECT count(*) as c FROM epg_programs"),
  };

  const logs = db
    .prepare("SELECT id, level, phase, message, meta, created_at FROM scraper_logs ORDER BY id DESC LIMIT 30")
    .all();

  const cooling = isNvidiaCoolingDown();
  return {
    engine: "Stream-Core-Engine-v2",
    dbPath: process.env.CORE_STREAM_DB_PATH,
    counts: totals,
    metaCounts,
    nvidiaNim: {
      configured: isNvidiaConfigured(),
      coolingDown: cooling.cooling,
      cooldownRemainingSec: cooling.remainingSec,
      lastError: cooling.lastError,
      rateBudget: getNvidiaRateBudget(),
      modelsCount: CURATED_NVIDIA_MODELS.length,
    },
    scheduler: getActiveSchedulerStatus(),
    autonomousVod: getAutonomousVodHeartbeat(),
    recentLogs: logs,
  };
}

let bridgeStarted = false;
export async function startCoreStreamEngineBridge(): Promise<void> {
  if (bridgeStarted) return;
  bridgeStarted = true;
  ensureCoreEngineSeeded();
  syncActiveCoreStreamsToNexoraStore();

  // Start the real Stream-Core-Engine-v2 background autonomous scheduler
  // (discover, worker, health+quarantine retry, EPG sync, webhook notifications)
  try {
    startAutonomousScheduler();
  } catch (err: any) {
    console.warn("[CoreEngine] Scheduler warning:", err?.message || err);
  }
}

export function getCoreEngineModuleInventory() {
  const scraperDir = path.resolve(process.cwd(), "src/lib/scraper");
  const skillsDir = path.join(scraperDir, "ai-skills");
  const scraperFiles = fs.existsSync(scraperDir)
    ? fs.readdirSync(scraperDir).filter((f) => f.endsWith(".ts")).sort()
    : [];
  const skillFiles = fs.existsSync(skillsDir)
    ? fs.readdirSync(skillsDir).filter((f) => f.endsWith(".skill.md")).sort()
    : [];
  let cinemeta: any = null;
  let justwatch: any = null;
  let movieGenres: any = [];
  let tvbro: any = null;
  try { cinemeta = getCinemetaCatalogSummary(); } catch {}
  try { justwatch = getJustWatchCatalogSummary(); } catch {}
  try { movieGenres = getMovieGenreCounts("type = 'movie' AND status = 'active' AND is_active = 1"); } catch {}
  try { tvbro = getTvBroEngineStatus(); } catch {}
  return {
    engine: "Stream-Core-Engine-v2",
    scraperModulesCount: scraperFiles.length,
    scraperModules: scraperFiles,
    aiSkillsCount: skillFiles.length,
    aiSkills: skillFiles,
    activeBridges: {
      tvbroAgent: tvbro,
      cinemeta,
      justwatch,
      movieGenres,
      nomosGuardSample: evaluateAutonomousAction("quarantine_stream"),
      youtubeResolverReady: typeof searchYouTube === "function" && typeof acceptVideo === "function",
    },
  };
}

export {
  getRawDb,
  quarantineStream,
  restoreQuarantineStream,
  enqueueStreamRetry,
  deleteStream,
  runDiscoverCycle,
  runWorkerCycle,
  runHealthCycle,
  runPendingVerifyCycle,
  runFullSystemConsortiumAudit,
  syncCoreEngineEpg,
  notifyCoreEngineWebhooks,
  getAutonomousVodConfig,
  updateAutonomousVodConfig,
  getAutonomousVodHeartbeat,
  getActiveSchedulerStatus,
  runAutonomousTvBroAgent,
  getTvBroEngineStatus,
  runForumCrawler,
  runTurkishMediaCrawler,
  runVodWorker,
  runNewsBotCrawler,
  getVodOverviewData,
  upgradeLowResVodStreamsInDb,
  backfillMissingVodPosters,
  classifyMovieGenres,
  getMovieGenreCounts,
  getMasterEngineStatus,
  runMasterEngineCycle,
  getAutonomousEngineStatus,
  runAutonomousEngineCycle,
  syncCinemetaTopCatalog,
  getCinemetaCatalogSummary,
  syncJustWatchTrCatalog,
  getJustWatchCatalogSummary,
  evaluateAutonomousAction,
  formatNomosQuarantineReason,
  searchYouTube,
  acceptVideo,
};
