// SERVER-ONLY: NVIDIA NIM Multi-Model Task Orchestrator
// Replaces legacy OpenRouter & Gemini routing completely with NVIDIA NIM.
// Uses distinct specialized NVIDIA NIM models per task domain with live cooldown
// circuit breakers and zero fallback to OpenRouter/Gemini.
// Never exposes API keys to the browser or logs.

import crypto from "node:crypto";

export const NVIDIA_NIM_BASE_URL = "https://integrate.api.nvidia.com/v1";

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
  | "assistant_ops"
  | "qa_supervisor";

export interface NvidiaNimModelEntry {
  id: string;
  group:
    | "Flagship & Reasoning"
    | "Vision & Multimodal"
    | "Decision & Safety"
    | "Translation"
    | "Code & Specialized"
    | "Embedding & Retrieval";
  assignedTask?: AiTaskDomain;
}

/**
 * Full catalog of all 33 live models registered from https://integrate.api.nvidia.com/v1/models.
 */
export const NVIDIA_NIM_CATALOG: NvidiaNimModelEntry[] = [
  // Flagship & Reasoning
  { id: "nvidia/nemotron-3-ultra-550b-a55bn", group: "Flagship & Reasoning", assignedTask: "executive_summary" },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", group: "Flagship & Reasoning", assignedTask: "epg" },
  { id: "nvidia/nemotron-3.5-lightning-30b-a3b", group: "Flagship & Reasoning", assignedTask: "categorize" },
  { id: "nvidia/nemotron-3.5-bolt-e4b", group: "Flagship & Reasoning", assignedTask: "assistant_ops" },
  { id: "qwen/qwen4-35b-a3b", group: "Flagship & Reasoning", assignedTask: "metadata" },
  { id: "moonshotai/kimi-k3.1-pro", group: "Flagship & Reasoning", assignedTask: "qa_supervisor" },
  { id: "minimaxai/minimax-m3.1-flash", group: "Flagship & Reasoning" },
  { id: "z-ai/glm-5.3-flash", group: "Flagship & Reasoning" },
  { id: "stepfun-ai/step-5-preview", group: "Flagship & Reasoning" },
  { id: "thinkingmachines/inkling-2-mini", group: "Flagship & Reasoning" },
  { id: "thinkingmachines/inkling-2-small", group: "Flagship & Reasoning" },
  { id: "poolside/laguna-xs-2.1", group: "Flagship & Reasoning" },

  // Vision & Multimodal
  { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", group: "Vision & Multimodal", assignedTask: "vision" },
  { id: "nvidia/cosmos-reason2-8b", group: "Vision & Multimodal", assignedTask: "stream_health" },
  { id: "google/gemma-3-12b-it", group: "Vision & Multimodal" },
  { id: "google/gemma-3-4b-it", group: "Vision & Multimodal" },
  { id: "nvidia/ai-synthetic-video-detector", group: "Vision & Multimodal" },
  { id: "nvidia/nvclip", group: "Vision & Multimodal" },

  // Decision & Safety
  { id: "nvidia/nemotron-3.5-decision-8b", group: "Decision & Safety", assignedTask: "quarantine" },
  { id: "nvidia/llama-3.1-nemotron-safety-guard-8b-v3", group: "Decision & Safety", assignedTask: "security_audit" },
  { id: "nvidia/llama-3.1-nemoguard-8b-topic-control", group: "Decision & Safety" },
  { id: "perplexity-ai/pplx-decider-v1.3", group: "Decision & Safety" },
  { id: "fastino/gliner2-pii", group: "Decision & Safety" },
  { id: "nvidia/ising-calibration-1.5-31b", group: "Decision & Safety" },

  // Translation
  { id: "nvidia/riva-translate-4b-instruct-v2", group: "Translation", assignedTask: "dubbing" },

  // Code & Specialized
  { id: "bigcode/starcoder2-15b", group: "Code & Specialized" },

  // Embedding & Retrieval
  { id: "nvidia/nemotron-3.5-embed-8b", group: "Embedding & Retrieval" },
  { id: "nvidia/nemotron-3.5-embed-1b", group: "Embedding & Retrieval" },
  { id: "nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1", group: "Embedding & Retrieval" },
  { id: "nvidia/llama-3.2-nv-embedqa-1b-v1", group: "Embedding & Retrieval" },
  { id: "nvidia/nv-embedqa-mistral-7b-v2", group: "Embedding & Retrieval" },
  { id: "nvidia/embed-qa-4", group: "Embedding & Retrieval" },
  { id: "snowflake/arctic-embed-l", group: "Embedding & Retrieval" },
];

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
    primaryModel: "nvidia/nemotron-3.5-decision-8b",
    fallbackModels: ["perplexity-ai/pplx-decider-v1.3", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "qwen/qwen4-35b-a3b"],
  },
  categorize: {
    task: "categorize",
    label: "Katalog & Kategori Sınıflandırıcı",
    description: "Canlı TV / Film / Dizi / Eğitim / Belgesel ayrımı ve başlık temizleme",
    primaryModel: "nvidia/nemotron-3.5-lightning-30b-a3b",
    fallbackModels: ["qwen/qwen4-35b-a3b", "google/gemma-3-12b-it"],
  },
  stream_health: {
    task: "stream_health",
    label: "Yayın Sağlığı & Yedek Kaynak Uzmanı",
    description: "HLS/MP4 akış sağlığı, alternatif kaynak seçimi ve Kanal Ajanı analizi",
    primaryModel: "nvidia/cosmos-reason2-8b",
    fallbackModels: ["nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "minimaxai/minimax-m3.1-flash"],
  },
  vision: {
    task: "vision",
    label: "Görsel Kare & Logo Tanıma Ajanı",
    description: "Canlı yayın karelerinden kanal logosu ve içerik tespiti",
    primaryModel: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    fallbackModels: ["google/gemma-3-12b-it", "google/gemma-3-4b-it"],
  },
  epg: {
    task: "epg",
    label: "EPG & Yayın Akışı Koordinatörü",
    description: "XMLTV yayın rehberi, TG TV 16 kanal slotları ve program akışı denetimi",
    primaryModel: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    fallbackModels: ["z-ai/glm-5.3-flash", "minimaxai/minimax-m3.1-flash"],
  },
  dubbing: {
    task: "dubbing",
    label: "Canlı Sahne & Türkçe Dublaj Motoru",
    description: "Film, dizi ve canlı sahneler için anlık Türkçe dublaj üretimi",
    primaryModel: "nvidia/riva-translate-4b-instruct-v2",
    fallbackModels: ["google/gemma-3-12b-it", "qwen/qwen4-35b-a3b"],
  },
  metadata: {
    task: "metadata",
    label: "VOD Meta-Veri & İçerik Analisti",
    description: "Film/dizi özeti, kadro, IMDb/yıl bilgisi ve platform kapsamı analizi",
    primaryModel: "qwen/qwen4-35b-a3b",
    fallbackModels: ["z-ai/glm-5.3-flash", "google/gemma-3-12b-it"],
  },
  security_audit: {
    task: "security_audit",
    label: "Güvenlik & Sistem Risk Denetçisi",
    description: "Yetki, oturum, link güvenliği ve denetim logu risk analizi",
    primaryModel: "nvidia/llama-3.1-nemotron-safety-guard-8b-v3",
    fallbackModels: ["nvidia/llama-3.1-nemoguard-8b-topic-control", "moonshotai/kimi-k3.1-pro"],
  },
  executive_summary: {
    task: "executive_summary",
    label: "Baş Operasyon & Günlük Özet Stratejisti",
    description: "Platform geneli KPI değerlendirmesi ve yönetici özet raporu",
    primaryModel: "nvidia/nemotron-3-ultra-550b-a55bn",
    fallbackModels: ["moonshotai/kimi-k3.1-pro", "stepfun-ai/step-5-preview"],
  },
  assistant_ops: {
    task: "assistant_ops",
    label: "Canlı Asistan & 7/24 Sekme Operatörü",
    description: "Kullanıcı sohbet asistanı ve yönetim paneli sekme ajan önerileri",
    primaryModel: "nvidia/nemotron-3.5-bolt-e4b",
    fallbackModels: ["minimaxai/minimax-m3.1-flash", "z-ai/glm-5.3-flash"],
  },
  qa_supervisor: {
    task: "qa_supervisor",
    label: "AI Kusursuzluk Denetçisi (Baş Müfettiş)",
    description: "Uygulamanın tüm alt sistemlerini denetler, puanlar ve iyileştirme aksiyonları üretir",
    primaryModel: "moonshotai/kimi-k3.1-pro",
    fallbackModels: ["z-ai/glm-5.3-flash", "minimaxai/minimax-m3.1-flash", "nvidia/nemotron-3-ultra-550b-a55bn"],
  },
};

