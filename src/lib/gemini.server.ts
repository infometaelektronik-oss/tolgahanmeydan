/**
 * Google Cloud Gemini Integration
 * Uses server-side proxy when invoked in browser to protect API secrets,
 * and direct GoogleGenAI on Node.js server.
 */

export async function callGemini(
  prompt: string,
  systemInstruction?: string,
  task: "quarantine" | "categorize" | "stream_health" | "epg" | "metadata" | "security_audit" | "executive_summary" | "assistant_ops" = "assistant_ops",
): Promise<string | null> {
  // If running in browser, proxy through backend endpoint /api/gemini
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, systemInstruction, task }),
      });
      if (!res.ok) {
        return null;
      }
      const data = await res.json();
      return data?.text ?? null;
    } catch {
      return null;
    }
  }

  // Server side: route via OpenRouter flagship task distribution (with automatic Gemini fallback)
  try {
    const serverModPath = ["./openrouter", ".server.ts"].join("");
    const { callOpenRouterTask } = await import(/* @vite-ignore */ serverModPath);
    const res = await callOpenRouterTask({
      task,
      prompt,
      systemInstruction,
    });
    return res.text ?? null;
  } catch (e) {
    console.error("[AI Task Orchestrator Server] Error:", e);
    return null;
  }
}

