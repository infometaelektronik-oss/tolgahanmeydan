/**
 * Real 4-Stage Free Turkish Live Dubbing Engine (Gemini Multimodal + Edge-TTS)
 *
 * Primary (when GEMINI_API_KEY is configured):
 *   Single-call `@google/genai` Interactions API (`gemini-helium`, `thinking_level: "minimal"`)
 *   simultaneously listens to REAL audio (or reads real subtitle cue), inspects the REAL video frame
 *   to identify the active speaker (`male`, `elder_male`, `female`, `elder_female`, `girl`, `boy`,
 *   `child`, `narrator`), detects emotion, and produces natural spoken Turkish dubbing JSON.
 *
 * Fallback (for subtitle mode when GEMINI_API_KEY is not yet attached or transiently unavailable):
 *   NVIDIA NIM vision (`nvidia/nemotron-3.5-super-vl-120b-a12b`) + per-model 429-resilient
 *   Turkish translation chain (`qwen/qwen4-35b-a3b` -> `nemotron-3-nano-omni` -> `laguna-xs-2.1`
 *   -> `openrouter/free`).
 *
 * Voice synthesis (100% free):
 *   `msedge-tts` (`tr-TR-AhmetNeural` / `tr-TR-EmelNeural`) with character-specific pitch/rate.
 *
 * Zero fabricated movie lines. When no subtitle cue is active and GEMINI_API_KEY is not set,
 * returns an explicit honest status (`missing_gemini_key`).
 */

import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { GoogleGenAI } from "@google/genai";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import {
  NVIDIA_BASE_URL,
  getNvidiaApiKey,
  isNvidiaCoolingDown,
  tripNvidiaCooldown,
} from "./scraper/nvidia-nim.server.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";

const execFileAsync = promisify(execFile);

export const DUBBING_GEMINI_MODEL = "gemini-helium";
export const DUBBING_VISION_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
export const DUBBING_TRANSLATE_MODEL = "qwen/qwen4-35b-a3b";

export type SpeakerRole =
  | "male"
  | "female"
  | "girl"
  | "boy"
  | "child"
  | "elder_male"
  | "elder_female"
  | "narrator";

export interface VoiceProfile {
  id: SpeakerRole;
  label: string;
  emoji: string;
  voice: "tr-TR-AhmetNeural" | "tr-TR-EmelNeural";
  pitch: string;
  baseRatePct: number;
}

export const VOICE_PROFILES: Record<SpeakerRole, VoiceProfile> = {
  male: {
    id: "male",
    label: "Erkek",
    emoji: "👨",
    voice: "tr-TR-AhmetNeural",
    pitch: "+0Hz",
    baseRatePct: 2,
  },
  elder_male: {
    id: "elder_male",
    label: "Yaşlı Erkek",
    emoji: "👴",
    voice: "tr-TR-AhmetNeural",
    pitch: "-14Hz",
    baseRatePct: -6,
  },
  female: {
    id: "female",
    label: "Kadın",
    emoji: "👩",
    voice: "tr-TR-EmelNeural",
    pitch: "+0Hz",
    baseRatePct: 2,
  },
  elder_female: {
    id: "elder_female",
    label: "Yaşlı Kadın",
    emoji: "👵",
    voice: "tr-TR-EmelNeural",
    pitch: "-11Hz",
    baseRatePct: -5,
  },
  girl: {
    id: "girl",
    label: "Genç Kız",
    emoji: "👧",
    voice: "tr-TR-EmelNeural",
    pitch: "+15Hz",
    baseRatePct: 7,
  },
  boy: {
    id: "boy",
    label: "Erkek Çocuk",
    emoji: "👦",
    voice: "tr-TR-AhmetNeural",
    pitch: "+42Hz",
    baseRatePct: 12,
  },
  child: {
    id: "child",
    label: "Çocuk",
    emoji: "🧒",
    voice: "tr-TR-EmelNeural",
    pitch: "+30Hz",
    baseRatePct: 10,
  },
  narrator: {
    id: "narrator",
    label: "Anlatıcı",
    emoji: "🎙️",
    voice: "tr-TR-AhmetNeural",
    pitch: "-4Hz",
    baseRatePct: 0,
  },
};

export interface RealDubbingRequest {
  title?: string;
  subtitleText?: string;
  sourceLang?: string;
  audioBase64?: string;
  audioMime?: string;
  streamUrl?: string;
  currentTime?: number;
  clipDurationSec?: number;
  frameBase64?: string;
  manualVoice?: SpeakerRole | "auto";
  lastSpeaker?: SpeakerRole;
  history?: Array<{ source?: string; turkish?: string; speaker?: string }>;
  skipTts?: boolean;
}

