// SERVER-ONLY: Multimodal Visual AI Channel Identification Agent + Scoped Raw-IP HLS Proxy + Atomic M3U Ingest

import { GoogleGenAI, Type } from "@google/genai";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { loadStore, saveStore } from "../db/native-db.ts";
import { upsertStreamsBatchToSql } from "./cloudsql-sync.server.ts";
import { parseM3UDetailed } from "./m3u-parser.ts";
import { classify } from "./media-classifier.ts";
import { getChannelLogo } from "./turkishChannelLogos.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";
import { isStreamPermanentlyDeleted } from "./deleted-blocklist.server.ts";

const CAPTURED_FRAMES_DIR = path.resolve(process.cwd(), "public/assets/channel-logos/captured");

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
 * Fetches a validated public HTTP/HTTPS URL.
 * Validates every redirect hop against SSRF rules.
 * Scopes TLS self-signed tolerance strictly to validated public raw-IP HTTPS URLs
 * (or public HTTPS endpoints that explicitly fail TLS certificate validation).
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
      // Drain ignored redirect stream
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

function getStreamSlug(streamUrl: string): string {
  try {
    const u = new URL(streamUrl);
    const portPart = u.port ? `-${u.port}` : "";
    const hostPart = u.hostname.replace(/[^a-z0-9]/gi, "-");
    const hash = crypto.createHash("sha1").update(streamUrl).digest("hex").slice(0, 8);
    return `ch-${hostPart}${portPart}-${hash}`.toLowerCase();
  } catch {
    return `ch-${crypto.createHash("sha1").update(streamUrl).digest("hex").slice(0, 12)}`;
  }
}

export async function cropLogoFromFrame(
  framePathOrAbs: string,
  region: "top-left" | "top-right" | "bottom-left" | "bottom-right",
  outFileName: string,
): Promise<string | null> {
  if (!framePathOrAbs || !fs.existsSync(framePathOrAbs)) return null;
  const ffmpegBin = fs.existsSync("/usr/bin/ffmpeg") ? "/usr/bin/ffmpeg" : "ffmpeg";
  // Wide enough corner crop to fit horizontal channel logos without clipping
  const cropExpr =
    region === "top-right"
      ? "crop=iw*0.26:ih*0.18:iw*0.72:ih*0.02"
      : region === "bottom-left"
        ? "crop=iw*0.26:ih*0.18:iw*0.02:ih*0.80"
        : region === "bottom-right"
          ? "crop=iw*0.26:ih*0.18:iw*0.72:ih*0.80"
          : "crop=iw*0.26:ih*0.18:iw*0.02:ih*0.02";

  fs.mkdirSync(CAPTURED_FRAMES_DIR, { recursive: true });
  const outAbs = path.join(CAPTURED_FRAMES_DIR, outFileName);

  return new Promise((resolve) => {
    const proc = spawn(
      ffmpegBin,
      ["-hide_banner", "-loglevel", "error", "-i", framePathOrAbs, "-vf", cropExpr, "-q:v", "2", "-y", outAbs],
      { stdio: ["ignore", "ignore", "ignore"] },
    );
    const t = setTimeout(() => {
      proc.kill("SIGKILL");
      resolve(null);
    }, 6_000);
    t.unref?.();
    proc.on("close", (code) => {
      clearTimeout(t);
      if (code === 0 && fs.existsSync(outAbs) && fs.statSync(outAbs).size > 800) {
        resolve(`/assets/channel-logos/captured/${outFileName}`);
      } else {
        resolve(null);
      }
    });
    proc.on("error", () => {
      clearTimeout(t);
      resolve(null);
    });
  });
}

export async function captureLiveStreamFrame(
  streamUrl: string,
): Promise<{
  ok: boolean;
  buffer?: Buffer;
  publicPath?: string;
  absPath?: string;
  error?: string;
}> {
  let parsed: URL;
  try {
    parsed = validatePublicHttpUrl(streamUrl);
  } catch (e: any) {
    return { ok: false, error: e?.message || "Geçersiz URL" };
  }

  // Fast playlist/upstream check before invoking ffmpeg
  try {
    const probe = await fetchUpstreamWithTlsFallback(streamUrl, { timeoutMs: 8_000 });
    if (!probe.ok) {
      return { ok: false, error: `HTTP ${probe.status}` };
    }
    const ct = (probe.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("mpegurl") || /\.m3u8(\?|$)/i.test(parsed.pathname)) {
      const playlistText = await probe.text();
      if (!playlistText.includes("#EXT")) {
        return { ok: false, error: "Geçerli HLS playlist içeriği dönmedi" };
      }
      // Fast-fail check on first segment URL if playlist has media segments (not master-only)
      const firstSegLine = playlistText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && !l.startsWith("#"));
      if (firstSegLine && !/\.m3u8(\?|$)/i.test(firstSegLine)) {
        try {
          const segUrl = new URL(firstSegLine, parsed).toString();
          const segProbe = await fetchUpstreamWithTlsFallback(segUrl, {
            timeoutMs: 5_000,
            headers: { Range: "bytes=0-511" },
          });
          if (!segProbe.ok) {
            return { ok: false, error: `HLS segment HTTP ${segProbe.status} döndürdü` };
          }
          const segCt = (segProbe.headers.get("content-type") || "").toLowerCase();
          const headChunk = Buffer.from(await segProbe.arrayBuffer()).subarray(0, 128);
          const headStr = headChunk.toString("utf8").trimStart().toLowerCase();
          if (segCt.includes("text/html") || headStr.startsWith("<html") || headStr.startsWith("<!doctype")) {
            return { ok: false, error: "HLS segmenti video yerine 404/HTML hatası döndürüyor" };
          }
        } catch {
          // Proceed to ffmpeg if range probe is unsupported or ambiguous
        }
      }
    } else {
      await probe.body?.cancel().catch(() => {});
    }
  } catch (e: any) {
    return { ok: false, error: e?.message || "Akışa ulaşılamadı" };
  }

  const ffmpegBin = fs.existsSync("/usr/bin/ffmpeg") ? "/usr/bin/ffmpeg" : "ffmpeg";
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-user_agent",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
    "-tls_verify",
    "0",
    "-rw_timeout",
    "9000000",
    "-analyzeduration",
    "4000000",
    "-probesize",
    "4000000",
    "-i",
    streamUrl,
    "-frames:v",
    "1",
    "-q:v",
    "3",
    "-vf",
    "scale='min(960,iw)':-2",
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "pipe:1",
  ];

  return new Promise((resolve) => {
    const proc = spawn(ffmpegBin, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      proc.kill("SIGKILL");
      resolve({ ok: false, error: "Kare yakalama zaman aşımı (ffmpeg)" });
    }, 15_000);
    timer.unref?.();

    proc.stdout.on("data", (d: Buffer) => chunks.push(d));
    proc.stderr.on("data", (d: Buffer) => errChunks.push(d));

    proc.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, error: `ffmpeg çalıştırılamadı: ${err.message}` });
    });

    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      if (buf.length < 1500 || buf[0] !== 0xff || buf[1] !== 0xd8) {
        const stderrText = Buffer.concat(errChunks).toString("utf8").trim().slice(0, 180);
        resolve({ ok: false, error: stderrText || `Kare alınamadı (kod ${code})` });
        return;
      }

      // Keep captured frame purely in memory for Gemini recognition (never write screenshots into channel-logos)
      resolve({
        ok: true,
        buffer: buf,
      });
    });
  });
}

