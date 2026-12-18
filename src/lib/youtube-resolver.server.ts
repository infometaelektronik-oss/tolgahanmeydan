// SERVER-ONLY: YouTube Embed Verifier, Direct Stream Resolver & Mirror Fallback
// Zero Vite path aliases — compatible with Node.js native ESM type-stripping (`node server.ts`).

import { loadStore, saveStore } from "../db/native-db.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";

export type YouTubeEmbedProbe = {
  videoId: string;
  embeddable: boolean;
  reason: string;
  title?: string;
  statusCode: number;
};

export type YouTubeResolveResult = {
  ok: boolean;
  videoId: string;
  embeddable: boolean;
  mode: "embed" | "direct" | "alternative" | "unavailable";
  directUrl?: string;
  directMimeType?: string;
  alternativeVideoId?: string;
  alternativeUrl?: string;
  title?: string;
  reason?: string;
  cached?: boolean;
};

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const PUBLIC_EXTRACTOR_MIRRORS = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://api.piped.private.coffee",
  "https://inv.nadeko.net",
  "https://invidious.nerdvpn.de",
  "https://yewtu.be",
];

type CacheEntry<T> = { value: T; expiresAt: number };
const probeCache = new Map<string, CacheEntry<YouTubeEmbedProbe>>();
const resolveCache = new Map<string, CacheEntry<YouTubeResolveResult>>();

export function extractStrictYouTubeId(input: string | undefined | null): string | null {
  const raw = String(input || "").trim();
  if (!raw) return null;
  if (YT_ID_RE.test(raw)) return raw;
  const m = raw.match(
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts|live)\/|.*[?&]v=)|youtu\.be\/)([A-Za-z0-9_-]{11})/i,
  );
  if (m && m[1] && YT_ID_RE.test(m[1])) return m[1];
  return null;
}

export async function probeYouTubeEmbedDirect(videoIdOrUrl: string): Promise<YouTubeEmbedProbe> {
  const videoId = extractStrictYouTubeId(videoIdOrUrl);
  if (!videoId) {
    return { videoId: "", embeddable: false, reason: "Geçersiz YouTube video kimliği", statusCode: 400 };
  }

  const cached = probeCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let title: string | undefined;
  let oembedStatus = 0;

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
    const r = await fetch(oembedUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(4500),
    });
    oembedStatus = r.status;
    if (r.ok) {
      const json: any = await r.json().catch(() => null);
      if (json?.title) title = String(json.title);
    }
  } catch {
    oembedStatus = 0;
  }

  if (oembedStatus === 401 || oembedStatus === 403) {
    const val: YouTubeEmbedProbe = {
      videoId,
      embeddable: false,
      reason: `Gömme kısıtlı (HTTP ${oembedStatus})`,
      title,
      statusCode: oembedStatus,
    };
    probeCache.set(videoId, { value: val, expiresAt: Date.now() + 5 * 60_000 });
    return val;
  }
  if (oembedStatus === 404) {
    const val: YouTubeEmbedProbe = {
      videoId,
      embeddable: false,
      reason: "Video silinmiş veya gizli (HTTP 404)",
      title,
      statusCode: 404,
    };
    probeCache.set(videoId, { value: val, expiresAt: Date.now() + 5 * 60_000 });
    return val;
  }

  // Deep check embed page playability status (detects Error 150/101 even when oEmbed returns 200)
  try {
    const embedRes = await fetch(`https://www.youtube.com/embed/${videoId}`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.7",
      },
      signal: AbortSignal.timeout(4500),
    });
    if (embedRes.ok) {
      const html = await embedRes.text();
      if (
        /"playableInEmbed"\s*:\s*false/i.test(html) ||
        /"status"\s*:\s*"UNPLAYABLE"/i.test(html) ||
        /"status"\s*:\s*"LOGIN_REQUIRED"/i.test(html) ||
        /Video unavailable|Playback on other websites has been disabled|Bu video kullanılamıyor/i.test(html)
      ) {
        const val: YouTubeEmbedProbe = {
          videoId,
          embeddable: false,
          reason: "YouTube oynatıcı gömme izni kapalı (150/101)",
          title,
          statusCode: 403,
        };
        probeCache.set(videoId, { value: val, expiresAt: Date.now() + 5 * 60_000 });
        return val;
      }
    }
  } catch {
    // network blip -> rely on oEmbed result
  }

  const val: YouTubeEmbedProbe = {
    videoId,
    embeddable: oembedStatus === 200 || oembedStatus === 0,
    reason: oembedStatus === 200 ? "Gömülü oynatma aktif" : "Durum doğrulanamadı",
    title,
    statusCode: oembedStatus || 200,
  };
  probeCache.set(videoId, { value: val, expiresAt: Date.now() + 10 * 60_000 });
  return val;
}

