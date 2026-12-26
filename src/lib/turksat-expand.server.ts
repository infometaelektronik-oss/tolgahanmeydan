// SERVER-ONLY: Live-Verified Turksat & Turkish Category Expansion + YouTube oEmbed Auditor
// CRITICAL RULE: NEVER delete or modify existing foreign channels (all 4,248+ preserved intact).
// CRITICAL RULE: NEVER fabricate URLs or scrape DRM/pirated pay-TV streams.

import { loadStore, saveStore } from "../db/native-db.ts";
import { classify } from "./media-classifier.ts";
import { parseM3U } from "./m3u-parser.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";
import { logAudit } from "./audit.server.ts";
import { getChannelLogo } from "./turkishChannelLogos.ts";
import { isStreamPermanentlyDeleted } from "./deleted-blocklist.server.ts";

const VERIFIED_TR_SOURCES = [
  "https://raw.githubusercontent.com/iptv-org/iptv/master/streams/tr.m3u",
  "https://raw.githubusercontent.com/iptv-org/iptv/master/streams/tr_kablo.m3u",
  "https://iptv-org.github.io/iptv/countries/tr.m3u",
  "https://iptv-org.github.io/iptv/languages/tur.m3u",
];

const EBA_TR_HINT = /\b(eba\s*tv|trt\s*eba|ilkokul|ortaokul|lise\s*eba)\b/i;
const TR_SPORT_EXPANDED_HINT = /\b(trt\s*spor|a\s*spor|tv\s*8\.5|sports\s*tv|tjk\s*tv|fb\s*tv|gs\s*tv|bjk\s*tv|beşiktaş|galatasaray|fenerbahçe|trabzon|spor|futbol|ht\s*spor|s\s*sport)\b/i;
const TR_DOC_EXPANDED_HINT = /\b(trt\s*belgesel|habitat\s*tv|yaban\s*tv|tgrt\s*belgesel|belgesel|doğa|tarih\s*tv|discovery\s*türk|science|viasat)\b/i;
const TR_KIDS_EXPANDED_HINT = /\b(trt\s*çocuk|minika|cartoon|çocuk|bebek|kids|zarok|disney\s*channel\s*tr)\b/i;
const TR_CINEMA_EXPANDED_HINT = /\b(sinema|yeşilçam|yesilcam|film\s*tv|türk\s*sineması|dizi\s*tv|tg\s*tv\s*sinema|beinsinema|moviemax\s*tr)\b/i;

export function refineTurkishSubCategory(title: string, groupTitle?: string, currentSub?: string | null): string {
  const hay = `${title || ""} ${groupTitle || ""}`.trim();
  if (EBA_TR_HINT.test(hay)) return "Eğitim / EBA TV";
  if (TR_SPORT_EXPANDED_HINT.test(hay)) return "Spor";
  if (TR_DOC_EXPANDED_HINT.test(hay)) return "Belgesel";
  if (TR_KIDS_EXPANDED_HINT.test(hay)) return "Çocuk";
  if (TR_CINEMA_EXPANDED_HINT.test(hay)) return "Sinema";
  if (/\b(haber|news|ntv|cnn\s*türk|habertürk|trt\s*haber|halk\s*tv|sözcü|tv100|tgrt\s*haber|ekotürk|bloomberg\s*ht|24\s*tv|ülke|bengü|haber\s*global|a\s*haber)\b/i.test(hay)) {
    return "Haber";
  }
  if (/\b(müzik|kral|power|dream|number\s*1|türkü|tatlıses|trt\s*müzik|slow)\b/i.test(hay)) {
    return "Müzik";
  }
  if (currentSub && ["Ulusal", "Haber", "Spor", "Belgesel", "Sinema", "Çocuk", "Eğitim / EBA TV", "Müzik"].includes(currentSub)) {
    return currentSub;
  }
  return "Ulusal";
}

async function probeLiveStreamUrl(url: string): Promise<boolean> {
  try {
    validatePublicHttpUrl(url);
  } catch {
    return false;
  }

  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Range: "bytes=0-1024",
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok && res.status !== 206) return false;
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("text/html")) return false;
    return true;
  } catch {
    return false;
  }
}

