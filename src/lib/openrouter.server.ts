// SERVER-ONLY: OpenRouter Flagship Multi-AI Task Orchestrator
// Distributes system workflows across specialized flagship models via OpenRouter,
// with seamless fallback across model tiers and Google Gemini API.
// Never exposes API keys to the browser.

import crypto from "node:crypto";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";

export type AiTaskDomain =
  | "quarantine"
  | "categorize"
  | "stream_health"
  | "vision"
  | "epg"
  | "dubbing"
  | "metadata"
  | "security_audit"
  | "executive_summary"
  | "assistant_ops";

export interface TaskRouteSpec {
  task: AiTaskDomain;
  label: string;
  description: string;
  primaryModel: string;
  fallbackModels: string[];
}

export const AI_TASK_ROUTING: Record<AiTaskDomain, TaskRouteSpec> = {
  quarantine: {
    task: "quarantine",
    label: "Karantina & Kurtarma Muhafızı",
    description: "Karantina kararları, geçici CDN hataları ve yanlış karantinayı önleme",
    primaryModel: "anthropic/claude-sonnet-4",
    fallbackModels: ["openai/gpt-4.1", "google/gemini-2.5-pro"],
  },
  categorize: {
    task: "categorize",
    label: "Katalog & Kategori Sınıflandırıcı",
    description: "Canlı TV / Film / Dizi / Eğitim / Belgesel ayrımı ve başlık temizleme",
    primaryModel: "openai/gpt-4.1",
    fallbackModels: ["anthropic/claude-sonnet-4", "google/gemini-2.5-flash"],
  },
  stream_health: {
    task: "stream_health",
    label: "Yayın Sağlığı & Yedek Kaynak Uzmanı",
    description: "HLS/MP4 akış sağlığı, alternatif kaynak seçimi ve Kanal Ajanı analizi",
    primaryModel: "google/gemini-2.5-pro",
    fallbackModels: ["openai/gpt-4.1", "anthropic/claude-sonnet-4"],
  },
  vision: {
    task: "vision",
    label: "Görsel Kare & Logo Tanıma Ajanı",
    description: "Canlı yayın karelerinden kanal logosu ve içerik tespiti",
    primaryModel: "google/gemini-2.5-pro",
    fallbackModels: ["openai/gpt-4.1", "anthropic/claude-sonnet-4"],
  },
  epg: {
    task: "epg",
    label: "EPG & Yayın Akışı Koordinatörü",
    description: "XMLTV yayın rehberi, TG TV 16 kanal slotları ve program akışı denetimi",
    primaryModel: "deepseek/deepseek-r1",
    fallbackModels: ["google/gemini-2.5-pro", "openai/gpt-4.1"],
  },
  dubbing: {
    task: "dubbing",
    label: "Canlı Sahne & Türkçe Dublaj Motoru",
    description: "Film, dizi ve canlı sahneler için anlık Türkçe dublaj üretimi",
    primaryModel: "google/gemini-2.5-pro",
    fallbackModels: ["anthropic/claude-sonnet-4", "openai/gpt-4.1"],
  },
  metadata: {
    task: "metadata",
    label: "VOD Meta-Veri & İçerik Analisti",
    description: "Film/dizi özeti, kadro, IMDb/yıl bilgisi ve platform kapsamı analizi",
    primaryModel: "openai/gpt-4.1",
    fallbackModels: ["google/gemini-2.5-flash", "anthropic/claude-sonnet-4"],
  },
  security_audit: {
    task: "security_audit",
    label: "Güvenlik & Sistem Risk Denetçisi",
    description: "Yetki, oturum, link güvenliği ve denetim logu risk analizi",
    primaryModel: "anthropic/claude-sonnet-4",
    fallbackModels: ["deepseek/deepseek-r1", "openai/gpt-4.1"],
  },
  executive_summary: {
    task: "executive_summary",
    label: "Baş Operasyon & Günlük Özet Stratejisti",
    description: "Platform geneli KPI değerlendirmesi ve yönetici özet raporu",
    primaryModel: "x-ai/grok-3",
    fallbackModels: ["anthropic/claude-sonnet-4", "openai/gpt-4.1", "google/gemini-2.5-pro"],
  },
  assistant_ops: {
    task: "assistant_ops",
    label: "Canlı Asistan & 7/24 Sekme Operatörü",
    description: "Kullanıcı sohbet asistanı ve yönetim paneli sekme ajan önerileri",
    primaryModel: "openai/gpt-4.1-mini",
    fallbackModels: ["google/gemini-2.5-flash", "anthropic/claude-3.5-haiku"],
  },
};

export function getOpenRouterApiKey(): string {
  return String(
    process.env.OPENROUTER_API_KEY ||
      process.env.OPEN_ROUTER_API_KEY ||
      process.env.OPENROUTER_KEY ||
      "",
  ).trim();
}

const KEY_COOLDOWN_MS_CREDITS = 15 * 60_000; // HTTP 402 — credits exhausted
const KEY_COOLDOWN_MS_AUTH = 10 * 60_000; // HTTP 401/403 — invalid/forbidden key
const MODEL_COOLDOWN_MS_NOT_FOUND = 30 * 60_000; // HTTP 404 — unavailable endpoint/model
const TASK_COOLDOWN_MS_ALL_NOT_FOUND = 10 * 60_000; // All models for a task returned 404