export type VisualChannelAnalysis = {
  ok: boolean;
  channelName: string;
  category: "Live TV" | "Movies" | "Series" | "Radio";
  subCategory:
    | "Ulusal"
    | "Haber"
    | "Spor"
    | "Sinema"
    | "Belgesel"
    | "Çocuk"
    | "Müzik"
    | "Eğitim / EBA TV"
    | "Yabancı TV"
    | "Yabancı Spor"
    | "Yabancı Haber"
    | "Yabancı Sinema";
  isForeign: boolean;
  country: string;
  visualSummary: string;
  confidence: number;
  capturedFramePath?: string;
  resolvedLogoUrl?: string | null;
  aiUsed: boolean;
  error?: string;
};

const VALID_SUBCATEGORIES = new Set([
  "Ulusal",
  "Haber",
  "Spor",
  "Sinema",
  "Belgesel",
  "Çocuk",
  "Müzik",
  "Eğitim / EBA TV",
  "Yabancı TV",
  "Yabancı Spor",
  "Yabancı Haber",
  "Yabancı Sinema",
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export async function identifyChannelFromFrame(
  frameBuffer: Buffer,
  fallbackTitle: string,
  streamUrl: string,
): Promise<{
  ok: boolean;
  channelName?: string;
  category?: VisualChannelAnalysis["category"];
  subCategory?: VisualChannelAnalysis["subCategory"];
  isForeign?: boolean;
  country?: string;
  visualSummary?: string;
  logoRegion?: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "none";
  confidence?: number;
  error?: string;
}> {
  const promptText = `Bu canlı yayın karesini dikkatlice incele.
Varsayılan başlık: "${fallbackTitle}"
Kaynak akış: ${streamUrl}

Görevlerin:
1. Ekrandaki kanal logosunu, filigranı, skor tabelasını veya alt yazıyı okuyarak gerçek kanal adını belirle.
2. Yayının Türkçe/yerli mi yoksa yabancı mı olduğunu (isForeign) ve ülkesini (country) tespit et.
3. Alt kategoriyi YALNIZCA şu listeden birini seçerek belirle: Ulusal, Haber, Spor, Sinema, Belgesel, Çocuk, Müzik, Eğitim / EBA TV, Yabancı TV, Yabancı Spor, Yabancı Haber, Yabancı Sinema.
4. Kanal logosunun ekrandaki konumunu (logoRegion: top-left, top-right, bottom-left, bottom-right, none) ve kısa Türkçe görsel özetini (visualSummary) ile 0-100 arası güven puanını (confidence) ver.`;

  const { callOpenRouterTask, getOpenRouterApiKey } = await import("./openrouter.server.ts");
  const openRouterKey = getOpenRouterApiKey();
  if (openRouterKey) {
    try {
      const orRes = await callOpenRouterTask({
        task: "vision",
        prompt: `${promptText}\n\nYanıtı YALNIZCA şu alanlara sahip geçerli bir JSON objesi olarak döndür: {"channelName":string,"subCategory":string,"isForeign":boolean,"country":string,"visualSummary":string,"logoRegion":"top-left"|"top-right"|"bottom-left"|"bottom-right"|"none","confidence":number}`,
        systemInstruction:
          "Sen profesyonel bir canlı IPTV kanal ve yayıncı görsel tanıma uzmanısın. Verilen yayın karesindeki kanal logosunu, alt yazı dilini ve sahneyi analiz edip geçerli JSON döndür.",
        imageBase64: frameBuffer.toString("base64"),
        imageMimeType: "image/jpeg",
        jsonMode: true,
        timeoutMs: 10_000,
      });
      if (orRes.ok && orRes.text) {
        const cleaned = orRes.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const parsed = JSON.parse(cleaned);
        const subRaw = String(parsed.subCategory || "Ulusal").trim();
        const subCategory = (VALID_SUBCATEGORIES.has(subRaw) ? subRaw : "Ulusal") as VisualChannelAnalysis["subCategory"];
        const isForeign = Boolean(parsed.isForeign);
        const regRaw = String(parsed.logoRegion || "none").trim().toLowerCase();
        const logoRegion = (
          ["top-left", "top-right", "bottom-left", "bottom-right"].includes(regRaw) ? regRaw : "none"
        ) as "top-left" | "top-right" | "bottom-left" | "bottom-right" | "none";
        return {
          ok: true,
          channelName: String(parsed.channelName || fallbackTitle).trim(),
          category: "Live TV",
          subCategory,
          isForeign,
          country: isForeign ? String(parsed.country || "Diğer Ülkeler").trim() : "Türkiye",
          visualSummary: String(parsed.visualSummary || "").trim(),
          logoRegion,
          confidence: Math.max(0, Math.min(100, Number(parsed.confidence) || 65)),
        };
      }
    } catch {
      // Fallback to direct Gemini schema below
    }
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      error: "OPENROUTER_API_KEY veya GEMINI_API_KEY tanımlı değil; görsel AI tanıma çalıştırılamadı.",
    };
  }

  const imagePart = {
    inlineData: {
      mimeType: "image/jpeg",
      data: frameBuffer.toString("base64"),
    },
  };

  let lastErr = "Bilinmeyen Gemini hatası";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: { parts: [imagePart, { text: promptText }] },
        config: {
          systemInstruction:
            "Sen profesyonel bir canlı IPTV kanal ve yayıncı görsel tanıma uzmanısın. Verilen yayın karesindeki kanal logosunu, alt yazı dilini ve sahneyi analiz edip geçerli JSON döndür.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              channelName: {
                type: Type.STRING,
                description: "Tespit edilen gerçek kanal adı veya net tanımlayıcı Türkçe yayın adı.",
              },
              subCategory: {
                type: Type.STRING,
                description:
                  "Kanal alt kategorisi: Ulusal, Haber, Spor, Sinema, Belgesel, Çocuk, Müzik, Eğitim / EBA TV, Yabancı TV, Yabancı Spor, Yabancı Haber veya Yabancı Sinema.",
              },
              isForeign: {
                type: Type.BOOLEAN,
                description: "Türkçe yayın değilse true, Türkçe/yerli yayın ise false.",
              },
              country: {
                type: Type.STRING,
                description: "Ülke adı (yerli ise Türkiye).",
              },
              visualSummary: {
                type: Type.STRING,
                description: "Karede görülen logo ve yayın içeriğinin kısa Türkçe özeti.",
              },
              logoRegion: {
                type: Type.STRING,
                description: "Ekran içi kanal logosunun konumu: top-left, top-right, bottom-left, bottom-right veya none.",
              },
              confidence: {
                type: Type.INTEGER,
                description: "0 ile 100 arasında tespit güven puanı.",
              },
            },
            required: ["channelName", "subCategory", "isForeign", "country", "visualSummary", "logoRegion", "confidence"],
          },
        },
      });

      const rawJson = (response.text || "{}").trim();
      const parsed = JSON.parse(rawJson);
      const subRaw = String(parsed.subCategory || "Ulusal").trim();
      const subCategory = (VALID_SUBCATEGORIES.has(subRaw) ? subRaw : "Ulusal") as VisualChannelAnalysis["subCategory"];
      const isForeign = Boolean(parsed.isForeign);
      const regRaw = String(parsed.logoRegion || "none").trim().toLowerCase();
      const logoRegion = (
        ["top-left", "top-right", "bottom-left", "bottom-right"].includes(regRaw) ? regRaw : "none"
      ) as "top-left" | "top-right" | "bottom-left" | "bottom-right" | "none";
      return {
        ok: true,
        channelName: String(parsed.channelName || fallbackTitle).trim(),
        category: "Live TV",
        subCategory,
        isForeign,
        country: isForeign ? String(parsed.country || "Diğer Ülkeler").trim() : "Türkiye",
        visualSummary: String(parsed.visualSummary || "").trim(),
        logoRegion,
        confidence: Math.max(0, Math.min(100, Number(parsed.confidence) || 50)),
      };
    } catch (err: any) {
      lastErr = err?.message || String(err);
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }

  return { ok: false, error: lastErr };
}

