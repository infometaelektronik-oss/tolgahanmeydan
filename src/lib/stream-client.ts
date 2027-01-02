import { useCallback, useEffect, useState } from "react";
import { loadStore, memoryDbSync } from "@/db/native-db";
import { rowToStream, type UserStream } from "@/lib/streams.functions";
import { getContentPoster } from "@/lib/contentPosters";
import { getChannelLogo } from "@/lib/turkishChannelLogos";
import { adminFetch, getAdminToken } from "@/lib/admin-session.client";
import { customerFetch } from "@/lib/customer-session.client";
import type { Media } from "@/components/tg/data";

const fallbackPoster = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
const BOOTSTRAP_CACHE_KEY = "tg-bootstrap-v2";
const prefetchedUrls = new Set<string>();
const preconnectedHosts = new Set<string>();

export function streamToMedia(stream: UserStream): Media {
  const isChannelOrRadio = stream.category === "Live TV" || stream.category === "Radio";
  const resolvedLogo = isChannelOrRadio
    ? getChannelLogo(stream.title, stream.logoUrl || stream.posterUrl, stream.isForeign)
    : null;
  const verified = isChannelOrRadio ? null : getContentPoster(stream.id, stream.title);
  const poster =
    resolvedLogo ||
    verified?.poster ||
    (stream.posterUrl && !stream.posterUrl.includes("picsum.photos") ? stream.posterUrl : fallbackPoster);
  const backdrop =
    verified?.backdrop ||
    (isChannelOrRadio ? resolvedLogo || stream.backdropUrl || stream.posterUrl : stream.backdropUrl || stream.posterUrl) ||
    fallbackPoster;

  return {
    id: `custom-${stream.id}`,
    title: stream.title,
    year: stream.releaseYear ?? new Date().getFullYear(),
    genre:
      stream.category === "Series"
        ? "Dizi"
        : stream.category === "Movies"
          ? stream.subCategory === "Eğitim"
            ? "Eğitim"
            : stream.subCategory === "Belgesel" || stream.subCategory === "Yabancı Belgesel"
              ? "Belgesel"
              : "Film"
          : stream.category === "Radio"
            ? "Radyo"
            : stream.category === "TV Programs"
              ? "TV Programı"
              : "Canlı TV",
    genres: [typeof stream.subCategory === "string" ? stream.subCategory : stream.category],
    duration: "Kaynak",
    rating: stream.imdbRating != null ? stream.imdbRating.toFixed(1) : "—",
    poster,
    backdrop,
    description: stream.description || `${stream.category}`,
    video: stream.sourceUrl,
    playbackUrl: stream.remotePlaybackUrl,
    publishedAt: stream.publishedAt,
    subCategory: typeof stream.subCategory === "string" ? stream.subCategory : undefined,
    country: stream.country,
    isForeign: stream.isForeign,
    seriesTitle: stream.seriesTitle,
    season: stream.season,
    episode: stream.episode,
    streamId: stream.id,
    backupUrls: stream.backupUrls,
    cast: stream.castList,
    isLive: stream.category === "Live TV",
    referer: stream.referer,
  };
}

/**
 * Lightweight stream preconnect + HLS manifest warmup on hover/focus
 * so clicking a channel or VOD item opens nearly instantaneously.
 */
