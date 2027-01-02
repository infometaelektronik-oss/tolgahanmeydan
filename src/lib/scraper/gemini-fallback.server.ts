/**
 * Shared server-side Gemini AI JSON fallback for embedded Stream-Core-Engine-v2
 * scraper agents. Reads GEMINI_API_KEY / GOOGLE_API_KEY strictly from process.env.
 * Trips a short cooldown on 401/403/429 so background queues never stall.
 */
import { GoogleGenAI, ThinkingLevel } from "@google/genai";

export const GEMINI_PRIMARY_MODEL = "gemini-helium";

export const CURATED_GEMINI_MODELS = [
  { id: "gemini-helium", label: "Gemini Helium (Hızlı JSON)" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen (Derin Analiz)" },
];

let cooldownUntilMs = 0;
let lastError: string | null = null;
let lastCallsThisMin: number[] = [];
const GEMINI_RPM_LIMIT = 30;

export function getGeminiFallbackKey(): string | null {
  const key = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  return key.length > 10 ? key : null;
}

export function isGeminiFallbackConfigured(): boolean {
  return Boolean(getGeminiFallbackKey());
}

export function isGeminiFallbackCoolingDown(): {
  cooling: boolean;
  remainingSec: number;
  lastError: string | null;
} {
  const now = Date.now();
  if (cooldownUntilMs > now) {
    return {
      cooling: true,
      remainingSec: Math.ceil((cooldownUntilMs - now) / 1000),
      lastError,
    };
  }
  return { cooling: false, remainingSec: 0, lastError };
}

export function getGeminiFallbackBudget(): {
  limitPerMin: number;
  remainingThisMin: number;
} {
  const now = Date.now();
  lastCallsThisMin = lastCallsThisMin.filter((t) => now - t < 60_000);
  return {
    limitPerMin: GEMINI_RPM_LIMIT,
    remainingThisMin: Math.max(0, GEMINI_RPM_LIMIT - lastCallsThisMin.length),
  };
}

function stripJsonFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export async function geminiChatJson<T>(opts: {
  model?: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<{ data: T; model: string } | null> {
  const apiKey = getGeminiFallbackKey();
  if (!apiKey) return null;
  if (isGeminiFallbackCoolingDown().cooling) return null;

  const budget = getGeminiFallbackBudget();
  if (budget.remainingThisMin <= 0) {
    lastError = "Dakikalık yerel hız limiti doldu";
    return null;
  }

  const model = opts.model && opts.model.startsWith("gemini-") ? opts.model : GEMINI_PRIMARY_MODEL;
  const timeoutMs = Math.max(3000, Math.min(25_000, opts.timeoutMs ?? 12_000));
  lastCallsThisMin.push(Date.now());

  try {
    const ai = new GoogleGenAI({ apiKey });
    const callPromise = ai.models.generateContent({
      model,
      contents: opts.userPrompt,
      config: {
        systemInstruction: opts.systemPrompt,
        responseMimeType: "application/json",
        temperature: 0.1,
        maxOutputTokens: Math.max(350, opts.maxTokens ?? 700),
        ...(model === "gemini-helium"
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
          : {}),
      },
    });
    const timer = new Promise<never>((_, reject) => {
      const t = setTimeout(() => reject(new Error(`Gemini timeout (${timeoutMs}ms)`)), timeoutMs);
      t.unref?.();
    });
    const response = await Promise.race([callPromise, timer]);
    const text = (response as any)?.text;
    if (!text || typeof text !== "string") return null;
    const parsed = JSON.parse(stripJsonFences(text)) as T;
    lastError = null;
    return { data: parsed, model };
  } catch (err: any) {
    const msg = String(err?.message || err || "Gemini hatası");
    lastError = msg.slice(0, 140);
    if (/401|403|api[_ ]?key/i.test(msg)) {
      cooldownUntilMs = Date.now() + 5 * 60_000;
    } else if (/429|quota|rate/i.test(msg)) {
      cooldownUntilMs = Date.now() + 60_000;
    }
    return null;
  }
}