export function getNvidiaNimApiKey(): string {
  return String(
    process.env.NVIDIA_API_KEY ||
      process.env.NVIDIA_NIM_API_KEY ||
      process.env.NVAPI_KEY ||
      "",
  ).trim();
}

const KEY_COOLDOWN_MS_AUTH = 10 * 60_000;
const KEY_COOLDOWN_MS_CREDITS = 15 * 60_000;
const MODEL_COOLDOWN_MS_NOT_FOUND = 30 * 60_000;
const MODEL_COOLDOWN_MS_QUOTA = 10 * 60_000;
const LIVE_MODELS_CACHE_MS = 30 * 60_000;

let keyCooldownDigest = "";
let keyCooldownUntil = 0;
let keyCooldownReason = "";
let loggedCooldownTag = "";
const modelCooldowns = new Map<string, { until: number; reason: string }>();
let liveModelsCache: { ids: string[]; fetchedAt: number } | null = null;

function digestKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 12);
}

function syncCooldownForKey(keyDigest: string): void {
  if (keyCooldownDigest && keyCooldownDigest !== keyDigest) {
    keyCooldownDigest = keyDigest;
    keyCooldownUntil = 0;
    keyCooldownReason = "";
    loggedCooldownTag = "";
    modelCooldowns.clear();
    return;
  }
  keyCooldownDigest = keyDigest;
}

