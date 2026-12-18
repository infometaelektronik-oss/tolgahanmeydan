import path from "node:path";

// SERVER-ONLY URL guard shared by scrapers, health checks and stream proxies.

const BLOCKED_HOST_RE = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|0\.|::1$|\[::1\]$|\[?::ffff:|fc00:|fd[0-9a-f]{2}:|fe80:|metadata\.google\.internal$|metadata$)/i;

function isBlockedIpv4(hostname: string): boolean {
  const clean = hostname.replace(/^\[?::ffff:/i, "").replace(/\]$/, "");
  const parts = clean.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

export function validatePublicHttpUrl(input: string): URL {
  const url = new URL(input);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Sadece http/https URL kabul edilir.");
  const host = url.hostname.toLowerCase();
  if (
    !host ||
    BLOCKED_HOST_RE.test(host) ||
    isBlockedIpv4(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    throw new Error("Güvenlik nedeniyle yerel/özel ağ adresleri engellendi.");
  }
  return url;
}

export async function safeFetchPublicUrl(
  input: string,
  init: RequestInit & { maxRedirects?: number; timeoutMs?: number } = {},
): Promise<Response> {
  const { maxRedirects = 5, timeoutMs = 10_000, ...rest } = init;
  let currentUrl = validatePublicHttpUrl(input).toString();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl, {
      ...rest,
      redirect: "manual",
      signal: rest.signal || AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return res;
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = validatePublicHttpUrl(nextUrl).toString();
      await res.body?.cancel?.().catch(() => {});
      continue;
    }
    return res;
  }
  throw new Error("Çok fazla yönlendirme (redirect) nedeniyle istek durduruldu.");
}

export function isPublicHttpUrl(input: string): boolean {
  try {
    validatePublicHttpUrl(input);
    return true;
  } catch {
    return false;
  }
}

export function verifyCronRequest(request: Request): Response | null {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const provided = request.headers.get("authorization") || request.headers.get("apikey") || "";
    if (provided !== cronSecret && !provided.includes(cronSecret)) {
      return new Response(JSON.stringify({ ok: false, error: "Unauthorized cron request" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }
  }
  return null;
}

const BLOCKED_ROOT_SEGMENTS = new Set([
  "data",
  "scripts",
  "packaging",
  "skills",
  "release-artifacts",
  "android-build",
  "logs",
  "tmp",
]);

const BLOCKED_EXACT_BASENAMES = new Set([
  "firebase-applet-config.json",
  "firebase-blueprint.json",
  "firestore.rules",
  "server.ts",
  "drizzle.config.ts",
  "vite.config.ts",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "metadata.json",
]);

const BLOCKED_EXTENSIONS_RE = /\.(?:server\.ts|server\.js|test\.ts|sql|sqlite|db|log|pem|key|p12|pfx|crt)$/i;

export function isBlockedSensitiveHttpPath(rawPath: string): boolean {
  let decoded = String(rawPath || "");
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    return true;
  }
  const clean = path.posix.normalize(decoded.replace(/\\/g, "/"));
  if (!clean || clean.includes("\0")) return true;

  const trimmed = clean.replace(/^\/+/, "");
  const withoutFsPrefix = trimmed.startsWith("@fs/")
    ? trimmed.slice(4)
    : trimmed;

  const segments = withoutFsPrefix.split("/").filter(Boolean);
  if (segments.length === 0) return false;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const lower = seg.toLowerCase();
    const isVitePrebundle = i === 1 && segments[0] === "node_modules" && lower === ".vite";
    if (lower.startsWith(".") && lower !== ".well-known" && !isVitePrebundle) return true;
    if (lower.includes("firebase-adminsdk") || lower.includes("service-account")) return true;
  }

  // Block workspace top-level sensitive folders (note: /src/data/* is allowed client data, root /data/* is blocked)
  const firstLower = segments[0].toLowerCase();
  if (BLOCKED_ROOT_SEGMENTS.has(firstLower)) return true;
  if (trimmed.startsWith("@fs/") && segments.includes("data") && !segments.includes("src")) return true;
  if (segments[0] === "src" && segments[1] === "db" && segments[2] !== "native-db.ts") return true;

  const baseLower = segments[segments.length - 1].toLowerCase();
  if (BLOCKED_EXACT_BASENAMES.has(baseLower)) return true;
  if (BLOCKED_EXTENSIONS_RE.test(baseLower)) return true;

  return false;
}

export function sanitizeHttpHeaderUrl(raw: unknown, originOnly = false): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.replace(/[\r\n\0\t]+/g, "").trim();
  if (!trimmed || trimmed.length > 512) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return originOnly ? parsed.origin : parsed.toString();
  } catch {
    return undefined;
  }
}


