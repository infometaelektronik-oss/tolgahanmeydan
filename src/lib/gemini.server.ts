/**
 * NVIDIA NIM AI Client Proxy
 * Uses server-side proxy when invoked in browser to protect API secrets,
 * and direct NVIDIA NIM multi-model orchestrator on Node.js server.
 */

export async function callGemini(
  prompt: string,
  systemInstruction?: string,
  task: "quarantine" | "categorize" | "stream_health" | "epg" | "metadata" | "security_audit" | "executive_summary" | "assistant_ops" = "assistant_ops",
): Promise<string | null> {
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/ai/nvidia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, systemInstruction, task }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.text ?? null;
    } catch {
      return null;
    }
  }

  try {
    const serverModPath = ["./nvidia-nim", ".server.ts"].join("");
    const { callNvidiaNimTask } = await import(/* @vite-ignore */ serverModPath);
    const res = await callNvidiaNimTask({
      task,
      prompt,
      systemInstruction,
    });
    return res.text ?? null;
  } catch (e) {
    console.error("[NVIDIA NIM Server Proxy] Error:", e);
    return null;
  }
}