function enterKeyCooldown(keyDigest: string, reason: string, durationMs: number): void {
  keyCooldownDigest = keyDigest;
  keyCooldownUntil = Date.now() + durationMs;
  keyCooldownReason = reason;
  const tag = `${keyDigest}:${reason}`;
  if (loggedCooldownTag !== tag) {
    loggedCooldownTag = tag;
    console.info(`[NVIDIA NIM] Key cooldown activated (${reason}).`);
  }
}

export function resetNvidiaNimCooldownsForTests(): void {
  keyCooldownDigest = "";
  keyCooldownUntil = 0;
  keyCooldownReason = "";
  loggedCooldownTag = "";
  modelCooldowns.clear();
  liveModelsCache = null;
}

export interface NvidiaNimCallOptions {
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

export interface NvidiaNimCallResult {
  ok: boolean;
  text: string | null;
  provider: "nvidia-nim" | "none";
  model: string;
  task: AiTaskDomain;
  error?: string;
}

export async function fetchLiveNvidiaModels(force = false): Promise<string[]> {
  const now = Date.now();
  if (!force && liveModelsCache && now - liveModelsCache.fetchedAt < LIVE_MODELS_CACHE_MS) {
    return liveModelsCache.ids;
  }
  try {
    const res = await fetch(`${NVIDIA_NIM_BASE_URL}/models`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return liveModelsCache?.ids ?? NVIDIA_NIM_CATALOG.map((m) => m.id);
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const ids = (json.data || []).map((m) => String(m.id || "").trim()).filter(Boolean).sort();
    if (ids.length > 0) {
      liveModelsCache = { ids, fetchedAt: now };
      return ids;
    }
  } catch {
    // Keep cached or built-in live catalog
  }
  return liveModelsCache?.ids ?? NVIDIA_NIM_CATALOG.map((m) => m.id);
}

export async function callNvidiaNimTask(opts: NvidiaNimCallOptions): Promise<NvidiaNimCallResult> {
  const route = AI_TASK_ROUTING[opts.task] || AI_TASK_ROUTING.assistant_ops;
  const apiKey = getNvidiaNimApiKey();

  if (!apiKey) {
    return {
      ok: false,
      text: null,
      provider: "none",
      model: "none",
      task: opts.task,
      error: "NVIDIA_API_KEY tanımlı değil. Sırlar bölümüne NVIDIA_API_KEY ekleyin.",
    };
  }

  const keyDigest = digestKey(apiKey);
  syncCooldownForKey(keyDigest);
  const now = Date.now();

  if (keyCooldownUntil > now) {
    return {
      ok: false,
      text: null,
      provider: "none",
      model: "none",
      task: opts.task,
      error: `NVIDIA NIM beklemede (${keyCooldownReason})`,
    };
  }

  const timeoutMs = Math.min(30_000, Math.max(2500, opts.timeoutMs ?? 12_000));
  const models = [route.primaryModel, ...route.fallbackModels];
  const messages: Array<{ role: string; content: any }> = [];

  const guardrailRules =
    "TG NEXORA TV KORUMA KURALLARI (ZORUNLU): Çalışan yayınlar (Canlı TV Türk + Yabancı, Radyo, Film, Dizi), TV Programları, TG NexoRA TV ana kanalı ve manual_lock:true kayıtları DOKUNULMAZDIR; ASLA silme, gizleme veya kategori taşıma önerme. Sadece çalışmadığı çoklu doğrulama ve yedek kontrolüyle kanıtlanan kalıcı ölü linkler (404/410/ENOTFOUND, geçici timeout/403/5xx hariç) denetlenip karantinaya veya 30 günlük geri dönüşümlü Çöp Kutusuna önerilebilir. Şüphe durumunda yayını koru. Sır/API anahtarı veya şifre yazma.";
  messages.push({
    role: "system",
    content: opts.systemInstruction ? `${guardrailRules}\n\n${opts.systemInstruction}` : guardrailRules,
  });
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

  let lastErr = "";

  for (const model of models) {
    const cacheKey = `${keyDigest}:${model}`;
    const cooled = modelCooldowns.get(cacheKey);
    if (cooled && cooled.until > Date.now()) {
      lastErr = `${model}: ${cooled.reason}`;
      continue;
    }

    const attemptRequest = async (includeJsonMode: boolean): Promise<Response> => {
      const body: Record<string, unknown> = {
        model,
        messages,
        max_tokens: opts.maxTokens ?? 900,
        temperature: opts.temperature ?? 0.2,
        stream: false,
      };
      if (includeJsonMode) {
        body.response_format = { type: "json_object" };
      }
      return fetch(`${NVIDIA_NIM_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    };

    try {
      let res = await attemptRequest(Boolean(opts.jsonMode));
      // Some NVIDIA NIM specialized models reject response_format: json_object with HTTP 400
      if (res.status === 400 && opts.jsonMode) {
        res = await attemptRequest(false);
      }

      if (!res.ok) {
        lastErr = `${model}: HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) {
          enterKeyCooldown(keyDigest, `HTTP ${res.status} (yetki/anahtar hatası)`, KEY_COOLDOWN_MS_AUTH);
          break;
        }
        if (res.status === 402) {
          enterKeyCooldown(keyDigest, "HTTP 402 (yetersiz kredi)", KEY_COOLDOWN_MS_CREDITS);
          break;
        }
        if (res.status === 404 || res.status === 410) {
          modelCooldowns.set(cacheKey, {
            until: Date.now() + MODEL_COOLDOWN_MS_NOT_FOUND,
            reason: `HTTP ${res.status} (model kullanılamıyor)`,
          });
          continue;
        }
        if (res.status === 429) {
          modelCooldowns.set(cacheKey, {
            until: Date.now() + MODEL_COOLDOWN_MS_QUOTA,
            reason: "HTTP 429 (kota/hız sınırı)",
          });
          continue;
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
            ? rawContent.map((p) => p?.text || "").join("").trim()
            : "";

      if (text) {
        loggedCooldownTag = "";
        return {
          ok: true,
          text,
          provider: "nvidia-nim",
          model: json?.model || model,
          task: opts.task,
        };
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e ?? "timeout");
      lastErr = `${model}: ${msg.length > 140 ? `${msg.slice(0, 137)}…` : msg}`;
    }
  }

  const tag = `${opts.task}:${lastErr.slice(0, 60)}`;
  if (loggedCooldownTag !== tag && lastErr) {
    loggedCooldownTag = tag;
    console.warn(`[NVIDIA NIM:${opts.task}] ${lastErr}`);
  }

  return {
    ok: false,
    text: null,
    provider: "none",
    model: "none",
    task: opts.task,
    error: lastErr || "NVIDIA NIM yanıt üretemedi.",
  };
}

export function getNvidiaNimRoutingStatus() {
  const apiKey = getNvidiaNimApiKey();
  const configured = Boolean(apiKey);
  if (configured) {
    syncCooldownForKey(digestKey(apiKey));
  }
  const now = Date.now();
  const keyCooldownActive = configured && keyCooldownUntil > now;
  const cooledModels = Array.from(modelCooldowns.entries())
    .filter(([, meta]) => meta.until > now)
    .map(([key]) => key.split(":").slice(1).join(":"));

  return {
    ok: true,
    provider: "nvidia-nim" as const,
    baseUrl: NVIDIA_NIM_BASE_URL,
    nvidiaConfigured: configured,
    keyCooldownActive,
    keyCooldownReason: keyCooldownActive ? keyCooldownReason : null,
    cooldownModels: cooledModels,
    activeGateway: configured && !keyCooldownActive ? "nvidia-nim-multi-model" : "deterministic-only",
    catalogCount: NVIDIA_NIM_CATALOG.length,
    catalog: NVIDIA_NIM_CATALOG,
    liveCatalogSynced: Boolean(liveModelsCache),
    taskDistribution: Object.values(AI_TASK_ROUTING),
  };
}
