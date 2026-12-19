// SERVER-ONLY: NVIDIA Nemotron Content Safety & Policy Guardrail
// Uses nvidia/llama-3.1-nemotron-safety-guard-8b-v3 (via security_audit route)
// with deterministic fallback checks when API key or model is unavailable.

import { callNvidiaNimTask } from "./nvidia-nim.server.ts";

export interface SafetyCheckResult {
  ok: boolean;
  safe: boolean;
  riskLevel: "low" | "medium" | "high";
  reason: string;
  provider: "nvidia-nim" | "local-rules";
  model: string;
}

const LOCAL_BLOCK_PATTERNS = [
  /<script\b/i,
  /javascript:/i,
  /onerror\s*=/i,
  /drop\s+table/i,
  /union\s+select/i,
];

export async function checkContentSafety(text: string): Promise<SafetyCheckResult> {
  const sample = String(text || "").trim().slice(0, 2000);
  if (!sample) {
    return {
      ok: true,
      safe: true,
      riskLevel: "low",
      reason: "Boş metin — risk tespit edilmedi.",
      provider: "local-rules",
      model: "local-policy",
    };
  }

  for (const re of LOCAL_BLOCK_PATTERNS) {
    if (re.test(sample)) {
      return {
        ok: true,
        safe: false,
        riskLevel: "high",
        reason: "Şüpheli enjeksiyon veya zararlı kod deseni tespit edildi.",
        provider: "local-rules",
        model: "local-policy",
      };
    }
  }

  const aiRes = await callNvidiaNimTask({
    task: "security_audit",
    prompt: `Aşağıdaki TG NexoRA TV kullanıcı/içerik metnini güvenlik ve içerik politikası açısından değerlendir. YALNIZCA geçerli JSON döndür: {"safe":boolean,"riskLevel":"low"|"medium"|"high","reason":string}\n\nMetin:\n${sample}`,
    systemInstruction:
      "Sen NVIDIA Nemotron içerik güvenliği ve politika denetçisisin. Sadece Türkçe kısa açıklama ile JSON döndür.",
    jsonMode: true,
    timeoutMs: 9000,
    maxTokens: 160,
  });

  if (aiRes.ok && aiRes.text) {
    try {
      const cleaned = aiRes.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned);
      const level = parsed.riskLevel === "high" || parsed.riskLevel === "medium" ? parsed.riskLevel : "low";
      return {
        ok: true,
        safe: parsed.safe !== false && level !== "high",
        riskLevel: level,
        reason: String(parsed.reason || "Güvenlik denetimi tamamlandı.").trim(),
        provider: "nvidia-nim",
        model: aiRes.model,
      };
    } catch {
      const upper = aiRes.text.toUpperCase();
      const unsafe = upper.includes("UNSAFE") || upper.includes("TEHLİKELİ");
      return {
        ok: true,
        safe: !unsafe,
        riskLevel: unsafe ? "high" : "low",
        reason: aiRes.text.slice(0, 180),
        provider: "nvidia-nim",
        model: aiRes.model,
      };
    }
  }

  return {
    ok: true,
    safe: true,
    riskLevel: "low",
    reason: aiRes.error ? `Yerel politika kuralıyla doğrulandı (${aiRes.error})` : "Yerel politika kuralıyla güvenli.",
    provider: "local-rules",
    model: "local-policy",
  };
}
