// SERVER-ONLY link health implementation. Kept outside *.functions.ts so
// TanStack server-function splitting cannot remove helper references.

import { supabaseAdmin } from "../integrations/supabase/client.server.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";
import { fetchUpstreamWithTlsFallback } from "./m3u-vision-agent.server.ts";

export type ProbeResult = {
  ok: boolean;
  statusCode?: number;
  error?: string;
  transient?: boolean;
};

export type LinkHealthSummary = {
  checkedCount: number;
  activeCount: number;
  degradedCount: number;
  deadCount: number;
  promotedCount: number;
  details?: {
    id: string;
    url: string;
    ok: boolean;
    statusCode?: number;
    error?: string;
    status: "active" | "degraded" | "dead";
    failureCount: number;
    promoted: boolean;
  }[];
};

const PROBE_TIMEOUT_MS = 8500;

export async function probeUrl(url: string): Promise<ProbeResult> {
  let parsed: URL;
  try {
    parsed = validatePublicHttpUrl(url);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "URL engellendi" };
  }

  if (/youtube\.com|youtu\.be/i.test(url)) {
    try {
      const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
      const res = await fetch(oembed, { signal: AbortSignal.timeout(5500) });
      if (res.ok) return { ok: true, statusCode: res.status };
      if (res.status === 429 || res.status >= 500) {
        return { ok: true, statusCode: res.status, transient: true };
      }
      return { ok: false, statusCode: res.status, error: `YouTube HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "YouTube erişim hatası", transient: true };
    }
  }

  const cleanHeaders: Record<string, string> = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "*/*",
    "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.7",
  };
  const refererHeaders: Record<string, string> = {
    ...cleanHeaders,
    Referer: `${parsed.protocol}//${parsed.host}/`,
    Origin: `${parsed.protocol}//${parsed.host}`,
    Range: "bytes=0-16384",
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetchUpstreamWithTlsFallback(url, {
        method: "GET",
        headers: attempt === 0 ? cleanHeaders : refererHeaders,
        timeoutMs: PROBE_TIMEOUT_MS,
      });
      if (response.status >= 400) {
        if (attempt === 0) continue;
        // Do NOT kill live HLS streams on upstream header/geo/WAF limits from cloud datacenter IP
        if ([401, 403, 405, 406, 429].includes(response.status)) {
          return { ok: true, statusCode: response.status };
        }
        return { ok: false, statusCode: response.status, error: `HTTP ${response.status}` };
      }
      const ct = (response.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("text/html")) {
        if (attempt === 0) continue;
        const srv = (response.headers.get("server") || "").toLowerCase();
        if (srv.includes("cloudflare") || response.headers.get("cf-mitigated")) {
          return { ok: true, statusCode: response.status };
        }
        return { ok: false, statusCode: response.status, error: "HTML hata sayfası döndü" };
      }
      if (ct.includes("mpegurl") || /\.m3u8(\?|$)/i.test(parsed.pathname)) {
        const txt = await response.text().catch(() => "");
        if (!txt.includes("#EXT")) {
          if (attempt === 0) continue;
          return { ok: false, statusCode: response.status, error: "Geçersiz HLS manifest" };
        }
      }
      return { ok: true, statusCode: response.status };
    } catch (err) {
      if (attempt === 0) continue;
      return { ok: false, error: err instanceof Error ? err.message : "fetch failed", transient: true };
    }
  }
  return { ok: false, error: "Erişim başarısız", transient: true };
}