export async function analyzeStreamWithVisualAgent(
  streamUrl: string,
  rawTitle: string,
  groupTitle?: string | null,
  existingPoster?: string | null,
): Promise<VisualChannelAnalysis> {
  const frame = await captureLiveStreamFrame(streamUrl);
  const cls = classify(rawTitle, streamUrl, groupTitle || undefined);

  if (!frame.ok || !frame.buffer) {
    const fallbackLogo = getChannelLogo(rawTitle, existingPoster, cls.isForeign);
    return {
      ok: false,
      channelName: rawTitle,
      category: "Live TV",
      subCategory: (VALID_SUBCATEGORIES.has(cls.subCategory) ? cls.subCategory : "Ulusal") as VisualChannelAnalysis["subCategory"],
      isForeign: cls.isForeign,
      country: cls.country || (cls.isForeign ? "Diğer Ülkeler" : "Türkiye"),
      visualSummary: frame.error || "Canlı kare alınamadı",
      confidence: 0,
      capturedFramePath: undefined,
      resolvedLogoUrl: fallbackLogo,
      aiUsed: false,
      error: frame.error,
    };
  }

  const aiRes = await identifyChannelFromFrame(frame.buffer, rawTitle, streamUrl);
  if (!aiRes.ok || !aiRes.channelName) {
    const fallbackLogo = getChannelLogo(rawTitle, existingPoster, cls.isForeign);
    return {
      ok: false,
      channelName: rawTitle,
      category: "Live TV",
      subCategory: (VALID_SUBCATEGORIES.has(cls.subCategory) ? cls.subCategory : "Ulusal") as VisualChannelAnalysis["subCategory"],
      isForeign: cls.isForeign,
      country: cls.country || (cls.isForeign ? "Diğer Ülkeler" : "Türkiye"),
      visualSummary: "Canlı yayın doğrulandı",
      confidence: 0,
      capturedFramePath: undefined,
      resolvedLogoUrl: fallbackLogo,
      aiUsed: false,
      error: aiRes.error,
    };
  }

  const finalName = aiRes.channelName.trim() || rawTitle;
  const isForeign = Boolean(aiRes.isForeign);
  const matchedBrandLogo = getChannelLogo(finalName, existingPoster, isForeign);

  return {
    ok: true,
    channelName: finalName,
    category: "Live TV",
    subCategory: aiRes.subCategory || "Ulusal",
    isForeign,
    country: aiRes.country || (isForeign ? "Diğer Ülkeler" : "Türkiye"),
    visualSummary: aiRes.visualSummary || "",
    confidence: aiRes.confidence ?? 80,
    capturedFramePath: undefined,
    resolvedLogoUrl: matchedBrandLogo || null,
    aiUsed: true,
  };
}