export interface RealDubbingResponse {
  ok: boolean;
  reason?:
    | "missing_gemini_key"
    | "no_audio_source"
    | "silence"
    | "already_turkish"
    | "translation_failed"
    | "tts_failed"
    | "invalid_url";
  message?: string;
  inputSource?: "subtitle" | "gemini_audio";
  detectedLang?: string;
  sourceText?: string;
  dialogue?: string;
  speaker?: SpeakerRole;
  speakerLabel?: string;
  speakerEmoji?: string;
  speakerSource?: "gemini_multimodal" | "vision" | "text" | "manual" | "previous";
  emotion?: string;
  sceneNote?: string;
  voice?: string;
  pitch?: string;
  rate?: string;
  audioBase64?: string;
  audioMime?: string;
  models?: {
    stt?: string;
    vision?: string;
    translate?: string;
    tts: string;
  };
  timingsMs?: {
    gemini?: number;
    vision?: number;
    translate?: number;
    tts?: number;
    total: number;
  };
}

let cachedFfmpegAvailable: boolean | null = null;
let sharedGeminiClient: GoogleGenAI | null = null;
let sharedGeminiKey = "";

function isFfmpegAvailable(): boolean {
  if (cachedFfmpegAvailable !== null) return cachedFfmpegAvailable;
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore", timeout: 3000 });
    cachedFfmpegAvailable = true;
  } catch {
    cachedFfmpegAvailable = false;
  }
  return cachedFfmpegAvailable;
}

export function getGeminiDubbingApiKey(): string | null {
  const k = String(process.env.GEMINI_API_KEY || "").trim();
  return k.length > 0 ? k : null;
}

function getGeminiClient(): GoogleGenAI | null {
  const key = getGeminiDubbingApiKey();
  if (!key) return null;
  if (!sharedGeminiClient || sharedGeminiKey !== key) {
    sharedGeminiKey = key;
    sharedGeminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return sharedGeminiClient;
}

export function getRealDubbingStatus() {
  const geminiReady = Boolean(getGeminiDubbingApiKey());
  const nvidiaReady = Boolean(getNvidiaApiKey());
  const openRouterReady = Boolean(
    String(process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || "").trim()
  );
  return {
    ok: true,
    provider: geminiReady ? "gemini" : "nvidia_fallback",
    geminiReady,
    visionReady: geminiReady || nvidiaReady,
    visionModel: geminiReady ? DUBBING_GEMINI_MODEL : DUBBING_VISION_MODEL,
    translateReady: geminiReady || nvidiaReady || openRouterReady,
    translateModel: geminiReady ? DUBBING_GEMINI_MODEL : DUBBING_TRANSLATE_MODEL,
    ttsReady: true,
    ttsEngine: "msedge-tts (ücretsiz tr-TR neural)",
    sttReady: geminiReady,
    sttModel: geminiReady ? DUBBING_GEMINI_MODEL : null,
    ffmpegReady: isFfmpegAvailable(),
    freeOnly: true,
    profiles: Object.values(VOICE_PROFILES).map((p) => ({
      id: p.id,
      label: p.label,
      emoji: p.emoji,
      voice: p.voice,
      pitch: p.pitch,
    })),
  };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function stripDataUri(input: string, fallbackMime = "image/jpeg"): { base64: string; mime: string } {
  const trimmed = input.trim();
  const match = trimmed.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return { mime: match[1].toLowerCase().split(";")[0], base64: match[2].replace(/\s+/g, "") };
  }
  return { mime: fallbackMime, base64: trimmed.replace(/\s+/g, "") };
}

function normalizeSpeakerRole(raw: unknown, fallback: SpeakerRole = "male"): SpeakerRole {
  const v = String(raw || "").trim().toLowerCase();
  if (v in VOICE_PROFILES) return v as SpeakerRole;
  if (/elder.*(f|w|kad)|grandma|yaşlı.*kad|nin/.test(v)) return "elder_female";
  if (/elder|grandpa|old.*m|yaşlı.*erk|dede/.test(v)) return "elder_male";
  if (/girl|teen.*f|genç.*kız|kız.*çoc/.test(v)) return "girl";
  if (/boy|erkek.*çoc|oğlan/.test(v)) return "boy";
  if (/child|kid|baby|çocuk|bebek/.test(v)) return "child";
  if (/narrat|anlat|spiker|voiceover/.test(v)) return "narrator";
  if (/female|woman|kadın|bayan/.test(v)) return "female";
  if (/male|man|erkek|adam/.test(v)) return "male";
  return fallback;
}

function isLikelyHallucination(text: string): boolean {
  const t = text.trim();
  if (t.length < 2) return true;
  if (/^[\s.,!?…\-–—♪♫()[\]]+$/.test(t)) return true;
  if (
    /^(thank you for watching|thanks for watching|subtitles by|amara\.org|please subscribe|music|applause|laughter|silence|\[music\]|\[applause\]|\(music\)|♪+)$/i.test(
      t
    )
  ) {
    return true;
  }
  return false;
}

function looksTurkish(text: string): boolean {
  const t = text.trim();
  if (/[ğĞşŞıİçÇöÖüÜ]/.test(t)) return true;
  const words = t.toLowerCase().split(/\s+/);
  const trHits = words.filter((w) =>
    /^(ve|bir|bu|şu|o|ne|ben|sen|biz|siz|ama|çok|var|yok|değil|için|gibi|olarak|evet|hayır|tamam|neden|nasıl|nerede|burada|şimdi|sonra|önce|beni|sana|bana|seni|artık|hiç)$/.test(
      w.replace(/[.,!?…]/g, "")
    )
  ).length;
  return words.length >= 3 && trHits >= 2;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function captureFrameWithFfmpeg(streamUrl: string, seekSec: number): Promise<string | null> {
  if (!isFfmpegAvailable()) return null;
  let validated: URL;
  try {
    validated = validatePublicHttpUrl(streamUrl);
  } catch {
    return null;
  }
  const args: string[] = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-rw_timeout",
    "5000000",
  ];
  if (seekSec > 1) {
    args.push("-ss", String(Math.floor(seekSec)));
  }
  args.push(
    "-i",
    validated.toString(),
    "-frames:v",
    "1",
    "-vf",
    "scale=384:-2",
    "-q:v",
    "6",
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "pipe:1"
  );
  try {
    const { stdout } = await execFileAsync("ffmpeg", args, {
      encoding: "buffer",
      maxBuffer: 512 * 1024,
      timeout: 7000,
    });
    if (stdout && stdout.length > 500) {
      return `data:image/jpeg;base64,${stdout.toString("base64")}`;
    }
  } catch {
    /* ignore snapshot failure */
  }
  return null;
}

async function extractAudioChunkWithFfmpeg(
  streamUrl: string,
  seekSec: number,
  durationSec: number
): Promise<{ base64: string; mime: string } | null> {
  if (!isFfmpegAvailable()) return null;
  let validated: URL;
  try {
    validated = validatePublicHttpUrl(streamUrl);
  } catch {
    return null;
  }
  const safeDur = Math.max(2, Math.min(8, Math.round(durationSec || 5)));
  const args: string[] = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-rw_timeout",
    "6000000",
  ];
  if (seekSec > 1) {
    args.push("-ss", String(Math.max(0, Math.floor(seekSec))));
  }
  args.push(
    "-i",
    validated.toString(),
    "-t",
    String(safeDur),
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-b:a",
    "32k",
    "-f",
    "mp3",
    "pipe:1"
  );
  try {
    const { stdout } = await execFileAsync("ffmpeg", args, {
      encoding: "buffer",
      maxBuffer: 2 * 1024 * 1024,
      timeout: 9000,
    });
    if (stdout && stdout.length > 800) {
      return { base64: stdout.toString("base64"), mime: "audio/mpeg" };
    }
  } catch {
    /* ignore audio grab failure */
  }
  return null;
}

