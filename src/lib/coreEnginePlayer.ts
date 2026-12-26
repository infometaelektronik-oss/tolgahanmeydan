export interface PlayableStreamLike {
  id: string;
  playback_url?: string | null;
  stream_url?: string | null;
  source_website?: string | null;
}

/**
 * Her zaman Core Stream Engine proxy URL'sini (playback_url) önceliklendirir.
 * Böylece FastPlay/HotStream/DaionCDN CORS, Referer, X-Sp, token yenileme
 * ve failover_group yedek geçişleri oynatıcı tarafında otomatik çalışır.
 */
export function resolvePlayableUrl(stream: PlayableStreamLike, engineBaseUrl = ""): string {
  const base = engineBaseUrl.replace(/\/+$/, "");
  if (stream.playback_url && (/^https?:\/\//i.test(stream.playback_url) || stream.playback_url.startsWith("/api/"))) {
    return stream.playback_url;
  }
  if (stream.id) {
    return base
      ? `${base}/api/public/v1/stream/${encodeURIComponent(stream.id)}`
      : `/api/public/v1/stream/${encodeURIComponent(stream.id)}`;
  }
  if (stream.stream_url) {
    const ref = stream.source_website ? `&referer=${encodeURIComponent(stream.source_website)}` : "";
    return base
      ? `${base}/api/public/v1/cors-proxy?url=${encodeURIComponent(stream.stream_url)}${ref}`
      : `/api/public/v1/cors-proxy?url=${encodeURIComponent(stream.stream_url)}${ref}`;
  }
  return stream.stream_url || "";
}

/**
 * Hata durumunda ham CDN'e değil, cors-proxy fallback URL'sine geçmek için.
 */
export function resolveFallbackProxyUrl(stream: PlayableStreamLike, engineBaseUrl = ""): string | null {
  const base = engineBaseUrl.replace(/\/+$/, "");
  if (!stream.stream_url) return null;
  const ref = stream.source_website ? `&referer=${encodeURIComponent(stream.source_website)}` : "";
  return base
    ? `${base}/api/public/v1/cors-proxy?url=${encodeURIComponent(stream.stream_url)}${ref}`
    : `/api/public/v1/cors-proxy?url=${encodeURIComponent(stream.stream_url)}${ref}`;
}
