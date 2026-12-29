/**
 * Nomos-Style Zero-Delete Action Guardrail (inspired by NVIDIA/Nomos)
 *
 * Enforces a hard blast-radius boundary across all autonomous AI agents,
 * background workers, consortium audits, and quality routines:
 * - Autonomous deletion of catalog rows (`autonomous_streams`) is strictly FORBIDDEN.
 * - Flagged, dead, duplicate, blocked, or short-clip rows are safely quarantined
 *   or marked inactive (`is_active = 0`) so nothing is ever silently lost.
 * - Aggressive read/discovery/crawl operations remain fully enabled.
 */

export const NOMOS_ZERO_DELETE_POLICY = {
  id: "nomos_zero_delete_v1",
  allowAutonomousStreamDelete: false,
  allowAutonomousDiscovery: true,
  leadDiscoveryModel: "qwen/qwen4-35b-a3b",
  discoveryFallbacks: ["poolside/laguna-xs-2.1"],
} as const;

export type NomosActionKind =
  | "discover_url"
  | "enqueue_crawl"
  | "classify_stream"
  | "quarantine_stream"
  | "mark_inactive"
  | "delete_stream";

export interface NomosActionDecision {
  allowed: boolean;
  substituteAction: NomosActionKind;
  reason: string;
}

export function evaluateAutonomousAction(action: NomosActionKind): NomosActionDecision {
  if (action === "delete_stream") {
    return {
      allowed: false,
      substituteAction: "quarantine_stream",
      reason: "Nomos Sıfır-Silme Kalkanı: Otonom ajanların ve arka plan işçilerinin yayın silmesi yasaktır; kayıt pasif/karantina durumuna alınır.",
    };
  }
  return {
    allowed: true,
    substituteAction: action,
    reason: "Eylem Nomos politikasına uygundur.",
  };
}

export function formatNomosQuarantineReason(rawReason: string): string {
  const clean = String(rawReason || "Otomatik inceleme").trim();
  if (clean.includes("Nomos")) return clean;
  return `${clean} [Nomos Kalkanı: Silinmeden korundu]`;
}
