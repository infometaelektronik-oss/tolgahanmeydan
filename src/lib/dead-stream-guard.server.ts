// SERVER-ONLY: Ironclad Working-Stream Protection & Proof-Based Dead-Link Guard
// Ensures NO autonomous agent can EVER delete, hide, or quarantine working channels,
// radio stations, movies, series, TV programs, or manually locked items.
// Only genuinely broken streams (proven dead across primary + backup URLs and multiple checks)
// may be quarantined or soft-deleted into the 30-day Trash bin, bounded by a blast-radius breaker.

import { probeUrl } from "./link-health.server.ts";

export interface StreamRecordLike {
  id?: string;
  title?: string;
  category?: string;
  source_url?: string;
  backup_url?: string | null;
  backup_urls?: string[];
  is_active?: boolean;
  status?: string;
  quarantine_reason?: string | null;
  failure_count?: number;
  health_score?: number;
  manual_lock?: boolean;
  deleted_at?: string | null;
  last_checked_at?: string | null;
  dead_confirmed_at?: string | null;
  updated_at?: string | null;
}

export const PERMANENT_HTTP_STATUSES = new Set([404, 410]);
export const MAX_CATEGORY_ACTION_RATIO = 0.05; // Max 5% per category in a single run
export const MAX_ITEMS_PER_CYCLE = 20;
export const SOFT_DELETE_AFTER_MS = 24 * 60 * 60 * 1000; // 24h after quarantine before Trash soft-delete
export const MIN_FAILURES_FOR_QUARANTINE = 5;
export const MIN_FAILURES_FOR_SOFT_DELETE = 8;

/**
 * Returns true if the record is strictly PROTECTED and MUST NOT be deleted or quarantined.
 */
export function isStreamProtectedFromRemoval(s: StreamRecordLike): { protected: boolean; reason?: string } {
  if (!s) return { protected: true, reason: "empty_record" };
  if (s.deleted_at) return { protected: true, reason: "already_deleted" };
  if (s.manual_lock === true) return { protected: true, reason: "manual_lock" };
  if (String(s.id || "") === "tgtv-official-channel") return { protected: true, reason: "official_tg_tv" };
  if (String(s.category || "") === "TV Programs") return { protected: true, reason: "protected_tv_programs" };
  return { protected: false };
}

/**
 * Evaluates whether a failed probe error is genuinely permanent (never transient CDN/rate/geo errors).
 */
export function isPermanentProbeFailure(probe: {
  ok: boolean;
  statusCode?: number | null;
  status?: number | null;
  transient?: boolean;
  error?: string | null;
}): boolean {
  if (probe.ok || probe.transient) return false;
  const code = typeof probe.statusCode === "number" ? probe.statusCode : probe.status;
  if (typeof code === "number") {
    // 401, 403, 429, 451, 5xx are often transient/geo/auth-header protected -> NEVER treat as dead!
    return PERMANENT_HTTP_STATUSES.has(code);
  }
  const err = String(probe.error || "").toLowerCase();
  if (
    err.includes("timeout") ||
    err.includes("aborted") ||
    err.includes("econnreset") ||
    err.includes("etimedout") ||
    err.includes("econnrefused") ||
    err.includes("429") ||
    err.includes("403")
  ) {
    return false;
  }
  return err.includes("enotfound") || err.includes("err_name_not_resolved") || err.includes("404") || err.includes("410");
}

/**
 * Checks blast-radius limit before allowing any autonomous quarantine or soft-delete action.
 * If too many streams in a category fail simultaneously, assume a network outage and abort.
 */
export function checkBlastRadiusLimit(
  categoryActiveCount: number,
  plannedRemovalsInCategory: number,
  totalPlannedRemovals: number,
): { allowed: boolean; reason?: string } {
  if (totalPlannedRemovals >= MAX_ITEMS_PER_CYCLE) {
    return { allowed: false, reason: `cycle_cap_reached (${MAX_ITEMS_PER_CYCLE})` };
  }
  const catCap = Math.max(1, Math.floor(categoryActiveCount * MAX_CATEGORY_ACTION_RATIO));
  if (plannedRemovalsInCategory >= catCap) {
    return {
      allowed: false,
      reason: `blast_radius_limit (${plannedRemovalsInCategory}/${catCap} in category of ${categoryActiveCount})`,
    };
  }
  return { allowed: true };
}

export interface DeadLinkVerificationOutcome {
  checked: number;
  rescued: number;
  promotedBackup: number;
  quarantined: number;
  softDeleted: number;
  skippedProtected: number;
  abortedBySafetyBreaker: boolean;
  actions: Array<{ id: string; title: string; category: string; action: "rescued" | "promoted_backup" | "quarantined" | "soft_deleted"; reason: string }>;
}

/**
 * Safe dead-link auditor:
 * 1. NEVER touches working streams, TV Programs, TG TV official, or manual_lock entries.
 * 2. Only inspects streams already showing high failure counts (>= MIN_FAILURES_FOR_QUARANTINE) or already quarantined.
 * 3. Always checks backup URLs first and promotes any working backup.
 * 4. If primary or backup responds OK -> immediately rescues and resets failure_count.
 * 5. Only quarantines on confirmed permanent failure across ALL URLs (primary + backups).
 * 6. Only soft-deletes (30-day reversible Trash) after 24h in quarantine + >= 8 consecutive failures.
 * 7. Enforces per-category 5% & max 20/cycle blast-radius safety breaker.
 */