export async function expandVerifiedTurkishChannels(opts: { maxNew?: number; probeLimit?: number } = {}) {
  const maxNew = Math.min(250, Math.max(5, Number(opts.maxNew) || 60));
  const probeLimit = Math.min(350, Math.max(10, Number(opts.probeLimit) || 120));

  const store = loadStore(true);
  const existing = store.user_streams || [];
  const existingUrls = new Set(existing.map((s: any) => String(s.source_url || "").trim()));
  const normalizeBaseTitle = (t: string) =>
    String(t || "")
      .toLowerCase()
      .replace(/ç/g, "c")
      .replace(/ğ/g, "g")
      .replace(/ı/g, "i")
      .replace(/ö/g, "o")
      .replace(/ş/g, "s")
      .replace(/ü/g, "u")
      .replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, "")
      .replace(/\s+(hd|sd|fhd|uhd|4k)$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  const existingTrTitles = new Set(
    existing
      .filter((s: any) => !s.deleted_at && !s.is_foreign && s.category === "Live TV")
      .map((s: any) => normalizeBaseTitle(s.title))
  );

  // First: refine EBA TV / TR subcategories on existing non-manual-locked Turkish channels
  let recategorized = 0;
  for (const s of existing) {
    if (s.deleted_at || s.is_foreign) continue;
    if (s.category === "Live TV" && !s.manual_lock) {
      const refined = refineTurkishSubCategory(s.title, s.channel_group, s.sub_category);
      if (refined !== s.sub_category) {
        s.sub_category = refined;
        s.country = "Türkiye";
        s.is_foreign = false;
        recategorized++;
      }
    }
  }

  const candidates: Array<{ title: string; url: string; tvgLogo?: string; groupTitle?: string }> = [];
  for (const srcUrl of VERIFIED_TR_SOURCES) {
    try {
      const res = await fetch(srcUrl, {
        headers: { "User-Agent": "Mozilla/5.0 TG-Nexora-Verifier" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      const parsed = parseM3U(text);
      for (const entry of parsed) {
        if (!entry.url || existingUrls.has(entry.url)) continue;
        if (isStreamPermanentlyDeleted({ title: entry.title, source_url: entry.url, category: "Live TV" })) continue;
        const baseName = normalizeBaseTitle(entry.title);
        if (existingTrTitles.has(baseName)) continue;
        if (candidates.some((c) => c.url === entry.url || normalizeBaseTitle(c.title) === baseName)) continue;
        candidates.push({
          title: entry.title,
          url: entry.url,
          tvgLogo: entry.tvgLogo,
          groupTitle: entry.groupTitle,
        });
      }
    } catch {
      // skip unreachable list mirror
    }
  }

  // Probe TR candidates in concurrent batches
  const toProbe = candidates.slice(0, probeLimit);
  const verifiedToAdd: any[] = [];
  const queue = [...toProbe];

  const workers = Array.from({ length: 10 }).map(async () => {
    while (queue.length > 0 && verifiedToAdd.length < maxNew) {
      const item = queue.shift();
      if (!item) break;
      const ok = await probeLiveStreamUrl(item.url);
      if (!ok) continue;
      if (verifiedToAdd.length >= maxNew) break;

      const cls = classify(item.title, item.url, item.groupTitle);
      const subCategory = refineTurkishSubCategory(item.title, item.groupTitle, cls.subCategory);
      const safeLogo =
        getChannelLogo(item.title, item.tvgLogo || null, false) ||
        "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
      const now = new Date().toISOString();
      verifiedToAdd.push({
        id: `tr-ver-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: item.title,
        normalized_title: item.title.toLowerCase(),
        source_url: item.url,
        category: cls.category === "Radio" ? "Radio" : "Live TV",
        sub_category: cls.category === "Radio" ? "Ulusal Radyo" : subCategory,
        stream_type: cls.streamType || "HLS",
        poster_url: safeLogo,
        logo_url: safeLogo,
        backdrop_url: null,
        description: `Doğrulanmış Türksat / TR Yayın (${subCategory})`,
        channel_group: item.groupTitle || subCategory,
        country: "Türkiye",
        is_foreign: false,
        tags: Array.from(new Set([...cls.tags, "Türkiye", "Türksat", subCategory])),
        is_active: true,
        status: "active",
        quarantine_reason: null,
        failure_count: 0,
        manual_lock: false,
        sort_order: 25,
        created_at: now,
        updated_at: now,
      });
    }
  });

  await Promise.all(workers);

  if (verifiedToAdd.length > 0 || recategorized > 0) {
    store.user_streams = [...verifiedToAdd, ...existing];
    saveStore(store);
    await logAudit({
      action: "turksat.expand",
      source: "admin",
      level: "success",
      message: `Türksat / TR taraması tamamlandı: ${verifiedToAdd.length} yeni doğrulanmış TR kanal eklendi, ${recategorized} TR alt-kategorisi (EBA TV/Spor/Belgesel) düzenlendi.`,
    });
  }

  return {
    ok: true,
    candidatesFound: candidates.length,
    probed: toProbe.length,
    added: verifiedToAdd.length,
    recategorized,
    foreignPreserved: existing.filter((s: any) => s.is_foreign).length,
  };
}

export type YouTubeAuditOptions = {
  limit?: number;
  category?: "all" | "vod" | "Series" | "Movies" | "TV Programs" | "Live TV";
  scanAll?: boolean;
  includeEpisodes?: boolean;
};

export type YouTubeAuditItemResult = {
  id: string;
  title: string;
  category: string;
  sourceUrl: string;
  ok: boolean;
  statusCode: number | null;
  reason: string;
  action: "healthy" | "quarantined" | "restored" | "skipped";
  kind: "stream" | "episode";
};

function isYouTubeUrl(url: unknown): boolean {
  return /youtube\.com\/watch\?v=|youtube\.com\/live\/|youtube\.com\/shorts\/|youtu\.be\//i.test(
    String(url || ""),
  );
}

export async function probeYouTubeOembed(
  url: string,
): Promise<{ ok: boolean; status: number | null; reason?: string }> {
  try {
    const match = String(url || "").match(
      /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|live|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i,
    );
    const videoId = match?.[1];
    if (!videoId) {
      const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
      const res = await fetch(oembed, { signal: AbortSignal.timeout(5500) });
      return { ok: res.ok, status: res.status };
    }

    const embedRes = await fetch(
      `https://www.youtube.com/embed/${videoId}?enablejsapi=1&origin=https%3A%2F%2Ftgnexoratv.app`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Referer: "https://tgnexoratv.app/",
          "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        },
        signal: AbortSignal.timeout(6500),
      },
    );

    if (!embedRes.ok) {
      if (embedRes.status === 429 || embedRes.status >= 500) {
        return { ok: false, status: null, reason: `YouTube geçici hız sınırı (${embedRes.status})` };
      }
      const oRes = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, {
        signal: AbortSignal.timeout(5500),
      }).catch(() => null);
      if (oRes?.ok) return { ok: true, status: 200 };
      if (oRes && (oRes.status === 429 || oRes.status >= 500)) {
        return { ok: false, status: null, reason: `YouTube oEmbed geçici sınırı (${oRes.status})` };
      }
      return {
        ok: false,
        status: oRes?.status || embedRes.status,
        reason: `YouTube embed HTTP ${embedRes.status}`,
      };
    }

    const html = await embedRes.text();
    const cfgIdx = html.indexOf("ytcfg.set(");
    if (cfgIdx !== -1) {
      const jsonStart = html.indexOf("{", cfgIdx);
      if (jsonStart !== -1) {
        let depth = 0;
        let inStr = false;
        let esc = false;
        let jsonEnd = -1;
        for (let i = jsonStart; i < Math.min(html.length, jsonStart + 180_000); i++) {
          const ch = html[i];
          if (esc) {
            esc = false;
            continue;
          }
          if (ch === "\\") {
            esc = true;
            continue;
          }
          if (ch === '"') {
            inStr = !inStr;
            continue;
          }
          if (!inStr) {
            if (ch === "{") depth++;
            else if (ch === "}") {
              depth--;
              if (depth === 0) {
                jsonEnd = i + 1;
                break;
              }
            }
          }
        }
        if (jsonEnd !== -1) {
          try {
            const cfg = JSON.parse(html.slice(jsonStart, jsonEnd));
            const rawEpr = cfg?.PLAYER_VARS?.embedded_player_response;
            const epr = typeof rawEpr === "string" ? JSON.parse(rawEpr) : rawEpr;
            const pps = epr?.previewPlayabilityStatus;
            if (pps && typeof pps.status === "string") {
              const playableInEmbed = pps.playableInEmbed !== false;
              if (pps.status !== "OK" || !playableInEmbed) {
                const reasonText =
                  pps.reason ||
                  pps.errorScreen?.playerErrorMessageRenderer?.reason?.simpleText ||
                  `YouTube ${pps.status}`;
                const mappedStatus = !playableInEmbed
                  ? 403
                  : pps.status === "UNPLAYABLE" || pps.status === "ERROR"
                    ? 404
                    : 403;
                return { ok: false, status: mappedStatus, reason: String(reasonText) };
              }
              return { ok: true, status: 200 };
            }
          } catch {
            // Fall through to oembed check if JSON parsing fails
          }
        }
      }
    }

    const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const oRes = await fetch(oembed, { signal: AbortSignal.timeout(5500) });
    if (oRes.status === 429 || oRes.status >= 500) {
      return { ok: false, status: null, reason: `YouTube oEmbed geçici sınırı (${oRes.status})` };
    }
    return {
      ok: oRes.ok,
      status: oRes.status,
      reason: oRes.ok ? undefined : `oEmbed HTTP ${oRes.status}`,
    };
  } catch {
    return { ok: false, status: null };
  }
}

export async function auditYouTubeEmbeds(limitOrOpts: number | YouTubeAuditOptions = 40) {
  const opts: YouTubeAuditOptions =
    typeof limitOrOpts === "number" ? { limit: limitOrOpts } : limitOrOpts || {};

  const category = opts.category || "vod";
  const scanAll = Boolean(opts.scanAll);
  const includeEpisodes = opts.includeEpisodes !== false;
  const maxBatch = scanAll ? 600 : Math.min(250, Math.max(10, Number(opts.limit) || 40));

  const store = loadStore(true);
  const streams = store.user_streams || [];

  const matchesCategory = (s: any) => {
    if (category === "all") return true;
    if (category === "vod") {
      return s.category === "Series" || s.category === "Movies" || s.category === "TV Programs";
    }
    return s.category === category;
  };

  // Sort by oldest last_checked_at first so repeated scheduled runs rotate through ALL Series/Movies
  const allMatchingYt = streams
    .filter((s: any) => !s.deleted_at && !s.manual_lock && isYouTubeUrl(s.source_url) && matchesCategory(s))
    .slice()
    .sort((a: any, b: any) => {
      const ta = a.last_checked_at ? new Date(a.last_checked_at).getTime() : 0;
      const tb = b.last_checked_at ? new Date(b.last_checked_at).getTime() : 0;
      return ta - tb;
    });

  const ytRows = allMatchingYt.slice(0, maxBatch);

  let scanned = 0;
  let healthy = 0;
  let quarantined = 0;
  let restored = 0;
  let episodesScanned = 0;
  let episodesQuarantined = 0;
  const results: YouTubeAuditItemResult[] = [];
  const touchedStreams: any[] = [];

  const queue = [...ytRows];
  const workers = Array.from({ length: 8 }).map(async () => {
    while (queue.length > 0) {
      const row = queue.shift();
      if (!row) break;
      scanned++;
      const probe = await probeYouTubeOembed(row.source_url);
      if (probe.status === null) {
        // leave transient network timeouts without destructive quarantine
        continue;
      }

      row.last_checked_at = new Date().toISOString();
      row.last_status_code = probe.status;
      touchedStreams.push(row);

      if (probe.ok) {
        healthy++;
        row.status = "active";
        row.last_error = null;
        row.failure_count = 0;
        let action: YouTubeAuditItemResult["action"] = "healthy";
        if (
          !row.is_active &&
          (row.quarantine_reason === "youtube_embed_blocked" ||
            row.quarantine_reason === "youtube_not_found")
        ) {
          row.is_active = true;
          row.quarantine_reason = null;
          restored++;
          action = "restored";
        }
        results.push({
          id: row.id,
          title: row.title,
          category: row.category || "Series",
          sourceUrl: row.source_url,
          ok: true,
          statusCode: probe.status,
          reason: "YouTube yayını açılıyor",
          action,
          kind: "stream",
        });
      } else {
        const reasonCode =
          probe.status === 401 || probe.status === 403
            ? "youtube_embed_blocked"
            : probe.status === 404
              ? "youtube_not_found"
              : `youtube_http_${probe.status}`;
        const reasonLabel =
          probe.reason ||
          (probe.status === 401 || probe.status === 403
            ? "Gömme engelli (401/403)"
            : probe.status === 404
              ? "Video silinmiş / gizli (404)"
              : `YouTube HTTP ${probe.status}`);

        row.last_error = reasonLabel;
        let action: YouTubeAuditItemResult["action"] = "skipped";
        if (
          (!row.is_foreign || category === "all") &&
          !row.manual_lock &&
          row.is_active !== false &&
          (probe.status === 401 || probe.status === 403 || probe.status === 404)
        ) {
          row.status = "dead";
          row.failure_count = (row.failure_count || 0) + 1;
          row.is_active = false;
          row.quarantine_reason = reasonCode;
          quarantined++;
          action = "quarantined";
        }

        results.push({
          id: row.id,
          title: row.title,
          category: row.category || "Series",
          sourceUrl: row.source_url,
          ok: false,
          statusCode: probe.status,
          reason: reasonLabel,
          action,
          kind: "stream",
        });
      }
    }
  });

  await Promise.all(workers);

  // Also verify archive_episodes added in EpisodeManager if present
  if (includeEpisodes && Array.isArray(store.archive_episodes) && store.archive_episodes.length > 0) {
    const epCandidates = store.archive_episodes
      .filter((ep: any) => !ep.deleted_at && !ep.manual_lock && isYouTubeUrl(ep.source_url))
      .slice()
      .sort((a: any, b: any) => {
        const ta = a.last_checked_at ? new Date(a.last_checked_at).getTime() : 0;
        const tb = b.last_checked_at ? new Date(b.last_checked_at).getTime() : 0;
        return ta - tb;
      })
      .slice(0, scanAll ? 300 : 40);

    const epQueue = [...epCandidates];
    const epWorkers = Array.from({ length: 6 }).map(async () => {
      while (epQueue.length > 0) {
        const ep = epQueue.shift();
        if (!ep || ep.manual_lock) break;
        episodesScanned++;
        const probe = await probeYouTubeOembed(ep.source_url);
        if (probe.status === null) continue;
        ep.last_checked_at = new Date().toISOString();
        if (probe.ok) {
          ep.is_active = true;
          ep.quarantine_reason = null;
          ep.last_error = null;
        } else if (!ep.manual_lock && (probe.status === 401 || probe.status === 403 || probe.status === 404)) {
          if (ep.is_active !== false) {
            ep.is_active = false;
            ep.quarantine_reason = probe.status === 404 ? "youtube_not_found" : "youtube_embed_blocked";
            ep.last_error = probe.reason || `YouTube HTTP ${probe.status}`;
            episodesQuarantined++;
          }
          results.push({
            id: ep.id,
            title: `${ep.series_title || "Dizi"} · ${ep.title || `S${ep.season}B${ep.episode_num}`}`,
            category: "Series Episode",
            sourceUrl: ep.source_url,
            ok: false,
            statusCode: probe.status,
            reason: probe.reason || (probe.status === 404 ? "Bölüm videosu bulunamadı (404)" : "Bölüm gömme engelli (401/403)"),
            action: "quarantined",
            kind: "episode",
          });
        }
      }
    });
    await Promise.all(epWorkers);
  }

  if (scanned > 0 || episodesScanned > 0) {
    saveStore(store);
    if (touchedStreams.length > 0) {
      const { upsertStreamsBatchToSql } = await import("./cloudsql-sync.server.ts");
      await upsertStreamsBatchToSql(touchedStreams).catch(() => 0);
    }
    await logAudit({
      action: "youtube.audit",
      source: "autonomous_24_7",
      level: quarantined + episodesQuarantined > 0 ? "warn" : "success",
      message: `YouTube Dizi/Film denetimi (${category}): ${scanned} içerik + ${episodesScanned} bölüm kontrol edildi; ${quarantined + episodesQuarantined} bozuk/gömme engelli içerik karantinaya alındı, ${restored} içerik geri açıldı.`,
    });
  }

  return {
    ok: true,
    category,
    totalCandidates: allMatchingYt.length,
    scanned,
    healthy,
    quarantined,
    restored,
    episodesScanned,
    episodesQuarantined,
    remainingUnchecked: Math.max(0, allMatchingYt.length - ytRows.length),
    touchedStreams,
    results: results.slice(0, 120),
  };
}
