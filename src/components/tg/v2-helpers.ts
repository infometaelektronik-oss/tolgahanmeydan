// V2 helpers shared across UI components.

export function isRecentlyPublished(iso?: string, hoursWindow = 48): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  return Date.now() - t < hoursWindow * 3600_000;
}

// Hosts that enforce strict Referer/Origin/cookie anti-hotlink headers or lack CORS headers.
// Routing them straight to our keep-alive cached proxy saves a failed direct CORS roundtrip.
const PROXY_REQUIRED_HOST_RE =
  /(?:medya\.trt\.com\.tr|trt\.net\.tr|daioncdn\.net|amagi\.tv|jmp2\.uk|tangotv\.in|duhnet\.tv|tmgrup|dogus|ciner|demiroren|turkuvaz|ercdn|yayin\.com\.tr|canlitv|showtv|kanald|atv\.com\.tr|tv8|kanal7|beyaztv|haberturk|diyanet|iha\.com\.tr|m3u8\.su|alwaysdata\.net)/i;

// Build a stream URL routed through our edge proxy when the source requires
// proxy headers/TLS/mixed-content bridging; otherwise connect direct CDN first.
export function proxiedStreamUrl(sourceUrl: string, referer?: string): string {
  if (!referer && !needsProxy(sourceUrl)) return sourceUrl;
  const refArg = referer ? `&referer=${encodeURIComponent(referer)}` : "";
  return `/api/public/stream-proxy?url=${encodeURIComponent(sourceUrl)}${refArg}`;
}

export function needsProxy(url: string): boolean {
  try {
    if (!url || /^(blob:|data:)/i.test(url)) return false;
    const baseOrigin = typeof window !== "undefined" ? window.location.origin : "https://x";
    const u = new URL(url, baseOrigin);
    if (u.origin === baseOrigin) return false;
    // Mixed content: plain HTTP inside HTTPS app must go via proxy
    if (u.protocol === "http:" && (typeof window === "undefined" || window.location.protocol === "https:")) {
      return true;
    }
    // Raw IP addresses or non-standard ports almost always lack CORS or valid TLS
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(u.hostname)) return true;
    if (u.port && u.port !== "443" && u.port !== "80") return true;
    // Anti-hotlink / CORS-less Turkish broadcast hosts go straight to cached proxy
    if (PROXY_REQUIRED_HOST_RE.test(u.hostname)) return true;
    // Standard HTTPS CDNs (Daion, Amagi, Pluto, CloudFront, Akamai, Vimeo, Google Storage, etc.) load direct
    return false;
  } catch {
    return false;
  }
}

const warmedStreams = new Map<string, number>();

/** Pre-warm proxy manifest cache / DNS+TLS on pointerdown or focus before player opens */
export function prewarmStreamUrl(sourceUrl?: string | null, referer?: string): void {
  if (!sourceUrl || typeof window === "undefined") return;
  if (/youtube\.com|youtu\.be/i.test(sourceUrl)) return;
  const target = proxiedStreamUrl(sourceUrl, referer);
  if (!target.startsWith("/api/public/stream-proxy")) return;
  const now = Date.now();
  const prev = warmedStreams.get(target) || 0;
  if (now - prev < 15_000) return;
  warmedStreams.set(target, now);
  if (warmedStreams.size > 100) {
    const firstKey = warmedStreams.keys().next().value;
    if (firstKey) warmedStreams.delete(firstKey);
  }
  fetch(target, { method: "GET", keepalive: true }).catch(() => {});
}

export function isTGTVBroadcastMedia(media: {
  id?: string;
  channelId?: string;
  poster?: string;
}): boolean {
  return Boolean(
    media.channelId ||
      media.id?.startsWith("tgtv-") ||
      media.poster?.includes("tgtv-logos")
  );
}

export function shouldShowTGTVWatermark(media: {
  id?: string;
  channelId?: string;
  poster?: string;
  isLive?: boolean;
  genre?: string;
}): boolean {
  if (media.isLive || media.genre === "Canlı TV") {
    return isTGTVBroadcastMedia(media);
  }
  return true;
}

export function computeLiveOffsetSeconds(
  elapsedSeconds: number,
  mediaDurationSeconds?: number | null
): number {
  const raw = Math.max(0, Math.floor(elapsedSeconds || 0));
  if (!mediaDurationSeconds || !Number.isFinite(mediaDurationSeconds) || mediaDurationSeconds <= 30) {
    return raw;
  }
  const dur = Math.floor(mediaDurationSeconds);
  return raw >= dur ? raw % dur : raw;
}

