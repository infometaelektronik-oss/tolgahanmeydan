import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Readable } from "node:stream";
import { validatePublicHttpUrl } from "./url-security.server.ts";

const insecurePublicHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
  maxSockets: 64,
});

const securePublicHttpsAgent = new https.Agent({
  rejectUnauthorized: true,
  keepAlive: true,
  maxSockets: 64,
});

const publicHttpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 64,
});

export function isRawIpPublicUrl(url: URL): boolean {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return net.isIP(host) !== 0;
}

function isTlsError(err: unknown): boolean {
  const anyErr = err as any;
  const code = String(anyErr?.code || anyErr?.cause?.code || "");
  const msg = String(anyErr?.message || anyErr?.cause?.message || "").toLowerCase();
  return (
    code.includes("CERT") ||
    code.includes("TLS") ||
    code.includes("SSL") ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    code === "ERR_TLS_CERT_ALTNAME_INVALID" ||
    msg.includes("certificate") ||
    msg.includes("self signed") ||
    msg.includes("tls") ||
    msg.includes("ssl")
  );
}

function nodeHttpRequest(
  targetUrl: URL,
  options: {
    method: string;
    headers: Record<string, string>;
    signal?: AbortSignal;
    timeoutMs: number;
    allowInsecureTls: boolean;
  },
): Promise<{ status: number; statusText: string; headers: Headers; bodyStream: ReadableStream<Uint8Array> | null }> {
  return new Promise((resolve, reject) => {
    const isHttps = targetUrl.protocol === "https:";
    const mod = isHttps ? https : http;
    const req = mod.request(
      targetUrl,
      {
        method: options.method,
        headers: options.headers,
        agent: isHttps ? (options.allowInsecureTls ? insecurePublicHttpsAgent : securePublicHttpsAgent) : publicHttpAgent,
        rejectUnauthorized: isHttps ? !options.allowInsecureTls : undefined,
        timeout: options.timeoutMs,
      },
      (res) => {
        const hdrs = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (Array.isArray(v)) {
            v.forEach((item) => hdrs.append(k, item));
          } else if (typeof v === "string") {
            hdrs.set(k, v);
          }
        }
        const stream =
          options.method === "HEAD" ? null : (Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>);
        resolve({
          status: res.statusCode || 200,
          statusText: res.statusMessage || "OK",
          headers: hdrs,
          bodyStream: stream,
        });
      },
    );

    const onAbort = () => {
      req.destroy(new Error("Request aborted"));
    };

    if (options.signal) {
      if (options.signal.aborted) {
        req.destroy(new Error("Request aborted"));
        return reject(new Error("Request aborted"));
      }
      options.signal.addEventListener("abort", onAbort, { once: true });
    }

    req.on("timeout", () => {
      req.destroy(new Error("Upstream timeout"));
    });

    req.on("error", (err) => {
      if (options.signal) options.signal.removeEventListener("abort", onAbort);
      reject(err);
    });

    req.on("close", () => {
      if (options.signal) options.signal.removeEventListener("abort", onAbort);
    });

    req.end();
  });
}

/**
 * Fetches a validated public HTTP/HTTPS URL with redirect SSRF validation
 * and scoped TLS tolerance for public raw-IP HTTPS endpoints.
 */
export async function fetchUpstreamWithTlsFallback(
  targetUrl: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    timeoutMs?: number;
    maxRedirects?: number;
  } = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 25_000;
  const maxRedirects = options.maxRedirects ?? 5;
  const method = (options.method || "GET").toUpperCase();
  const baseHeaders = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "*/*",
    ...(options.headers || {}),
  };

  let currentUrl = validatePublicHttpUrl(targetUrl);

  const isTransientErr = (err: unknown): boolean => {
    const anyErr = err as any;
    const code = String(anyErr?.code || anyErr?.cause?.code || "");
    if (code === "ECONNREFUSED" || code === "ENOTFOUND") return false;
    const msg = String(anyErr?.message || anyErr?.cause?.message || "").toLowerCase();
    return (
      code === "ECONNRESET" ||
      code === "ETIMEDOUT" ||
      code === "EPIPE" ||
      msg.includes("upstream timeout") ||
      msg.includes("socket hang up") ||
      msg.includes("econnreset")
    );
  };

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const rawIpHttps = currentUrl.protocol === "https:" && isRawIpPublicUrl(currentUrl);
    const maxAttempts = method === "GET" || method === "HEAD" ? 2 : 1;
    let responseLike: {
      status: number;
      statusText: string;
      headers: Headers;
      bodyStream: ReadableStream<Uint8Array> | null;
    } | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (rawIpHttps) {
          responseLike = await nodeHttpRequest(currentUrl, {
            method,
            headers: baseHeaders,
            signal: options.signal,
            timeoutMs,
            allowInsecureTls: true,
          });
        } else {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            timer.unref?.();
            const onOuterAbort = () => controller.abort();
            options.signal?.addEventListener("abort", onOuterAbort, { once: true });
            try {
              const resp = await fetch(currentUrl.toString(), {
                method,
                headers: baseHeaders,
                redirect: "manual",
                signal: controller.signal,
              });
              responseLike = {
                status: resp.status,
                statusText: resp.statusText,
                headers: resp.headers,
                bodyStream: resp.body,
              };
            } finally {
              clearTimeout(timer);
              options.signal?.removeEventListener("abort", onOuterAbort);
            }
          } catch (err) {
            if (currentUrl.protocol === "https:" && isTlsError(err)) {
              responseLike = await nodeHttpRequest(currentUrl, {
                method,
                headers: baseHeaders,
                signal: options.signal,
                timeoutMs,
                allowInsecureTls: true,
              });
            } else {
              throw err;
            }
          }
        }
        break;
      } catch (err) {
        if (options.signal?.aborted || attempt >= maxAttempts || !isTransientErr(err)) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 100 * attempt));
      }
    }

    if (!responseLike) {
      throw new Error("Yayın kaynağına bağlanılamadı.");
    }

    if ([301, 302, 303, 307, 308].includes(responseLike.status)) {
      const loc = responseLike.headers.get("location");
      if (!loc) {
        const resp = new Response(responseLike.bodyStream, {
          status: responseLike.status,
          statusText: responseLike.statusText,
          headers: responseLike.headers,
        });
        (resp as any).__finalUrl = currentUrl.toString();
        return resp;
      }
      responseLike.bodyStream?.cancel().catch(() => {});
      const resolvedNext = new URL(loc, currentUrl).toString();
      currentUrl = validatePublicHttpUrl(resolvedNext);
      continue;
    }

    const finalResp = new Response(responseLike.bodyStream, {
      status: responseLike.status,
      statusText: responseLike.statusText,
      headers: responseLike.headers,
    });
    (finalResp as any).__finalUrl = currentUrl.toString();
    return finalResp;
  }

  throw new Error("Çok fazla yönlendirme (redirect) tespit edildi.");
}