async function fetchPipedDirectStream(base: string, videoId: string): Promise<{ url: string; mime?: string } | null> {
  try {
    const endpoint = validatePublicHttpUrl(`${base}/streams/${encodeURIComponent(videoId)}`);
    const res = await fetch(endpoint.toString(), {
      headers: { Accept: "application/json", "User-Agent": "TG-NexoRA-Resolver/1.0" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    if (!data || data.error) return null;

    if (typeof data.hls === "string" && data.hls.startsWith("https://")) {
      const safe = validatePublicHttpUrl(data.hls);
      return { url: safe.toString(), mime: "application/vnd.apple.mpegurl" };
    }

    const muxed = Array.isArray(data.videoStreams)
      ? data.videoStreams.filter((s: any) => s && !s.videoOnly && typeof s.url === "string" && s.url.startsWith("https://"))
      : [];
    muxed.sort((a: any, b: any) => parseInt(String(b.quality || "0"), 10) - parseInt(String(a.quality || "0"), 10));
    const best = muxed.find((s: any) => (s.mimeType || "").includes("mp4")) || muxed[0];
    if (best?.url) {
      const safe = validatePublicHttpUrl(best.url);
      return { url: safe.toString(), mime: best.mimeType || "video/mp4" };
    }
  } catch {
    // try next mirror
  }
  return null;
}

async function fetchInvidiousDirectStream(
  base: string,
  videoId: string,
): Promise<{ url: string; mime?: string } | null> {
  try {
    const endpoint = validatePublicHttpUrl(`${base}/api/v1/videos/${encodeURIComponent(videoId)}`);
    const res = await fetch(endpoint.toString(), {
      headers: { Accept: "application/json", "User-Agent": "TG-NexoRA-Resolver/1.0" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    if (!data || data.error) return null;

    if (typeof data.hlsUrl === "string" && data.hlsUrl.startsWith("https://")) {
      const safe = validatePublicHttpUrl(data.hlsUrl);
      return { url: safe.toString(), mime: "application/vnd.apple.mpegurl" };
    }

    const formats = Array.isArray(data.formatStreams)
      ? data.formatStreams.filter((f: any) => f && typeof f.url === "string" && f.url.startsWith("https://"))
      : [];
    formats.sort((a: any, b: any) => parseInt(String(b.qualityLabel || "0"), 10) - parseInt(String(a.qualityLabel || "0"), 10));
    const best = formats.find((f: any) => String(f.container || "").includes("mp4")) || formats[0];
    if (best?.url) {
      const safe = validatePublicHttpUrl(best.url);
      return { url: safe.toString(), mime: best.type || "video/mp4" };
    }
  } catch {
    // try next mirror
  }
  return null;
}

async function searchAlternativeEmbeddableYouTube(title: string, excludeId: string): Promise<string | null> {
  const cleanTitle = String(title || "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(4k|hd|full\s*hd|720p|1080p|özet|fragman)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanTitle.length < 3) return null;

  const query = encodeURIComponent(`${cleanTitle} tam bölüm full`);
  try {
    const res = await fetch(`https://www.youtube.com/results?search_query=${query}&sp=EgIQAQ%253D%253D`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.7",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const ids = Array.from(
      new Set([...html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)].map((m) => m[1])),
    )
      .filter((id) => id !== excludeId)
      .slice(0, 6);

    for (const candidate of ids) {
      const probe = await probeYouTubeEmbedDirect(candidate);
      if (probe.embeddable) return candidate;
    }
  } catch {
    // fallback unavailable
  }
  return null;
}

export async function resolveYouTubePlayback(opts: {
  videoIdOrUrl: string;
  title?: string;
  streamId?: string;
  forceBypassEmbed?: boolean;
}): Promise<YouTubeResolveResult> {
  const videoId = extractStrictYouTubeId(opts.videoIdOrUrl);
  if (!videoId) {
    return { ok: false, videoId: "", embeddable: false, mode: "unavailable", reason: "Geçersiz YouTube ID" };
  }

  const cacheKey = `${videoId}:${opts.forceBypassEmbed ? "bypass" : "std"}`;
  const cached = resolveCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.value, cached: true };
  }

  // 1. Check local database backups first (e.g. direct MP4 / alternate stream on stream row)
  try {
    const store = loadStore();
    const matchedRow = (store.user_streams || []).find(
      (s: any) =>
        !s.deleted_at &&
        ((opts.streamId && s.id === opts.streamId) || extractStrictYouTubeId(s.source_url) === videoId),
    );
    if (matchedRow && Array.isArray(matchedRow.backup_urls)) {
      for (const b of matchedRow.backup_urls) {
        if (typeof b !== "string" || !b.startsWith("http")) continue;
        const bYt = extractStrictYouTubeId(b);
        if (!bYt) {
          const safe = validatePublicHttpUrl(b);
          const result: YouTubeResolveResult = {
            ok: true,
            videoId,
            embeddable: false,
            mode: "direct",
            directUrl: safe.toString(),
            title: matchedRow.title || opts.title,
            reason: "Katalog yedek akışı aktif edildi",
          };
          resolveCache.set(cacheKey, { value: result, expiresAt: Date.now() + 10 * 60_000 });
          return result;
        }
        if (bYt !== videoId) {
          const p = await probeYouTubeEmbedDirect(bYt);
          if (p.embeddable) {
            const result: YouTubeResolveResult = {
              ok: true,
              videoId,
              embeddable: false,
              mode: "alternative",
              alternativeVideoId: bYt,
              alternativeUrl: `https://www.youtube.com/watch?v=${bYt}`,
              title: matchedRow.title || opts.title,
              reason: "Doğrulanmış yedek YouTube kaynağına geçildi",
            };
            resolveCache.set(cacheKey, { value: result, expiresAt: Date.now() + 15 * 60_000 });
            return result;
          }
        }
      }
    }
  } catch {
    // non-fatal
  }

  // 2. Unless client explicitly reports embed failure, verify whether standard embed works
  let embedProbe: YouTubeEmbedProbe | null = null;
  if (!opts.forceBypassEmbed) {
    embedProbe = await probeYouTubeEmbedDirect(videoId);
    if (embedProbe.embeddable) {
      const result: YouTubeResolveResult = {
        ok: true,
        videoId,
        embeddable: true,
        mode: "embed",
        title: embedProbe.title || opts.title,
        reason: embedProbe.reason,
      };
      resolveCache.set(cacheKey, { value: result, expiresAt: Date.now() + 10 * 60_000 });
      return result;
    }
  }

  // 3. Bypass YouTube IFrame restrictions via concurrent Piped + Invidious direct stream extraction
  const extractorJobs = PUBLIC_EXTRACTOR_MIRRORS.map(async (mirror) => {
    if (mirror.includes("piped")) return fetchPipedDirectStream(mirror, videoId);
    return fetchInvidiousDirectStream(mirror, videoId);
  });

  const resolvedDirect = await Promise.any(
    extractorJobs.map((p) =>
      p.then((val) => {
        if (!val) throw new Error("empty");
        return val;
      }),
    ),
  ).catch(() => null);

  if (resolvedDirect?.url) {
    const result: YouTubeResolveResult = {
      ok: true,
      videoId,
      embeddable: false,
      mode: "direct",
      directUrl: resolvedDirect.url,
      directMimeType: resolvedDirect.mime,
      title: embedProbe?.title || opts.title,
      reason: "Doğrudan video akışı çözümlendi (gömme engeli aşıldı)",
    };
    resolveCache.set(cacheKey, { value: result, expiresAt: Date.now() + 12 * 60_000 });
    return result;
  }

  // 4. Last fallback: find an embeddable alternative YouTube mirror by title and attach to backup_urls
  const searchTitle = opts.title || embedProbe?.title || "";
  if (searchTitle) {
    const altId = await searchAlternativeEmbeddableYouTube(searchTitle, videoId);
    if (altId) {
      const altUrl = `https://www.youtube.com/watch?v=${altId}`;
      try {
        const store = loadStore(true);
        const row = (store.user_streams || []).find(
          (s: any) =>
            !s.deleted_at &&
            ((opts.streamId && s.id === opts.streamId) || extractStrictYouTubeId(s.source_url) === videoId),
        );
        if (row) {
          const backups = Array.isArray(row.backup_urls) ? [...row.backup_urls] : [];
          if (!backups.includes(altUrl)) {
            row.backup_urls = [altUrl, ...backups].slice(0, 5);
            row.updated_at = new Date().toISOString();
            saveStore(store);
          }
        }
      } catch {}

      const result: YouTubeResolveResult = {
        ok: true,
        videoId,
        embeddable: false,
        mode: "alternative",
        alternativeVideoId: altId,
        alternativeUrl: altUrl,
        title: searchTitle,
        reason: "Gömme izinli alternatif yayın bulundu",
      };
      resolveCache.set(cacheKey, { value: result, expiresAt: Date.now() + 20 * 60_000 });
      return result;
    }
  }

  const unavailable: YouTubeResolveResult = {
    ok: false,
    videoId,
    embeddable: false,
    mode: "unavailable",
    title: searchTitle || undefined,
    reason: embedProbe?.reason || "Video sağlayıcı tarafından gömülü oynatmaya kapatılmış",
  };
  resolveCache.set(cacheKey, { value: unavailable, expiresAt: Date.now() + 3 * 60_000 });
  return unavailable;
}