export async function runLinkHealthCheckCore(input: { limit: number; olderThanMinutes: number; includeDetails?: boolean }): Promise<LinkHealthSummary> {
  const threshold = new Date(Date.now() - input.olderThanMinutes * 60_000).toISOString();
  const { data: rows, error } = await supabaseAdmin
    .from("user_streams")
    .select("id,source_url,backup_urls,failure_count,status,last_checked_at,is_active,quarantine_reason,manual_lock,deleted_at")
    .is("deleted_at", null)
    .or(`last_checked_at.is.null,last_checked_at.lt.${threshold}`)
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(input.limit);

  if (error) throw new Error(error.message);

  const checked: NonNullable<LinkHealthSummary["details"]> = [];
  const concurrency = 10;
  const queue = [...(rows || [])] as any[];
  const workers = Array.from({ length: concurrency }).map(async () => {
    while (queue.length) {
      const row = queue.shift();
      if (!row || row.deleted_at) break;
      let probe = await probeUrl(row.source_url);
      let promoted = false;
      let activeUrl = row.source_url;
      let nextBackups: string[] | undefined;

      // Multi-verification: if primary fails, check backup URLs and promote working backup automatically
      if (!probe.ok && Array.isArray(row.backup_urls) && row.backup_urls.length > 0) {
        for (const candidate of row.backup_urls) {
          if (!candidate || candidate === row.source_url) continue;
          const bProbe = await probeUrl(String(candidate));
          if (bProbe.ok) {
            probe = bProbe;
            activeUrl = String(candidate);
            nextBackups = Array.from(new Set([...row.backup_urls.filter((u: string) => u !== activeUrl), row.source_url]));
            promoted = true;
            break;
          }
        }
      }

      const isLockedApproved = Boolean(row.manual_lock);
      const failureCount = probe.ok ? 0 : probe.transient ? (row.failure_count || 0) : (row.failure_count || 0) + 1;
      // Require 3 verified HTTP/manifest failures before declaring dead & quarantining; approved manual_lock streams are NEVER auto-quarantined
      const status: "active" | "degraded" | "dead" = probe.ok
        ? "active"
        : isLockedApproved || probe.transient
          ? "active"
          : failureCount >= 3
            ? "dead"
            : "degraded";

      const update: Record<string, unknown> = {
        status,
        failure_count: isLockedApproved ? 0 : failureCount,
        last_checked_at: new Date().toISOString(),
        last_error: probe.ok || isLockedApproved ? null : probe.error || `HTTP ${probe.statusCode || "?"}`,
        last_status_code: probe.statusCode || null,
        health_score: probe.ok || isLockedApproved ? 100 : Math.max(10, 100 - failureCount * 30),
      };
      if (promoted) {
        update.source_url = activeUrl;
        update.backup_urls = nextBackups;
        update.promoted_at = new Date().toISOString();
      }
      if (probe.ok && (!row.is_active || row.quarantine_reason)) {
        update.is_active = true;
        update.quarantine_reason = null;
        update.promoted_at = new Date().toISOString();
        promoted = true;
      }
      if (!probe.ok && !probe.transient && failureCount >= 3 && !isLockedApproved) {
        update.is_active = false;
        update.quarantine_reason = "link_health_failed";
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabaseAdmin as any).from("user_streams").update(update).eq("id", row.id);
      checked.push({
        id: row.id,
        url: activeUrl,
        ok: probe.ok,
        statusCode: probe.statusCode,
        error: probe.error,
        status,
        failureCount,
        promoted,
      });
    }
  });
  await Promise.all(workers);

  return {
    checkedCount: checked.length,
    activeCount: checked.filter((c) => c.status === "active").length,
    degradedCount: checked.filter((c) => c.status === "degraded").length,
    deadCount: checked.filter((c) => c.status === "dead").length,
    promotedCount: checked.filter((c) => c.promoted).length,
    ...(input.includeDetails ? { details: checked } : {}),
  };
}

export async function getHealthSummaryCore() {
  const { data, error } = await supabaseAdmin
    .from("user_streams")
    .select("status,category")
    .eq("is_active", true);
  if (error) throw new Error(error.message);
  const summary = { active: 0, degraded: 0, dead: 0, unknown: 0, total: 0 };
  for (const row of data || []) {
    summary.total++;
    const key = (row.status as keyof typeof summary) || "unknown";
    if (key in summary) summary[key]++;
  }
  return summary;
}