export function prefetchStreamManifest(rawUrl?: string | null, referer?: string): void {
  if (typeof window === "undefined" || !rawUrl || !/^https?:\/\//i.test(rawUrl)) return;
  if (prefetchedUrls.has(rawUrl)) return;
  if (prefetchedUrls.size > 40) prefetchedUrls.clear();
  prefetchedUrls.add(rawUrl);

  try {
    const parsed = new URL(rawUrl);
    if (!preconnectedHosts.has(parsed.origin) && preconnectedHosts.size < 16) {
      preconnectedHosts.add(parsed.origin);
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = parsed.origin;
      link.crossOrigin = "anonymous";
      document.head.appendChild(link);
    }

    if (/\.m3u8(\?|$)/i.test(rawUrl)) {
      const target = rawUrl.startsWith("/")
        ? rawUrl
        : `/api/public/stream-proxy?url=${encodeURIComponent(rawUrl)}${
            referer ? `&referer=${encodeURIComponent(referer)}` : ""
          }`;
      fetch(target, { method: "GET", priority: "low" } as RequestInit).catch(() => {});
    }
  } catch {
    // ignore invalid URL
  }
}

async function readBootstrapCache(): Promise<any | null> {
  try {
    if (typeof caches === "undefined") return null;
    const cache = await caches.open(BOOTSTRAP_CACHE_KEY);
    const match = await cache.match("/api/db/bootstrap");
    if (!match) return null;
    return await match.json();
  } catch {
    return null;
  }
}

async function writeBootstrapCache(data: any): Promise<void> {
  try {
    if (typeof caches === "undefined") return;
    const cache = await caches.open(BOOTSTRAP_CACHE_KEY);
    const resp = new Response(JSON.stringify(data), {
      headers: { "Content-Type": "application/json" },
    });
    await cache.put("/api/db/bootstrap", resp);
  } catch {
    // ignore quota errors
  }
}

export async function clearBootstrapCache(): Promise<void> {
  try {
    if (typeof caches !== "undefined") {
      await caches.delete(BOOTSTRAP_CACHE_KEY);
    }
  } catch {
    // ignore
  }
}

let inflightBootstrap: Promise<any | null> | null = null;

export async function fetchBootstrapStore(force = false): Promise<any | null> {
  if (inflightBootstrap && !force) return inflightBootstrap;
  inflightBootstrap = (async () => {
    try {
      const res = await customerFetch("/api/db/bootstrap");
      if (res.ok) {
        const data = await res.json();
        if (data?.gateRequired) {
          return { gateRequired: true, user_streams: [] };
        }
        if (data?.user_streams && Array.isArray(data.user_streams)) {
          memoryDbSync(data);
          void writeBootstrapCache(data);
          return data;
        }
      }
    } catch {
      // fallback below
    }
    return null;
  })().finally(() => {
    inflightBootstrap = null;
  });
  return inflightBootstrap;
}

/** Every active stream (Turkish first). Used by the lightweight public app. */
export function useAllStreams(options: { enabled?: boolean } = {}) {
  const enabled = options.enabled !== false;
  const [streams, setStreams] = useState<UserStream[]>(() => {
    if (!enabled) return [];
    try {
      const store = loadStore();
      const list = (store.user_streams || []).filter((s) => s.is_active !== false && !s.deleted_at);
      return list.map(rowToStream);
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState<boolean>(() => enabled && streams.length <= 1);

  const refresh = useCallback(async (force = false) => {
    if (!enabled) return;
    if (force) await clearBootstrapCache();
    const data = await fetchBootstrapStore(force);
    if (data?.gateRequired) {
      setStreams([]);
      setLoading(false);
      return;
    }
    if (data?.user_streams && Array.isArray(data.user_streams)) {
      const list = data.user_streams.filter((s: any) => s.is_active !== false && !s.deleted_at);
      setStreams(list.map(rowToStream));
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setStreams([]);
      setLoading(false);
      return;
    }
    let active = true;
    // 1. Instant paint from CacheStorage if available
    readBootstrapCache().then((cached) => {
      if (!active || !cached?.user_streams?.length) return;
      memoryDbSync(cached);
      const list = cached.user_streams.filter((s: any) => s.is_active !== false && !s.deleted_at);
      setStreams((prev) => (prev.length <= 1 ? list.map(rowToStream) : prev));
      setLoading(false);
    });

    // 2. Fresh compressed fetch from /api/db/bootstrap
    refresh(true).finally(() => {
      if (active) setLoading(false);
    });

    const handleSync = () => {
      const store = loadStore();
      const list = (store.user_streams || []).filter((s) => s.is_active !== false && !s.deleted_at);
      if (list.length > 0) setStreams(list.map(rowToStream));
      void refresh(true);
    };
    window.addEventListener("tg-db-synced", handleSync);
    return () => {
      active = false;
      window.removeEventListener("tg-db-synced", handleSync);
    };
  }, [refresh, enabled]);

  return { streams, loading, refresh: () => refresh(true) };
}

/** Admin stream list (requires active admin session token to read all active + quarantined streams). */
export function useUserStreams() {
  const [streams, setStreams] = useState<UserStream[]>([]);
  const [totalCount, setTotalCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!getAdminToken()) return;
    try {
      const res = await adminFetch("/api/db/data");
      if (res.ok) {
        const store = await res.json();
        if (store?.user_streams && Array.isArray(store.user_streams)) {
          memoryDbSync(store);
          const all = store.user_streams.filter((s: any) => !s.deleted_at).map(rowToStream);
          setStreams(all);
          setTotalCount(all.length);
        }
      }
    } catch {
      // keep existing
    }
  }, []);

  useEffect(() => {
    refresh();
    const handleSync = () => refresh();
    window.addEventListener("tg-db-synced", handleSync);
    return () => window.removeEventListener("tg-db-synced", handleSync);
  }, [refresh]);

  return {
    streams,
    refresh,
    loadMore: async () => {},
    hasMore: false,
    loadingMore: false,
    totalCount,
  };
}