let openRouterCooldownKeyDigest = "";
let openRouterCooldownUntil = 0;
let openRouterCooldownReason = "";
let openRouterLoggedCooldownDigest = "";
const unavailableModelCooldowns = new Map<string, number>();
const unavailableTaskCooldowns = new Map<string, number>();

function digestKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 12);
}

function syncCooldownStateForKey(keyDigest: string): void {
  if (openRouterCooldownKeyDigest && openRouterCooldownKeyDigest !== keyDigest) {
    openRouterCooldownKeyDigest = keyDigest;
    openRouterCooldownUntil = 0;
    openRouterCooldownReason = "";
    openRouterLoggedCooldownDigest = "";
    unavailableModelCooldowns.clear();
    unavailableTaskCooldowns.clear();
    return;
  }
  openRouterCooldownKeyDigest = keyDigest;
}

function enterOpenRouterCooldown(keyDigest: string, reason: string, durationMs: number): void {
  openRouterCooldownKeyDigest = keyDigest;
  openRouterCooldownUntil = Date.now() + durationMs;
  openRouterCooldownReason = reason;
  if (openRouterLoggedCooldownDigest !== `${keyDigest}:${reason}`) {
    openRouterLoggedCooldownDigest = `${keyDigest}:${reason}`;
    console.info(`[OpenRouter] Cooldown activated (${reason}); routing AI tasks to Gemini fallback.`);
  }
}

export function resetOpenRouterCooldownsForTests(): void {
  openRouterCooldownKeyDigest = "";
  openRouterCooldownUntil = 0;
  openRouterCooldownReason = "";
  openRouterLoggedCooldownDigest = "";
  unavailableModelCooldowns.clear();
  unavailableTaskCooldowns.clear();
}

export interface OpenRouterCallOptions {
  task: AiTaskDomain;
  prompt: string;
  systemInstruction?: string;
  imageBase64?: string;
  imageMimeType?: string;
  jsonMode?: boolean;
  timeoutMs?: number;
  maxTokens?: number;
  temperature?: number;
}

export interface OpenRouterCallResult {
  ok: boolean;
  text: string | null;
  provider: "openrouter" | "gemini" | "none";
  model: string;
  task: AiTaskDomain;
  error?: string;
}