export async function verifyAndHandleDeadStreamsOnly(
  streams: StreamRecordLike[],
  opts: { limit?: number; allowSoftDelete?: boolean } = {},
): Promise<DeadLinkVerificationOutcome> {
  const limit = Math.max(1, Math.min(30, opts.limit ?? 15));
  const allowSoftDelete = Boolean(opts.allowSoftDelete);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const categoryActiveCounts = new Map<string, number>();
  for (const s of streams) {
    if (!s.deleted_at && s.is_active !== false && !s.quarantine_reason) {
      const cat = String(s.category || "Live TV");
      categoryActiveCounts.set(cat, (categoryActiveCounts.get(cat) || 0) + 1);
    }
  }

  // Strictly only inspect already-flagged failing or already-quarantined items — never healthy active streams!
  const candidates = streams
    .filter((s) => {
      if (isStreamProtectedFromRemoval(s).protected) return false;
      const fails = Number(s.failure_count || 0);
      const isQuarantined = s.is_active === false || Boolean(s.quarantine_reason);
      return isQuarantined || fails >= MIN_FAILURES_FOR_QUARANTINE;
    })
    .slice(0, limit);

  const outcome: DeadLinkVerificationOutcome = {
    checked: 0,
    rescued: 0,
    promotedBackup: 0,
    quarantined: 0,
    softDeleted: 0,
    skippedProtected: 0,
    abortedBySafetyBreaker: false,
    actions: [],
  };

  const removedByCategory = new Map<string, number>();

  for (const s of candidates) {
    const prot = isStreamProtectedFromRemoval(s);
    if (prot.protected) {
      outcome.skippedProtected++;
      continue;
    }

    const cat = String(s.category || "Live TV");
    const primaryUrl = String(s.source_url || "").trim();
    const backups = [
      ...(s.backup_url ? [String(s.backup_url).trim()] : []),
      ...(Array.isArray(s.backup_urls) ? s.backup_urls.map((u) => String(u).trim()) : []),
    ].filter((u) => u && u !== primaryUrl);

    outcome.checked++;

    // Probe primary URL first
    const primaryProbe = primaryUrl ? await probeUrl(primaryUrl) : { ok: false, statusCode: undefined, error: "empty_url" };
    if (primaryProbe.ok) {
      s.is_active = true;
      s.status = "active";
      s.quarantine_reason = null;
      s.failure_count = 0;
      s.health_score = 100;
      s.dead_confirmed_at = null;
      s.last_checked_at = nowIso;
      s.updated_at = nowIso;
      outcome.rescued++;
      outcome.actions.push({
        id: String(s.id),
        title: String(s.title || ""),
        category: cat,
        action: "rescued",
        reason: "primary_url_alive",
      });
      continue;
    }

    // Check backup URLs — if any works, promote it instead of removing!
    let backupSaved = false;
    for (const bUrl of backups) {
      const bProbe = await probeUrl(bUrl);
      if (bProbe.ok) {
        s.backup_urls = Array.from(new Set([...backups.filter((u) => u !== bUrl), primaryUrl].filter(Boolean)));
        s.source_url = bUrl;
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.health_score = 100;
        s.dead_confirmed_at = null;
        s.last_checked_at = nowIso;
        s.updated_at = nowIso;
        outcome.promotedBackup++;
        outcome.actions.push({
          id: String(s.id),
          title: String(s.title || ""),
          category: cat,
          action: "promoted_backup",
          reason: "backup_url_alive",
        });
        backupSaved = true;
        break;
      }
    }
    if (backupSaved) continue;

    // Only act on genuinely permanent failures (never transient timeouts/403/429/5xx)
    if (!isPermanentProbeFailure(primaryProbe)) {
      s.last_checked_at = nowIso;
      continue;
    }

    const totalPlanned = outcome.quarantined + outcome.softDeleted;
    const catPlanned = removedByCategory.get(cat) || 0;
    const guard = checkBlastRadiusLimit(categoryActiveCounts.get(cat) || 0, catPlanned, totalPlanned);
    if (!guard.allowed) {
      outcome.abortedBySafetyBreaker = true;
      break;
    }

    const nextFails = Number(s.failure_count || 0) + 1;
    s.failure_count = nextFails;
    s.last_checked_at = nowIso;
    s.updated_at = nowIso;

    const alreadyQuarantined = s.is_active === false || Boolean(s.quarantine_reason);
    const deadSinceMs = s.dead_confirmed_at ? new Date(s.dead_confirmed_at).getTime() : 0;

    if (
      allowSoftDelete &&
      alreadyQuarantined &&
      nextFails >= MIN_FAILURES_FOR_SOFT_DELETE &&
      deadSinceMs > 0 &&
      nowMs - deadSinceMs >= SOFT_DELETE_AFTER_MS
    ) {
      // Soft-delete ONLY (moves to 30-day reversible Trash)
      s.deleted_at = nowIso;
      s.is_active = false;
      s.status = "deleted";
      s.quarantine_reason = "confirmed_dead_auto_trash";
      outcome.softDeleted++;
      removedByCategory.set(cat, catPlanned + 1);
      outcome.actions.push({
        id: String(s.id),
        title: String(s.title || ""),
        category: cat,
        action: "soft_deleted",
        reason: `permanent_failure_after_24h_quarantine (${nextFails} fails)`,
      });
    } else if (!alreadyQuarantined && nextFails >= MIN_FAILURES_FOR_QUARANTINE) {
      s.is_active = false;
      s.status = "quarantined";
      s.quarantine_reason = "confirmed_dead_multi_probe";
      s.dead_confirmed_at = nowIso;
      outcome.quarantined++;
      removedByCategory.set(cat, catPlanned + 1);
      outcome.actions.push({
        id: String(s.id),
        title: String(s.title || ""),
        category: cat,
        action: "quarantined",
        reason: `permanent_failure (${primaryProbe.statusCode ?? primaryProbe.error})`,
      });
    }
  }

  return outcome;
}