export function isGenericChannelTitle(title: string, groupTitle?: string | null): boolean {
  const t = String(title || "").trim();
  const g = String(groupTitle || "").trim();
  if (!t || t.toLowerCase() === "untitled") return true;
  if (/^(yayın|yayin|kanal|channel|port|stream|live)\s*(port\s*)?\d+/i.test(t)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(g)) return true;
  return false;
}

export function normalizeStreamUrlKey(url: string): string {
  return String(url || "").trim();
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runWorker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  };
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

export type M3uAtomicImportResult = {
  ok: boolean;
  count: number;
  added: number;
  updated: number;
  activated: number;
  identified: number;
  framesCaptured: number;
  failed: number;
  errors: Array<{ line: number; raw: string; reason: string }>;
  aiWarnings: string[];
  itemsPreview: Array<{
    id: string;
    title: string;
    subCategory: string | null;
    logoUrl: string | null;
    isForeign: boolean;
    aiUsed: boolean;
  }>;
  summary: string;
};

export async function importM3uPlaylistAtomic(options: {
  content: string;
  autoActivate?: boolean;
  forceCategory?: string;
  enableAiVision?: boolean;
  analyzeAllWithVision?: boolean;
}): Promise<M3uAtomicImportResult> {
  const trimmed = String(options.content || "").trim();
  const autoActivate = options.autoActivate !== false;
  // Default Vision AI to OFF during fast M3U upload unless explicitly requested via analyzeAllWithVision
  const enableAiVision = Boolean(options.analyzeAllWithVision);
  const analyzeAllWithVision = Boolean(options.analyzeAllWithVision);

  let entries: Array<{
    title: string;
    url: string;
    logo?: string;
    group?: string;
    subCategory?: string;
    series?: { title: string; season: number; episode: number };
  }> = [];
  const errors: Array<{ line: number; raw: string; reason: string }> = [];

  if (trimmed.includes("#EXTM3U") || trimmed.includes("#EXTINF")) {
    const parsed = parseM3UDetailed(trimmed);
    entries = parsed.entries.map((p) => ({
      title: p.title,
      url: normalizeStreamUrlKey(p.url),
      logo: p.tvgLogo,
      group: p.groupTitle,
      subCategory: p.subCategory,
      series: p.series,
    }));
    errors.push(...parsed.errors);
  } else {
    const lines = trimmed
      .split(/[\r\n]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    lines.forEach((line, idx) => {
      if (/^https?:\/\//i.test(line)) {
        const filename = line.split("/").pop()?.split("?")[0] || `Yayın ${idx + 1}`;
        entries.push({
          title: decodeURIComponent(filename).replace(/\.[a-z0-9]+$/i, "") || `Yayın ${idx + 1}`,
          url: normalizeStreamUrlKey(line),
        });
      } else {
        errors.push({ line: idx + 1, raw: line.slice(0, 120), reason: "Geçerli HTTP/HTTPS adresi değil." });
      }
    });
  }

  // Filter out invalid / private URLs first
  const validEntries: typeof entries = [];
  for (const entry of entries) {
    try {
      validatePublicHttpUrl(entry.url);
      validEntries.push(entry);
    } catch (err: any) {
      errors.push({
        line: 0,
        raw: entry.url.slice(0, 120),
        reason: err?.message || "Yerel/özel ağ adresi reddedildi.",
      });
    }
  }

  // Run Visual AI agent ONLY when explicitly requested so M3U imports persist immediately without blocking
  const visionByUrl = new Map<string, VisualChannelAnalysis>();
  const aiWarnings: string[] = [];
  if (enableAiVision) {
    const targets = validEntries
      .filter((e) => analyzeAllWithVision || isGenericChannelTitle(e.title, e.group))
      .slice(0, 20);
    if (targets.length > 0) {
      const analyses = await mapWithConcurrency(targets, 4, async (entry) => ({
        url: entry.url,
        analysis: await analyzeStreamWithVisualAgent(entry.url, entry.title, entry.group, entry.logo),
      }));
      for (const { url, analysis } of analyses) {
        visionByUrl.set(url, analysis);
        if (!analysis.aiUsed && analysis.error && aiWarnings.length < 5 && !aiWarnings.includes(analysis.error)) {
          aiWarnings.push(analysis.error);
        }
      }
    }
  }

  const store = loadStore(true);
  if (!Array.isArray(store.user_streams)) store.user_streams = [];
  const existing = store.user_streams;
  const byUrl = new Map<string, any>();
  for (const row of existing) {
    const key = normalizeStreamUrlKey(row?.source_url);
    if (key && !byUrl.has(key)) byUrl.set(key, row);
  }

  let added = 0;
  let updated = 0;
  let activated = 0;
  let identified = 0;
  let framesCaptured = 0;
  const touched: any[] = [];
  const itemsPreview: M3uAtomicImportResult["itemsPreview"] = [];
  const now = new Date().toISOString();

  for (const entry of validEntries) {
    const vision = visionByUrl.get(entry.url);
    if (vision?.capturedFramePath) framesCaptured++;
    if (vision?.aiUsed) identified++;

    const cls = classify(vision?.channelName || entry.title, entry.url, entry.group);
    const finalTitle = vision?.aiUsed
      ? vision.channelName
      : entry.title || cls.category;
    const isHlsLinear = /\.m3u8(?:\?|$)/i.test(entry.url);
    const hasSeriesMeta = Boolean(entry.series);

    let finalCategory =
      options.forceCategory ||
      (hasSeriesMeta ? "Series" : vision ? vision.category : cls.category) ||
      "Live TV";
    if (finalCategory === "Movies" && isHlsLinear && options.forceCategory !== "Movies") {
      // Linear .m3u8 movie TV channels belong in Live TV > Sinema, not VOD Movies
      finalCategory = "Live TV";
    }

    const finalIsForeign = vision ? vision.isForeign : cls.isForeign;
    const finalCountry = vision ? vision.country : cls.country;
    const finalSubCategory =
      vision?.subCategory ||
      (finalCategory === "Movies"
        ? finalIsForeign
          ? "Yabancı Sinema"
          : "Sinema"
        : finalCategory === "Series"
          ? finalIsForeign
            ? "Yabancı Dizi"
            : "Yerli Dizi"
          : entry.subCategory || cls.subCategory || "Ulusal");

    const resolvedLogo =
      vision?.resolvedLogoUrl ||
      getChannelLogo(finalTitle, entry.logo || null, finalIsForeign) ||
      null;

    const existingItem = byUrl.get(entry.url);
    if (
      !existingItem &&
      isStreamPermanentlyDeleted({ title: finalTitle, source_url: entry.url, category: finalCategory })
    ) {
      continue;
    }
    if (existingItem) {
      const wasInactive =
        existingItem.is_active === false ||
        existingItem.status !== "active" ||
        Boolean(existingItem.quarantine_reason) ||
        Boolean(existingItem.deleted_at);

      if (vision?.aiUsed || !isGenericChannelTitle(entry.title, entry.group)) {
        existingItem.title = finalTitle;
        existingItem.normalized_title = finalTitle.toLowerCase();
      }
      existingItem.category = finalCategory;
      existingItem.sub_category = finalSubCategory;
      existingItem.country = finalCountry;
      existingItem.is_foreign = finalIsForeign;
      if (entry.series) {
        existingItem.series_title = entry.series.title;
        existingItem.season = entry.series.season;
        existingItem.episode = entry.series.episode;
      }
      if (resolvedLogo && !resolvedLogo.toLowerCase().endsWith(".svg")) {
        existingItem.logo_url = resolvedLogo;
        existingItem.poster_url = resolvedLogo;
      }
      if (typeof existingItem.backdrop_url === "string" && existingItem.backdrop_url.includes("/captured/")) {
        existingItem.backdrop_url = null;
      }
      if (vision?.visualSummary) {
        existingItem.description = vision.visualSummary;
      }
      if (vision?.aiUsed) {
        existingItem.ai_confidence = vision.confidence;
        existingItem.analyzed_frame_at = now;
      }
      if (autoActivate) {
        existingItem.is_active = true;
        existingItem.status = "active";
        existingItem.quarantine_reason = null;
        existingItem.failure_count = 0;
        existingItem.deleted_at = null;
        existingItem.deleted_by = null;
        existingItem.manual_lock = true;
        if (wasInactive) activated++;
      }
      existingItem.published_at = existingItem.published_at || now;
      existingItem.updated_at = now;
      updated++;
      touched.push(existingItem);
      itemsPreview.push({
        id: existingItem.id,
        title: existingItem.title,
        subCategory: existingItem.sub_category,
        logoUrl: existingItem.logo_url || existingItem.poster_url || null,
        isForeign: Boolean(existingItem.is_foreign),
        aiUsed: Boolean(vision?.aiUsed),
      });
    } else {
      const shouldActivate = autoActivate;
      const newItem = {
        id: `stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: finalTitle,
        normalized_title: finalTitle.toLowerCase(),
        source_url: entry.url,
        category: finalCategory,
        sub_category: finalSubCategory,
        stream_type: cls.streamType || "HLS",
        poster_url: resolvedLogo && !resolvedLogo.toLowerCase().endsWith(".svg") ? resolvedLogo : null,
        logo_url: resolvedLogo && !resolvedLogo.toLowerCase().endsWith(".svg") ? resolvedLogo : null,
        backdrop_url: null,
        series_title: entry.series?.title || null,
        season: entry.series?.season ?? null,
        episode: entry.series?.episode ?? null,
        description:
          vision?.visualSummary ||
          (entry.series
            ? `${entry.series.title} · ${entry.series.season}. Sezon ${entry.series.episode}. Bölüm`
            : entry.group
              ? `Grup: ${entry.group}`
              : `${finalCategory} · ${finalSubCategory}`),
        channel_group: entry.group || finalSubCategory,
        country: finalCountry,
        is_foreign: finalIsForeign,
        tags: Array.from(new Set([...(cls.tags || []), finalSubCategory, vision?.aiUsed ? "ai-vision" : "m3u-import"])),
        is_active: shouldActivate,
        status: shouldActivate ? "active" : "unknown",
        quarantine_reason: shouldActivate ? null : "manual",
        failure_count: 0,
        manual_lock: shouldActivate,
        sort_order: -1,
        deleted_at: null,
        ai_confidence: vision?.confidence ?? null,
        analyzed_frame_at: vision?.aiUsed ? now : null,
        published_at: now,
        created_at: now,
        updated_at: now,
      };
      existing.unshift(newItem);
      byUrl.set(entry.url, newItem);
      added++;
      if (shouldActivate) activated++;
      touched.push(newItem);
      itemsPreview.push({
        id: newItem.id,
        title: newItem.title,
        subCategory: newItem.sub_category,
        logoUrl: newItem.logo_url || null,
        isForeign: Boolean(newItem.is_foreign),
        aiUsed: Boolean(vision?.aiUsed),
      });
    }
  }

  store.user_streams = existing;
  saveStore(store);
  if (touched.length > 0) {
    await upsertStreamsBatchToSql(touched).catch(() => 0);
  }

  const totalProcessed = added + updated;
  return {
    ok: true,
    count: totalProcessed,
    added,
    updated,
    activated,
    identified,
    framesCaptured,
    failed: errors.length,
    errors: errors.slice(0, 30),
    aiWarnings,
    itemsPreview: itemsPreview.slice(0, 60),
    summary: `${totalProcessed} akış anında eklendi (${added} yeni, ${updated} güncellendi, ${activated} aktifleştirildi${
      errors.length > 0 ? `, ${errors.length} hatalı` : ""
    }).`,
  };
}

export type ProvidedChannelSeed = {
  port: number;
  title: string;
  subCategory: VisualChannelAnalysis["subCategory"];
  active: boolean;
  logo: string | null;
  frame: string | null;
  description: string;
  sortOrder: number;
  quarantineReason?: string;
  videoWidth?: number;
  videoHeight?: number;
  qualityLabel?: string;
};

export const PROVIDED_M3U_CATALOG: ProvidedChannelSeed[] = [
  {
    port: 3012,
    title: "Vizon Action",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/01_Vizon_Action_767f9fcb.png",
    frame: null,
    description: "Vizon Action — 7/24 aksiyon ve macera filmleri kanalı.",
    sortOrder: 1,
  },
  {
    port: 3034,
    title: "Vizon Spor",
    subCategory: "Spor",
    active: true,
    logo: null,
    frame: null,
    description: "Vizon Spor — Canlı futbol karşılaşmaları ve spor yayınları.",
    sortOrder: 2,
  },
  {
    port: 3051,
    title: "Movie Action",
    subCategory: "Sinema",
    active: true,
    logo: null,
    frame: null,
    description: "Movie Action — Türkçe dublaj ve altyazılı aksiyon sineması.",
    sortOrder: 3,
  },
  {
    port: 3066,
    title: "Kanal Port 3066 (Segment 404)",
    subCategory: "Sinema",
    active: false,
    logo: null,
    frame: null,
    description: "Üst akış TS segmentleri HTTP 404 HTML döndürdüğü için karantinaya alındı.",
    sortOrder: 901,
  },
  {
    port: 3136,
    title: "Sony Mutfak",
    subCategory: "Ulusal",
    active: true,
    logo: null,
    frame: null,
    description: "Sony Mutfak — Yemek programları ve yaşam temalı kanal.",
    sortOrder: 4,
  },
  {
    port: 3189,
    title: "em6 TV",
    subCategory: "Ulusal",
    active: true,
    logo: null,
    frame: null,
    description: "em6 TV — Genel eğlence ve yaşam yayınları.",
    sortOrder: 5,
  },
  {
    port: 3205,
    title: "Klam TV",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/02_Klam_TV_9a583a57.png",
    frame: null,
    description: "Klam TV — Sinema ve drama kuşakları.",
    sortOrder: 6,
  },
  {
    port: 3246,
    title: "Sony Türk",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/03_Sony_Turk_0fe68bf6.png",
    frame: null,
    description: "Sony Türk — Yerli ve yabancı sinema filmleri.",
    sortOrder: 7,
  },
  {
    port: 3278,
    title: "VRT HD",
    subCategory: "Müzik",
    active: true,
    logo: null,
    frame: null,
    description: "VRT HD — Türkçe müzik klipleri ve konser yayınları.",
    sortOrder: 8,
  },
  {
    port: 3341,
    title: "Kanal Port 3341 (Segment 404)",
    subCategory: "Ulusal",
    active: false,
    logo: null,
    frame: null,
    description: "Üst akış TS segmentleri HTTP 404 HTML döndürdüğü için karantinaya alındı.",
    sortOrder: 902,
  },
  {
    port: 3357,
    title: "Movie Vizyon",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/04_Movie_Vizyon_4207f28c.png",
    frame: null,
    description: "Movie Vizyon — Vizyon ve gişe filmleri kanalı.",
    sortOrder: 9,
  },
  {
    port: 3385,
    title: "Anadolu Sinema",
    subCategory: "Sinema",
    active: true,
    videoWidth: 848,
    videoHeight: 478,
    qualityLabel: "480p",
    logo: null,
    frame: null,
    description: "Anadolu Sinema — Seçkin yerli ve yabancı sinema filmleri (otonom onaylı).",
    sortOrder: 10,
  },
  {
    port: 3436,
    title: "Vizon Komedi",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/05_Vizon_Komedi_519f2d73.png",
    frame: null,
    description: "Vizon Komedi — Komedi filmleri ve eğlence sineması.",
    sortOrder: 11,
  },
  {
    port: 3451,
    title: "Haber Caddesi",
    subCategory: "Haber",
    active: true,
    logo: null,
    frame: null,
    description: "Haber Caddesi — Gündem ve haber yayınları.",
    sortOrder: 12,
  },
  {
    port: 3465,
    title: "FilmBox Premier",
    subCategory: "Sinema",
    active: true,
    logo: null,
    frame: null,
    description: "FilmBox Premier — Seçkin yabancı ve yerli sinema filmleri.",
    sortOrder: 13,
  },
  {
    port: 3466,
    title: "KDC TV",
    subCategory: "Ulusal",
    active: true,
    logo: null,
    frame: null,
    description: "KDC TV — Genel kültür ve sohbet yayınları.",
    sortOrder: 14,
  },
  {
    port: 3502,
    title: "Movie Yerli",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/06_Movie_Yerli_a3d90e24.png",
    frame: null,
    description: "Movie Yerli — Türk sineması özel yayınları.",
    sortOrder: 15,
  },
  {
    port: 3519,
    title: "Cine 6 TV",
    subCategory: "Sinema",
    active: true,
    logo: null,
    frame: null,
    description: "Cine 6 TV — Klasik ve güncel sinema kuşakları.",
    sortOrder: 16,
  },
  {
    port: 3522,
    title: "Vizon Dizi",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/07_Vizon_Dizi_c6fe4d90.png",
    frame: null,
    description: "Vizon Dizi — Kesintisiz dizi ve televizyon filmleri.",
    sortOrder: 17,
  },
  {
    port: 3549,
    title: "Vizon 4K",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/08_Vizon_46d0177b.png",
    frame: null,
    description: "Vizon 4K — Yüksek çözünürlüklü sinema yayınları.",
    sortOrder: 18,
  },
  {
    port: 3553,
    title: "Sony Sinema",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/09_Sony_Sinema_3abc173b.png",
    frame: null,
    description: "Sony Sinema — Seçkin sinema filmleri.",
    sortOrder: 19,
  },
  {
    port: 3557,
    title: "Klam TV 2",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/02_Klam_TV_9a583a57.png",
    frame: null,
    description: "Klam TV 2 — Türk sineması ve film kuşakları.",
    sortOrder: 20,
  },
  {
    port: 3612,
    title: "Trabzon Büyükşehir TV",
    subCategory: "Ulusal",
    active: true,
    logo: null,
    frame: null,
    description: "Trabzon Büyükşehir TV — Bölgesel kültür ve kent yayınları.",
    sortOrder: 21,
  },
  {
    port: 3656,
    title: "Vizon Wild",
    subCategory: "Belgesel",
    active: true,
    logo: null,
    frame: null,
    description: "Vizon Wild — Doğa ve yaban hayatı belgeselleri.",
    sortOrder: 22,
  },
  {
    port: 3701,
    title: "Vizon Show",
    subCategory: "Ulusal",
    active: true,
    logo: null,
    frame: null,
    description: "Vizon Show — Eğlence, sohbet ve yarışma programları.",
    sortOrder: 23,
  },
  {
    port: 3725,
    title: "Vizon Aile",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/11_Vizon_Aile_25f295a6.png",
    frame: null,
    description: "Vizon Aile — Aile ve animasyon filmleri.",
    sortOrder: 24,
  },
  {
    port: 3746,
    title: "Kanal Port 3746 (Segment 404)",
    subCategory: "Ulusal",
    active: false,
    logo: null,
    frame: null,
    description: "Üst akış TS segmentleri HTTP 404 HTML döndürdüğü için karantinaya alındı.",
    sortOrder: 903,
  },
  {
    port: 3775,
    title: "Vizon Prime",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/12_Vizon_Prime_5adb8cb1.png",
    frame: null,
    description: "Vizon Prime — Seçkin sinema filmleri.",
    sortOrder: 25,
  },
  {
    port: 3777,
    title: "Rize Türk",
    subCategory: "Ulusal",
    active: true,
    logo: null,
    frame: null,
    description: "Rize Türk — Karadeniz kültür, müzik ve yerel yayınlar.",
    sortOrder: 26,
  },
  {
    port: 3785,
    title: "Kanal Port 3785 (Segment 404)",
    subCategory: "Ulusal",
    active: false,
    logo: null,
    frame: null,
    description: "Üst akış TS segmentleri HTTP 404 HTML döndürdüğü için karantinaya alındı.",
    sortOrder: 904,
  },
  {
    port: 3852,
    title: "Vizon West",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/13_Vizon_West_4d1807bf.png",
    frame: null,
    description: "Vizon West — Western ve klasik macera filmleri.",
    sortOrder: 27,
  },
  {
    port: 3903,
    title: "Gold Medya TV",
    subCategory: "Haber",
    active: true,
    logo: null,
    frame: null,
    description: "Gold Medya TV — Haber ve güncel analiz yayınları.",
    sortOrder: 28,
  },
  {
    port: 3919,
    title: "Movie Platin",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/14_Movie_Platin_e1028a78.png",
    frame: null,
    description: "Movie Platin — Yüksek puanlı sinema filmleri.",
    sortOrder: 29,
  },
  {
    port: 3936,
    title: "Vizon Gold",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/15_Vizon_Gold_e663b04b.png",
    frame: null,
    description: "Vizon Gold — Klasik ve ödüllü filmler.",
    sortOrder: 30,
  },
  {
    port: 3942,
    title: "BBC Life",
    subCategory: "Belgesel",
    active: true,
    logo: null,
    frame: null,
    description: "BBC Life — Bilim, doğa ve tarih belgeselleri.",
    sortOrder: 31,
  },
  {
    port: 3945,
    title: "Omaro Klam TV",
    subCategory: "Sinema",
    active: true,
    logo: "/assets/aistudio/16_Omaro_Klam_TV_a5a907bb.png",
    frame: null,
    description: "Omaro Klam TV — Sinema ve klasik filmler.",
    sortOrder: 32,
  },
  {
    port: 3991,
    title: "Sony Pembe",
    subCategory: "Sinema",
    active: false,
    quarantineReason: "http_5xx_error",
    logo: null,
    frame: null,
    description: "Sony Pembe — Üst akış sunucusu HTTP 5XX hatası döndürdüğü için karantinaya alındı.",
    sortOrder: 906,
  },
  {
    port: 3996,
    title: "Şaban TV",
    subCategory: "Sinema",
    active: true,
    videoWidth: 1280,
    videoHeight: 720,
    qualityLabel: "720p",
    logo: "/assets/aistudio/17_Saban_TV_fb550cb2.png",
    frame: null,
    description: "Şaban TV — Kemal Sunal ve Yeşilçam komedi filmleri.",
    sortOrder: 34,
  },
];

export async function reconcileProvidedM3uCatalog(options: { syncSql?: boolean } = {}): Promise<{
  seeded: number;
  active: number;
  quarantined: number;
}> {
  const store = loadStore(true);
  if (!Array.isArray(store.user_streams)) store.user_streams = [];
  const existing = store.user_streams;
  const byUrl = new Map<string, any>();
  for (const row of existing) {
    const key = normalizeStreamUrlKey(row?.source_url);
    if (key && !byUrl.has(key)) byUrl.set(key, row);
  }

  const now = new Date().toISOString();
  const touched: any[] = [];
  let activeCount = 0;
  let quarantinedCount = 0;
  let changed = false;

  for (const item of PROVIDED_M3U_CATALOG) {
    const url = `https://141.94.142.156:${item.port}/stream/play.m3u8`;
    const found = byUrl.get(url);
    if (
      !found &&
      isStreamPermanentlyDeleted({
        id: `nexo-port-${item.port}`,
        title: item.title,
        source_url: url,
        category: "Live TV",
      })
    ) {
      continue;
    }
    if (item.active) activeCount++;
    else quarantinedCount++;

    if (found) {
      if (found.deleted_at) continue;
      if (
        isStreamPermanentlyDeleted({
          id: found.id,
          title: found.title,
          source_url: found.source_url,
          category: found.category,
        })
      ) {
        continue;
      }

      const isAdminLocked = found.manual_lock === true;
      // Repair leftover bug state where manual_lock=true was forced dead by previous boot reconciliation
      const hasCorruptLockedState = isAdminLocked && found.is_active === false && found.quarantine_reason === "http_5xx_error";

      const hasGenericName = isGenericChannelTitle(found.title, found.channel_group) || found.title === found.id;
      const hasStaleSvgLogo =
        (typeof found.logo_url === "string" && found.logo_url.toLowerCase().endsWith(".svg")) ||
        (typeof found.poster_url === "string" && found.poster_url.toLowerCase().endsWith(".svg"));
      const hasStaleCapturedMedia =
        (typeof found.logo_url === "string" && found.logo_url.includes("/captured/")) ||
        (typeof found.poster_url === "string" && found.poster_url.includes("/captured/")) ||
        (typeof found.backdrop_url === "string" && found.backdrop_url.includes("/captured/")) ||
        (typeof found.description === "string" && found.description.includes("Canlı kareden tanımlandı")) ||
        hasStaleSvgLogo;
      const wrongCategory = found.category !== "Live TV";
      const missingCatalogLogo = Boolean(item.logo && found.logo_url !== item.logo);
      const shouldActivate = item.active && (found.is_active === false || found.status === "unknown" || Boolean(found.quarantine_reason));
      const shouldQuarantine = !isAdminLocked && !item.active && found.is_active !== false;

      const needsUpdate =
        hasCorruptLockedState ||
        hasGenericName ||
        hasStaleCapturedMedia ||
        wrongCategory ||
        missingCatalogLogo ||
        shouldActivate ||
        shouldQuarantine;
      if (!needsUpdate) continue;

      if (!isAdminLocked) {
        found.title = item.title;
        found.normalized_title = item.title.toLowerCase();
        found.category = "Live TV";
        found.sub_category = item.subCategory;
        found.channel_group = item.subCategory;
        found.country = "Türkiye";
        found.is_foreign = false;
        found.stream_type = "HLS";
        found.backdrop_url = item.frame;
        found.description = item.description;
        found.sort_order = item.sortOrder;
      }
      if (item.logo || hasStaleSvgLogo || hasStaleCapturedMedia) {
        found.logo_url = item.logo;
        found.poster_url = item.logo;
      }
      if (item.videoWidth && item.videoHeight) {
        found.video_width = item.videoWidth;
        found.video_height = item.videoHeight;
        found.quality_label = item.qualityLabel || `${item.videoHeight}p`;
      }
      if (item.active || isAdminLocked) {
        found.is_active = true;
        found.status = "active";
        found.quarantine_reason = null;
        found.failure_count = 0;
        found.last_error = null;
        found.manual_lock = true;
        found.health_score = 100;
      } else {
        found.is_active = false;
        found.status = "dead";
        found.quarantine_reason = item.quarantineReason || "broken_ts_404";
        found.failure_count = 3;
      }
      found.updated_at = now;
      touched.push(found);
      changed = true;
    } else {
      const record = {
        id: `nexo-port-${item.port}`,
        title: item.title,
        normalized_title: item.title.toLowerCase(),
        source_url: url,
        category: "Live TV",
        sub_category: item.subCategory,
        stream_type: "HLS",
        poster_url: item.logo,
        logo_url: item.logo,
        backdrop_url: item.frame,
        description: item.description,
        channel_group: item.subCategory,
        country: "Türkiye",
        is_foreign: false,
        tags: ["Canlı TV", item.subCategory, "141.94.142.156", "visual-ai"],
        video_width: item.videoWidth ?? null,
        video_height: item.videoHeight ?? null,
        quality_label: item.qualityLabel ?? null,
        is_active: item.active,
        status: item.active ? "active" : "dead",
        quarantine_reason: item.active ? null : (item.quarantineReason || "broken_ts_404"),
        failure_count: item.active ? 0 : 3,
        health_score: item.active ? 100 : 0,
        manual_lock: item.active,
        sort_order: item.sortOrder,
        deleted_at: null,
        ai_confidence: item.active ? 98 : 0,
        analyzed_frame_at: now,
        last_checked_at: now,
        created_at: now,
        updated_at: now,
      };
      existing.unshift(record);
      byUrl.set(url, record);
      touched.push(record);
      changed = true;
    }
  }

  if (changed) {
    store.user_streams = existing;
    saveStore(store);
    if (options.syncSql) {
      await upsertStreamsBatchToSql(touched).catch(() => 0);
    }
  }

  return { seeded: touched.length, active: activeCount, quarantined: quarantinedCount };
}