async function callGeminiFallback(
  opts: OpenRouterCallOptions,
  timeoutMs: number,
): Promise<OpenRouterCallResult | null> {
  const geminiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!geminiKey) return null;

  const ai = new GoogleGenAI({
    apiKey: geminiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
  const contents: any = opts.imageBase64
    ? {
        parts: [
          {
            inlineData: {
              mimeType: opts.imageMimeType || "image/jpeg",
              data: opts.imageBase64,
            },
          },
          { text: opts.prompt },
        ],
      }
    : opts.prompt;

  const geminiModels = ["gemini-helium", "gemini-4-hydrogen"] as const;
  const geminiTimeoutMs = Math.min(25_000, Math.max(timeoutMs, 15_000));
  let lastErr = "";

  for (const model of geminiModels) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const config: Record<string, unknown> = {
        ...(opts.systemInstruction ? { systemInstruction: opts.systemInstruction } : {}),
        ...(opts.jsonMode ? { responseMimeType: "application/json" } : {}),
        ...(opts.maxTokens ? { maxOutputTokens: opts.maxTokens } : {}),
        ...(model === "gemini-helium"
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
          : {}),
      };
      const aiPromise = ai.models.generateContent({
        model,
        contents,
        config,
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Gemini fallback timeout")), geminiTimeoutMs);
        timer.unref?.();
      });
      const response = await Promise.race([aiPromise, timeoutPromise]);
      const text = (response?.text || "").trim();
      if (text) {
        return {
          ok: true,
          text,
          provider: "gemini",
          model,
          task: opts.task,
        };
      }
    } catch (e: any) {
      lastErr = e?.message || "Gemini fallback error";
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return {
    ok: false,
    text: null,
    provider: "none",
    model: "none",
    task: opts.task,
    error: lastErr || "AI provider unavailable",
  };
}

export async function callOpenRouterTask(opts: OpenRouterCallOptions): Promise<OpenRouterCallResult> {
  const route = AI_TASK_ROUTING[opts.task] || AI_TASK_ROUTING.assistant_ops;
  const openRouterKey = getOpenRouterApiKey();
  const timeoutMs = Math.min(25_000, Math.max(2000, opts.timeoutMs ?? 9000));
  let openRouterLastErr = "";

  if (openRouterKey) {
    const keyDigest = digestKey(openRouterKey);
    syncCooldownStateForKey(keyDigest);
    const now = Date.now();
    const taskCacheKey = `${keyDigest}:${opts.task}`;
    const isGlobalCooldown = openRouterCooldownUntil > now;
    const isTaskCooldown = (unavailableTaskCooldowns.get(taskCacheKey) || 0) > now;

    if (!isGlobalCooldown && !isTaskCooldown) {
      const models = [route.primaryModel, ...route.fallbackModels];
      const messages: Array<{ role: string; content: any }> = [];
      if (opts.systemInstruction) {
        messages.push({ role: "system", content: opts.systemInstruction });
      }
      if (opts.imageBase64) {
        const mime = opts.imageMimeType || "image/jpeg";
        messages.push({
          role: "user",
          content: [
            { type: "text", text: opts.prompt },
            { type: "image_url", image_url: { url: `data:${mime};base64,${opts.imageBase64}` } },
          ],
        });
      } else {
        messages.push({ role: "user", content: opts.prompt });
      }

      let attemptedCount = 0;
      let notFoundCount = 0;

      for (const model of models) {
        const modelCacheKey = `${keyDigest}:${model}`;
        if ((unavailableModelCooldowns.get(modelCacheKey) || 0) > Date.now()) {
          notFoundCount += 1;
          continue;
        }
        attemptedCount += 1;
        try {
          const body: Record<string, unknown> = {
            model,
            messages,
            max_tokens: opts.maxTokens ?? 900,
            temperature: opts.temperature ?? 0.2,
          };
          if (opts.jsonMode && !model.includes("deepseek-r1")) {
            body.response_format = { type: "json_object" };
          }
          const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${openRouterKey}`,
              "HTTP-Referer": process.env.APP_URL || "https://tgnexora.tv",
              "X-Title": "TG NexoRA TV",
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (!res.ok) {
            openRouterLastErr = `HTTP ${res.status}`;
            if (res.status === 402) {
              // Account credit exhausted — immediately stop retrying paid models and cool down.
              enterOpenRouterCooldown(keyDigest, "HTTP 402 (yetersiz kredi)", KEY_COOLDOWN_MS_CREDITS);
              break;
            }
            if (res.status === 401 || res.status === 403) {
              enterOpenRouterCooldown(keyDigest, `HTTP ${res.status} (yetki/anahtar hatası)`, KEY_COOLDOWN_MS_AUTH);
              break;
            }
            if (res.status === 404) {
              unavailableModelCooldowns.set(modelCacheKey, Date.now() + MODEL_COOLDOWN_MS_NOT_FOUND);
              notFoundCount += 1;
            }
            continue;
          }
          const json = (await res.json()) as {
            model?: string;
            choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
          };
          const rawContent = json?.choices?.[0]?.message?.content;
          const text =
            typeof rawContent === "string"
              ? rawContent.trim()
              : Array.isArray(rawContent)
                ? rawContent
                    .map((p) => p?.text || "")
                    .join("")
                    .trim()
                : "";
          if (text) {
            return {
              ok: true,
              text,
              provider: "openrouter",
              model: json?.model || model,
              task: opts.task,
            };
          }
        } catch (e: any) {
          openRouterLastErr = e?.message || "OpenRouter timeout/error";
        }
      }

      if (notFoundCount === models.length && models.length > 0) {
        unavailableTaskCooldowns.set(taskCacheKey, Date.now() + TASK_COOLDOWN_MS_ALL_NOT_FOUND);
        if (attemptedCount > 0) {
          openRouterLastErr = "HTTP 404 (model uç noktası bulunamadı)";
        }
      }
    } else if (isGlobalCooldown) {
      openRouterLastErr = openRouterCooldownReason;
    }
  }

  // Seamless fallback to Google Gemini SDK when OpenRouter is unavailable, cooling down, or not configured
  const geminiRes = await callGeminiFallback(opts, timeoutMs);
  if (geminiRes?.ok) {
    return geminiRes;
  }

  if (openRouterLastErr) {
    console.warn(
      `[OpenRouter:${opts.task}] OpenRouter unavailable (${openRouterLastErr}) and Gemini fallback failed (${geminiRes?.error || "unconfigured"}).`,
    );
  }

  if (geminiRes) {
    return geminiRes;
  }

  return {
    ok: false,
    text: null,
    provider: "none",
    model: "none",
    task: opts.task,
    error: "Ne OPENROUTER_API_KEY ne de GEMINI_API_KEY yapılandırılmış.",
  };
}

export function getOpenRouterRoutingStatus() {
  const openRouterKey = getOpenRouterApiKey();
  const openRouterConfigured = Boolean(openRouterKey);
  if (openRouterConfigured) {
    syncCooldownStateForKey(digestKey(openRouterKey));
  }
  const cooldownActive = openRouterConfigured && openRouterCooldownUntil > Date.now();
  const geminiConfigured = Boolean(String(process.env.GEMINI_API_KEY || "").trim());
  return {
    ok: true,
    openRouterConfigured,
    openRouterCooldownActive: cooldownActive,
    openRouterCooldownReason: cooldownActive ? openRouterCooldownReason : null,
    geminiFallbackConfigured: geminiConfigured,
    activeGateway:
      openRouterConfigured && !cooldownActive
        ? "openrouter-multi-flagship"
        : geminiConfigured
          ? "gemini-fallback"
          : "deterministic-only",
    taskDistribution: Object.values(AI_TASK_ROUTING),
  };
}