interface GeminiDubbingOutput {
  hasSpeech: boolean;
  alreadyTurkish: boolean;
  detectedLang: string;
  sourceText: string;
  turkish: string;
  speaker: SpeakerRole;
  emotion: string;
  sceneNote: string;
}

/**
 * Single-call Gemini multimodal dubbing analysis using `@google/genai` Interactions API.
 * Listens to REAL audio (if provided), inspects the REAL video frame (if provided),
 * and produces natural spoken Turkish dubbing with speaker age/gender classification.
 */
async function runGeminiMultimodalDubbing(opts: {
  title?: string;
  subtitleText?: string;
  sourceLang?: string;
  audioBase64?: string;
  audioMime?: string;
  frameDataUri?: string;
  lastSpeaker?: SpeakerRole;
  history?: Array<{ source?: string; turkish?: string; speaker?: string }>;
}): Promise<{ data: GeminiDubbingOutput; model: string } | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  const recentHistory = (opts.history || [])
    .slice(-4)
    .map((h) => `${h.speaker || "?"}: ${h.turkish || h.source || ""}`)
    .filter(Boolean)
    .join(" | ");

  const input: Array<
    | { type: "audio"; mime_type: string; data: string }
    | { type: "image"; mime_type: string; data: string }
    | { type: "text"; text: string }
  > = [];

  if (opts.audioBase64) {
    const stripped = stripDataUri(opts.audioBase64, opts.audioMime || "audio/webm");
    if (stripped.base64.length > 400 && stripped.base64.length <= 1_800_000) {
      const mime = stripped.mime.startsWith("audio/") ? stripped.mime : opts.audioMime || "audio/mpeg";
      input.push({ type: "audio", mime_type: mime, data: stripped.base64 });
    }
  }

  if (opts.frameDataUri) {
    const stripped = stripDataUri(opts.frameDataUri, "image/jpeg");
    if (stripped.base64.length > 200 && stripped.base64.length <= 900_000) {
      const mime = stripped.mime.startsWith("image/") ? stripped.mime : "image/jpeg";
      input.push({ type: "image", mime_type: mime, data: stripped.base64 });
    }
  }

  const promptParts = [
    `İçerik: "${(opts.title || "Bilinmeyen").slice(0, 120)}"`,
    opts.sourceLang ? `Kaynak dil ipucu: "${opts.sourceLang}"` : "",
    opts.lastSpeaker ? `Önceki konuşmacı: "${VOICE_PROFILES[opts.lastSpeaker].label}" (${opts.lastSpeaker})` : "",
    recentHistory ? `Önceki replikler: ${recentHistory}` : "",
    opts.subtitleText
      ? `GERÇEK altyazı cümlesi: "${opts.subtitleText.slice(0, 420)}"`
      : "Ses kaydındaki GERÇEK konuşmayı kelimesi kelimesine dinle. Konuşma yoksa (sadece müzik/sessizlik/efekt) hasSpeech=false döndür.",
    "Hem ses tonuna hem (varsa) video karesindeki kişiye bakarak konuşmacıyı belirle: male (erkek), elder_male (yaşlı erkek), female (kadın), elder_female (yaşlı kadın), girl (genç kız), boy (erkek çocuk), child (çocuk), narrator (dış ses/anlatıcı).",
    "Kaynak konuşma zaten Türkçeyse alreadyTurkish=true döndür.",
    "Asla kaynakta olmayan olay/replik uydurma; doğal, akıcı ve kısa Türkçe dublaj cümlesi üret.",
  ].filter(Boolean);

  input.push({ type: "text", text: promptParts.join("\n") });

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const interactionPromise = ai.interactions.create({
      model: DUBBING_GEMINI_MODEL,
      system_instruction:
        "Sen profesyonel film, dizi ve canlı TV Türkçe dublaj ve sahne analizi uzmanısın. Ses ve görüntüden yalnızca gerçekte konuşulan cümleyi tespit edip karakterin yaşına, cinsiyetine ve duygusuna uygun doğal Türkçe dublaj üretirsin.",
      input,
      generation_config: { thinking_level: "minimal" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            hasSpeech: { type: "boolean" },
            alreadyTurkish: { type: "boolean" },
            detectedLang: { type: "string" },
            sourceText: { type: "string" },
            turkish: { type: "string" },
            speaker: {
              type: "string",
              enum: ["male", "elder_male", "female", "elder_female", "girl", "boy", "child", "narrator"],
            },
            emotion: { type: "string" },
            sceneNote: { type: "string" },
          },
          required: ["hasSpeech", "alreadyTurkish", "detectedLang", "sourceText", "turkish", "speaker", "emotion"],
        },
      },
    });

    const interaction = await Promise.race([
      interactionPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Gemini dubbing timeout")), 14_000);
        timer.unref?.();
      }),
    ]);

    const raw = (interaction.output_text || "").trim();
    const parsed = extractJsonObject(raw);
    if (!parsed) return null;

    return {
      model: DUBBING_GEMINI_MODEL,
      data: {
        hasSpeech: Boolean(parsed.hasSpeech),
        alreadyTurkish: Boolean(parsed.alreadyTurkish),
        detectedLang: String(parsed.detectedLang || "auto").slice(0, 24).toLowerCase(),
        sourceText: String(parsed.sourceText || opts.subtitleText || "").trim(),
        turkish: String(parsed.turkish || "").replace(/^["']|["']$/g, "").trim(),
        speaker: normalizeSpeakerRole(parsed.speaker, opts.lastSpeaker || "male"),
        emotion: String(parsed.emotion || "doğal").slice(0, 40),
        sceneNote: String(parsed.sceneNote || "").slice(0, 100),
      },
    };
  } catch (err) {
    console.warn("[RealDubbing:Gemini] error:", err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// --- NVIDIA NIM + OpenRouter Free fallback chain (subtitle + optional frame) ---

const dubbingModel429Until = new Map<string, number>();

function isDubbingModelCooling(model: string): boolean {
  const until = dubbingModel429Until.get(model) || 0;
  return until > Date.now();
}

function markDubbingModel429(model: string, sec = 25): void {
  dubbingModel429Until.set(model, Date.now() + sec * 1000);
}

export async function analyzeSpeakerFromFrame(
  frameDataUri: string,
  contextText?: string
): Promise<{
  speaker: SpeakerRole;
  emotion: string;
  sceneNote: string;
  model: string;
} | null> {
  const nvidiaKey = getNvidiaApiKey();
  if (!nvidiaKey || isNvidiaCoolingDown().cooling || isDubbingModelCooling(DUBBING_VISION_MODEL)) {
    return null;
  }

  const { base64, mime } = stripDataUri(frameDataUri);
  if (base64.length < 200 || base64.length > 900_000) return null;

  const safeMime = mime.startsWith("image/") ? mime : "image/jpeg";
  const hint = contextText ? `Söylenen cümle: "${contextText.slice(0, 180)}"` : "";

  try {
    const resp = await fetch(`${NVIDIA_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${nvidiaKey}`,
      },
      body: JSON.stringify({
        model: DUBBING_VISION_MODEL,
        messages: [
          {
            role: "system",
            content:
              'Görüntüdeki aktif konuşan karakteri belirle. Sadece geçerli JSON döndür: {"speaker":"male|female|girl|boy|child|elder_male|elder_female|narrator","emotion":"sakin|öfkeli|üzgün|heyecanlı|korkmuş|neşeli|ciddi","sceneNote":"kısa Türkçe not"}',
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Bu film/yayın karesinde konuşan kişi büyük olasılıkla kim (kadın, erkek, genç kız, erkek çocuk, çocuk, yaşlı erkek, yaşlı kadın veya dış ses/anlatıcı)? ${hint}`.trim(),
              },
              {
                type: "image_url",
                image_url: { url: `data:${safeMime};base64,${base64}` },
              },
            ],
          },
        ],
        max_tokens: 320,
        temperature: 0.1,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (resp.status === 429) {
      markDubbingModel429(DUBBING_VISION_MODEL, 25);
      return null;
    }
    if (!resp.ok) return null;

    const payload = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const rawContent = String(payload?.choices?.[0]?.message?.content || "").trim();
    const parsed = extractJsonObject(rawContent);
    if (!parsed) return null;

    return {
      speaker: normalizeSpeakerRole(parsed.speaker, "male"),
      emotion: String(parsed.emotion || "doğal").slice(0, 40),
      sceneNote: String(parsed.sceneNote || "").slice(0, 100),
      model: DUBBING_VISION_MODEL,
    };
  } catch {
    return null;
  }
}

async function callNvidiaDirectForDubbing(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = 10_000
): Promise<string | null> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey || isDubbingModelCooling(model)) return null;
  try {
    const resp = await fetch(`${NVIDIA_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 300,
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (resp.status === 429) {
      markDubbingModel429(model, 25);
      return null;
    }
    if (resp.status === 401 || resp.status === 403) {
      tripNvidiaCooldown(`NVIDIA NIM HTTP ${resp.status}`, 300);
      return null;
    }
    if (!resp.ok) return null;
    const payload = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const text = String(payload?.choices?.[0]?.message?.content || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim();
    return text.length >= 2 ? text : null;
  } catch {
    return null;
  }
}

async function callOpenRouterFreeForDubbing(
  systemPrompt: string,
  userPrompt: string
): Promise<string | null> {
  const orKey = String(
    process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || process.env.OPENROUTER_KEY || ""
  ).trim();
  if (!orKey || isDubbingModelCooling("openrouter/free")) return null;
  try {
    const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${orKey}`,
        "HTTP-Referer": process.env.APP_URL || "https://tgnexora.tv",
        "X-Title": "TG NexoRA TV",
      },
      body: JSON.stringify({
        model: "openrouter/free",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 260,
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(9_000),
    });
    if (resp.status === 429) {
      markDubbingModel429("openrouter/free", 25);
      return null;
    }
    if (!resp.ok) return null;
    const payload = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const text = String(payload?.choices?.[0]?.message?.content || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim();
    return text.length >= 2 ? text : null;
  } catch {
    return null;
  }
}

async function translateLineFallback(opts: {
  sourceText: string;
  sourceLang?: string;
  speaker: SpeakerRole;
  emotion?: string;
  sceneNote?: string;
  title?: string;
  history?: Array<{ source?: string; turkish?: string; speaker?: string }>;
}): Promise<{
  turkish: string;
  speaker?: SpeakerRole;
  emotion?: string;
  alreadyTurkish?: boolean;
  model: string;
} | null> {
  const recentHistory = (opts.history || [])
    .slice(-4)
    .map((h) => `${h.speaker || "?"}: ${h.turkish || h.source || ""}`)
    .filter(Boolean)
    .join(" | ");

  const profile = VOICE_PROFILES[opts.speaker];
  const systemPrompt =
    "Sen profesyonel film/dizi Türkçe dublaj çevirmenisin. Verilen GERÇEK kaynak repliği eksiksiz, anlamını bozmadan, akıcı ve ağız yapısına uygun kısa Türkçe dublaj cümlesine çevir. Asla kaynak metinde olmayan olay veya replik uydurma. Sadece geçerli JSON döndür.";
  const userPrompt = `İçerik: "${(opts.title || "Bilinmeyen").slice(0, 120)}"
Kaynak Dil: "${opts.sourceLang || "otomatik"}"
Tahmini Konuşmacı: "${profile.label}" (${opts.speaker}) · Duygu: "${opts.emotion || "doğal"}"${opts.sceneNote ? ` · Sahne: "${opts.sceneNote}"` : ""}
${recentHistory ? `Önceki replikler: ${recentHistory}\n` : ""}Kaynak replik: "${opts.sourceText.slice(0, 420)}"

JSON formatı:
{"alreadyTurkish":false,"turkish":"Türkçe dublaj çevirisi","speaker":"male|female|girl|boy|child|elder_male|elder_female|narrator","emotion":"sakin|öfkeli|üzgün|heyecanlı|korkmuş|neşeli|ciddi"}`;

  const candidates: Array<{ model: string; fn: () => Promise<string | null> }> = [
    {
      model: DUBBING_TRANSLATE_MODEL,
      fn: () => callNvidiaDirectForDubbing(DUBBING_TRANSLATE_MODEL, systemPrompt, userPrompt, 10_000),
    },
    {
      model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
      fn: () =>
        callNvidiaDirectForDubbing(
          "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
          "Translate this movie line into natural spoken Turkish dubbing ONLY. Return a single line, no quotes or explanations.",
          opts.sourceText.slice(0, 420),
          10_000
        ),
    },
    {
      model: "poolside/laguna-xs-2.1",
      fn: () => callNvidiaDirectForDubbing("poolside/laguna-xs-2.1", systemPrompt, userPrompt, 7_000),
    },
    {
      model: "openrouter/free",
      fn: () => callOpenRouterFreeForDubbing(systemPrompt, userPrompt),
    },
  ];

  for (const cand of candidates) {
    const raw = await cand.fn();
    if (!raw) continue;
    const parsed = extractJsonObject(raw);
    if (parsed) {
      if (parsed.alreadyTurkish === true) {
        return { turkish: opts.sourceText, alreadyTurkish: true, model: cand.model };
      }
      const tr = String(parsed.turkish || "").trim();
      if (tr.length >= 2) {
        return {
          turkish: tr.replace(/^["']|["']$/g, ""),
          speaker: parsed.speaker ? normalizeSpeakerRole(parsed.speaker, opts.speaker) : undefined,
          emotion: parsed.emotion ? String(parsed.emotion).slice(0, 40) : undefined,
          model: cand.model,
        };
      }
    } else if (cand.model === "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning") {
      const cleanLine = raw.split(/\r?\n/)[0].replace(/^["']|["']$/g, "").trim();
      if (cleanLine.length >= 2 && cleanLine.length <= 420 && !cleanLine.startsWith("{")) {
        return { turkish: cleanLine, model: cand.model };
      }
    }
  }

  return null;
}

const ttsCache = new Map<string, { at: number; audioBase64: string; voice: string; pitch: string; rate: string }>();
const TTS_CACHE_MAX = 48;
const TTS_CACHE_TTL_MS = 5 * 60_000;

export async function synthesizeTurkishSpeech(
  text: string,
  role: SpeakerRole = "male"
): Promise<{
  audioBase64: string;
  mimeType: string;
  voice: string;
  pitch: string;
  rate: string;
} | null> {
  const cleanText = text.replace(/\s+/g, " ").trim().slice(0, 380);
  if (cleanText.length < 2) return null;

  const profile = VOICE_PROFILES[role] || VOICE_PROFILES.male;
  const lengthBoost = cleanText.length > 90 ? 12 : cleanText.length > 55 ? 6 : 0;
  const finalRatePct = Math.max(-20, Math.min(35, profile.baseRatePct + lengthBoost));
  const rateStr = `${finalRatePct >= 0 ? "+" : ""}${finalRatePct}%`;

  const cacheKey = `${profile.id}|${rateStr}|${cleanText.toLowerCase()}`;
  const cached = ttsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < TTS_CACHE_TTL_MS) {
    return {
      audioBase64: cached.audioBase64,
      mimeType: "audio/mpeg",
      voice: cached.voice,
      pitch: cached.pitch,
      rate: cached.rate,
    };
  }

  const tts = new MsEdgeTTS();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await tts.setMetadata(profile.voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const audioBuffer = await Promise.race<Buffer>([
      (async () => {
        const { audioStream } = tts.toStream(escapeXml(cleanText), {
          pitch: profile.pitch,
          rate: rateStr,
        });
        const chunks: Buffer[] = [];
        for await (const chunk of audioStream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return Buffer.concat(chunks);
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Edge-TTS timeout")), 10_000);
        timer.unref?.();
      }),
    ]);

    if (!audioBuffer || audioBuffer.length < 400) return null;
    const audioBase64 = audioBuffer.toString("base64");

    if (ttsCache.size >= TTS_CACHE_MAX) {
      const oldestKey = ttsCache.keys().next().value;
      if (oldestKey) ttsCache.delete(oldestKey);
    }
    ttsCache.set(cacheKey, {
      at: Date.now(),
      audioBase64,
      voice: profile.voice,
      pitch: profile.pitch,
      rate: rateStr,
    });

    return {
      audioBase64,
      mimeType: "audio/mpeg",
      voice: profile.voice,
      pitch: profile.pitch,
      rate: rateStr,
    };
  } catch (err) {
    console.warn("[RealDubbing:EdgeTTS] error:", err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    try {
      tts.close();
    } catch {
      /* ignore close error */
    }
  }
}

export async function runRealDubbingPipeline(req: RealDubbingRequest): Promise<RealDubbingResponse> {
  const tStart = Date.now();
  const timingsMs: RealDubbingResponse["timingsMs"] = { total: 0 };
  const models: RealDubbingResponse["models"] = { tts: "msedge-tts" };

  const hasSubtitle = String(req.subtitleText || "").replace(/\s+/g, " ").trim().length >= 2;
  const geminiKey = getGeminiDubbingApiKey();

  let inputSource: "subtitle" | "gemini_audio" = hasSubtitle ? "subtitle" : "gemini_audio";
  let sourceText = String(req.subtitleText || "").replace(/\s+/g, " ").trim();
  let detectedLang = String(req.sourceLang || "").trim().toLowerCase();
  let speaker: SpeakerRole = req.lastSpeaker || "male";
  let speakerSource: RealDubbingResponse["speakerSource"] = "previous";
  let emotion = "doğal";
  let sceneNote = "";
  let turkishLine = "";

  const isManualVoice = Boolean(
    req.manualVoice && req.manualVoice !== "auto" && req.manualVoice in VOICE_PROFILES
  );
  if (isManualVoice && req.manualVoice && req.manualVoice !== "auto") {
    speaker = req.manualVoice;
    speakerSource = "manual";
  }

  // If no subtitle cue exists, we need GEMINI_API_KEY for real audio listening
  let audioData: { base64: string; mime: string } | null = null;
  if (!hasSubtitle) {
    if (!geminiKey) {
      return {
        ok: false,
        reason: "missing_gemini_key",
        message:
          "Bu yayında altyazı bulunmuyor; canlı ses dinleme için Settings > Secrets bölümünde GEMINI_API_KEY tanımlı olmalıdır.",
        models,
        timingsMs: { total: Date.now() - tStart },
      };
    }

    if (req.audioBase64 && req.audioBase64.length > 400) {
      audioData = stripDataUri(req.audioBase64, req.audioMime || "audio/webm");
    } else if (req.streamUrl) {
      try {
        validatePublicHttpUrl(req.streamUrl);
      } catch {
        return {
          ok: false,
          reason: "invalid_url",
          message: "Yayın adresi geçersiz veya özel ağa işaret ediyor.",
          models,
          timingsMs: { total: Date.now() - tStart },
        };
      }
      audioData = await extractAudioChunkWithFfmpeg(
        req.streamUrl,
        Number(req.currentTime) || 0,
        Number(req.clipDurationSec) || 5
      );
    }

    if (!audioData) {
      return {
        ok: false,
        reason: "no_audio_source",
        message: "Yayından gerçek ses parçası alınamadı.",
        models,
        timingsMs: { total: Date.now() - tStart },
      };
    }
  } else if (detectedLang === "turkish" || detectedLang === "tr" || (!detectedLang && looksTurkish(sourceText))) {
    return {
      ok: false,
      reason: "already_turkish",
      message: "Kaynak konuşma zaten Türkçe.",
      inputSource: "subtitle",
      detectedLang: "tr",
      sourceText,
      models,
      timingsMs: { total: Date.now() - tStart },
    };
  }

  // Grab video frame (browser canvas first, ffmpeg fallback) for speaker gender/age analysis
  let frameDataUri = !isManualVoice && req.frameBase64 ? String(req.frameBase64).trim() : "";
  if (!isManualVoice && !frameDataUri && req.streamUrl) {
    frameDataUri = (await captureFrameWithFfmpeg(req.streamUrl, Number(req.currentTime) || 0)) || "";
  }

  // PATH A (Primary): Single-call Gemini multimodal (audio + image + speaker + Turkish translation)
  if (geminiKey) {
    const tGem = Date.now();
    const gemRes = await runGeminiMultimodalDubbing({
      title: req.title,
      subtitleText: hasSubtitle ? sourceText : undefined,
      sourceLang: detectedLang || undefined,
      audioBase64: audioData?.base64,
      audioMime: audioData?.mime,
      frameDataUri: frameDataUri || undefined,
      lastSpeaker: req.lastSpeaker,
      history: req.history,
    });
    timingsMs.gemini = Date.now() - tGem;

    if (gemRes) {
      models.stt = hasSubtitle ? undefined : gemRes.model;
      models.vision = frameDataUri ? gemRes.model : undefined;
      models.translate = gemRes.model;

      if (!gemRes.data.hasSpeech || (!hasSubtitle && isLikelyHallucination(gemRes.data.sourceText))) {
        return {
          ok: false,
          reason: "silence",
          message: "Bu bölümde konuşma tespit edilmedi.",
          inputSource,
          models,
          timingsMs: { ...timingsMs, total: Date.now() - tStart },
        };
      }
      sourceText = gemRes.data.sourceText || sourceText;
      detectedLang = gemRes.data.detectedLang || detectedLang;
      if (gemRes.data.alreadyTurkish || detectedLang === "tr" || detectedLang === "turkish") {
        return {
          ok: false,
          reason: "already_turkish",
          message: "Kaynak konuşma zaten Türkçe.",
          inputSource,
          detectedLang: "tr",
          sourceText,
          models,
          timingsMs: { ...timingsMs, total: Date.now() - tStart },
        };
      }
      turkishLine = gemRes.data.turkish;
      if (!isManualVoice) {
        speaker = gemRes.data.speaker;
        speakerSource = "gemini_multimodal";
      }
      emotion = gemRes.data.emotion || emotion;
      sceneNote = gemRes.data.sceneNote || sceneNote;
    } else if (!hasSubtitle) {
      return {
        ok: false,
        reason: "translation_failed",
        message: "Gemini ses analizi şu an yanıt vermedi.",
        inputSource: "gemini_audio",
        models,
        timingsMs: { ...timingsMs, total: Date.now() - tStart },
      };
    }
  }

  // PATH B (Subtitle fallback when Gemini is not set or transiently unavailable)
  if (!turkishLine && hasSubtitle) {
    if (!isManualVoice && frameDataUri) {
      const tVis = Date.now();
      const visRes = await analyzeSpeakerFromFrame(frameDataUri, sourceText);
      timingsMs.vision = Date.now() - tVis;
      if (visRes) {
        speaker = visRes.speaker;
        emotion = visRes.emotion;
        sceneNote = visRes.sceneNote;
        speakerSource = "vision";
        models.vision = visRes.model;
      }
    }

    const tTr = Date.now();
    const trRes = await translateLineFallback({
      sourceText,
      sourceLang: detectedLang,
      speaker,
      emotion,
      sceneNote,
      title: req.title,
      history: req.history,
    });
    timingsMs.translate = Date.now() - tTr;

    if (!trRes) {
      return {
        ok: false,
        reason: "translation_failed",
        message: "Türkçe çeviri modeli yanıt vermedi.",
        inputSource,
        detectedLang,
        sourceText,
        models,
        timingsMs: { ...timingsMs, total: Date.now() - tStart },
      };
    }
    models.translate = trRes.model;
    if (trRes.alreadyTurkish) {
      return {
        ok: false,
        reason: "already_turkish",
        message: "Kaynak konuşma zaten Türkçe.",
        inputSource,
        detectedLang: "tr",
        sourceText,
        models,
        timingsMs: { ...timingsMs, total: Date.now() - tStart },
      };
    }
    turkishLine = trRes.turkish;
    if (!isManualVoice && speakerSource === "previous" && trRes.speaker) {
      speaker = trRes.speaker;
      speakerSource = "text";
    }
    if (trRes.emotion) emotion = trRes.emotion;
  }

  if (!turkishLine) {
    return {
      ok: false,
      reason: "translation_failed",
      message: "Türkçe çeviri üretilemedi.",
      inputSource,
      sourceText,
      models,
      timingsMs: { ...timingsMs, total: Date.now() - tStart },
    };
  }

  const profile = VOICE_PROFILES[speaker] || VOICE_PROFILES.male;

  // Final stage: Free Edge-TTS Turkish MP3 synthesis with character pitch/rate
  let ttsResult: Awaited<ReturnType<typeof synthesizeTurkishSpeech>> = null;
  if (!req.skipTts) {
    const tTts = Date.now();
    ttsResult = await synthesizeTurkishSpeech(turkishLine, profile.id);
    timingsMs.tts = Date.now() - tTts;
    if (!ttsResult) {
      return {
        ok: false,
        reason: "tts_failed",
        message: "Ücretsiz Türkçe seslendirme (Edge-TTS) şu an yanıt vermedi.",
        inputSource,
        detectedLang,
        sourceText,
        dialogue: turkishLine,
        speaker: profile.id,
        speakerLabel: profile.label,
        speakerEmoji: profile.emoji,
        speakerSource,
        emotion,
        sceneNote,
        models,
        timingsMs: { ...timingsMs, total: Date.now() - tStart },
      };
    }
  }

  timingsMs.total = Date.now() - tStart;
  return {
    ok: true,
    inputSource,
    detectedLang: detectedLang || "auto",
    sourceText,
    dialogue: turkishLine,
    speaker: profile.id,
    speakerLabel: profile.label,
    speakerEmoji: profile.emoji,
    speakerSource,
    emotion,
    sceneNote,
    voice: ttsResult?.voice || profile.voice,
    pitch: ttsResult?.pitch || profile.pitch,
    rate: ttsResult?.rate,
    audioBase64: ttsResult?.audioBase64,
    audioMime: ttsResult?.mimeType,
    models,
    timingsMs,
  };
}
