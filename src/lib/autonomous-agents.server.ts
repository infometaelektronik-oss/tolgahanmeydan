/**
 * Autonomous Multi-Agent Network & Safe Recovery Engine (NVIDIA NIM)
 * Strictly obeys `.agents/skills/tg-nexora-guardrails/SKILL.md`:
 * - NEVER deletes, hides, quarantines, renames, or reclassifies working streams.
 * - ALWAYS skips records with `manual_lock === true`.
 * - ONLY performs safe, non-destructive recovery (restoring falsely quarantined
 *   `low_quality_*` items and resetting bogus single-failure `dead` flags).
 * - Reports potential category, title, poster, or showcase improvements as
 *   read-only recommendations — zero silent mutations.
 */

import { loadStore, saveStore } from "../db/native-db.ts";
import { logAudit } from "./audit.server.ts";
import { upsertStreamsBatchToSql } from "./cloudsql-sync.server.ts";
import { callNvidiaNimTask, getNvidiaNimApiKey, type AiTaskDomain } from "./nvidia-nim.server.ts";
import { refineTurkishSubCategory } from "./turksat-expand.server.ts";

export type AgentReport = {
  agent: "NVIDIA Sağlık Kalkanı" | "NVIDIA Kategori Denetçisi" | "NVIDIA Başlık Denetçisi";
  model?: string;
  issue: string;
  solution: string;
  fixedCount: number;
  advisoryCount?: number;
  timestamp: string;
};

export type NetworkScanResult = {
  ok: boolean;
  totalIssuesFixed: number;
  totalAdvisories: number;
  reports: AgentReport[];
  recommendations: string[];
  notificationDispatched: boolean;
  reportMessage: string;
  aiDelegation?: Array<{ agent: string; task: AiTaskDomain; model: string; provider: string; summary: string }>;
};

const LINEAR_CINEMA_RE =
  /(^|\b)([şs]aban\s*tv|omaro\s*klam(\s*tv)?|vizon(\s*(action|komedi|dizi|aile|prime|west|gold|4k))?|anadolu\s*sinema|movie\s*(vizyon|yerli|platin|smart|türk|action|pl[au]s|family|comedy|classic)?|klam\s*tv(\s*2)?|sony\s*(türk|sinema|pembe|channel)|cine\s*\d|filmbox|film\s*screen|tabii\s*tv|tv4\b|bbc\s*first|sinema\s*tv|sine\s*tv|fil\s*tv|d[\s-]*smart\s*sinema|be[iı]n\s*movies|tivibu\s*sinema)(\b|$)/i;

const TITLE_NOISE_RE = /like Gecko\)[^,]+,|group-title="[^"]*",?|Safari\/\d+\.\d+\.\d+\.\d+/i;

/** Records an internal administrator notification in native store.notifications */
export function recordSystemNotification(title: string, message: string): void {
  const store = loadStore();
  if (!Array.isArray(store.notifications)) store.notifications = [];
  store.notifications.unshift({
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    message,
    type: "system",
    read: false,
    created_at: new Date().toISOString(),
  });
  if (store.notifications.length > 100) {
    store.notifications = store.notifications.slice(0, 100);
  }
  saveStore(store);
}

/**
 * Pure, testable safe-recovery pass over a list of streams.
 * Guarantees:
 * - Never changes category, sub_category, channel_group, title, source_url,
 *   poster_url, logo_url, or deactivates/quarantines/deletes any stream.
 * - Never mutates any record with `manual_lock === true` or `deleted_at`.
 * - Only restores falsely quarantined `low_quality_*` streams and clears
 *   transient `dead` markers with `failure_count < 2`.
 */
export function runSafeAutonomousPass(
  streams: any[],
  homeRows: any[] = [],
  nowIso = new Date().toISOString(),
): {
  touchedStreams: any[];
  rescuedCount: number;
  categoryAdvisories: number;
  titleAdvisories: number;
  posterAdvisories: number;
  homeRowAdvisories: number;
  recommendations: string[];
} {
  const touchedStreams: any[] = [];
  let rescuedCount = 0;
  let categoryAdvisories = 0;
  let titleAdvisories = 0;
  let posterAdvisories = 0;
  let homeRowAdvisories = 0;
  const recommendations: string[] = [];

  const categorySamples: string[] = [];
  const titleSamples: string[] = [];

  for (const s of streams) {
    if (!s || s.deleted_at) continue;

    // 1. Safe-only rescue: NEVER touch locked records
    if (!s.manual_lock) {
      let modified = false;

      if (typeof s.quarantine_reason === "string" && s.quarantine_reason.startsWith("low_quality")) {
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.last_error = null;
        s.updated_at = nowIso;
        modified = true;
      } else if (s.status === "dead" && (s.failure_count || 0) < 2 && !s.quarantine_reason) {
        s.status = "degraded";
        s.is_active = true;
        s.updated_at = nowIso;
        modified = true;
      }

      if (modified) {
        rescuedCount++;
        touchedStreams.push(s);
      }
    }

    // 2. Read-only advisory checks (NO mutations!)
    if (!s.manual_lock) {
      if (!s.poster_url && !s.logo_url && (s.category === "Movies" || s.category === "Series")) {
        posterAdvisories++;
      }

      const url = String(s.source_url || "").toLowerCase();
      const title = String(s.title || "");
      const isLinearUrl = /\.m3u8(\?|$)/i.test(url) || /:\d{2,5}\/stream\//i.test(url);
      if (
        (s.category === "Movies" || s.category === "Series") &&
        (isLinearUrl || LINEAR_CINEMA_RE.test(title)) &&
        !/youtube\.com|youtu\.be|\.mp4(\?|$)/i.test(url) &&
        !(s.id && (String(s.id).startsWith("tr-dizi-") || String(s.id).startsWith("series-")))
      ) {
        categoryAdvisories++;
        if (categorySamples.length < 3) categorySamples.push(title);
      } else if (s.category === "Live TV" && !s.is_foreign) {
        const refined = refineTurkishSubCategory(title, s.channel_group, s.sub_category);
        if (refined && refined !== s.sub_category && s.sub_category !== "Sinema" && s.sub_category !== "Yabancı Sinema") {
          categoryAdvisories++;
        }
      }

      if (TITLE_NOISE_RE.test(title)) {
        titleAdvisories++;
        if (titleSamples.length < 3) titleSamples.push(title.slice(0, 40));
      }
    }
  }

  for (const r of homeRows) {
    if (r && (!r.max_items || r.max_items < 20)) {
      homeRowAdvisories++;
    }
  }

  if (categoryAdvisories > 0) {
    recommendations.push(
      `Rapor-only: ${categoryAdvisories} yayında kategori/alt-kategori gözden geçirme önerisi var${categorySamples.length ? ` (ör. ${categorySamples.join(", ")})` : ""}. Otomatik taşıma kapalı.`,
    );
  }
  if (titleAdvisories > 0) {
    recommendations.push(
      `Rapor-only: ${titleAdvisories} yayında başlık gürültüsü tespit edildi${titleSamples.length ? ` (ör. ${titleSamples.join(", ")})` : ""}. Otomatik yeniden adlandırma kapalı.`,
    );
  }
  if (posterAdvisories > 0) {
    recommendations.push(`Rapor-only: ${posterAdvisories} Film/Dizi kaydında afiş/logo eksik. Mevcut görseller korunuyor.`);
  }
  if (homeRowAdvisories > 0) {
    recommendations.push(`Rapor-only: ${homeRowAdvisories} ana sayfa satırının max_items değeri 20'nin altında.`);
  }

  return {
    touchedStreams,
    rescuedCount,
    categoryAdvisories,
    titleAdvisories,
    posterAdvisories,
    homeRowAdvisories,
    recommendations,
  };
}

/**
 * Runs the guarded NVIDIA NIM Multi-Agent Network in safe mode:
 * 1. NVIDIA Sağlık Kalkanı (Safe rescue of falsely quarantined working streams only)
 * 2. NVIDIA Kategori Denetçisi (Read-only audit — ZERO automatic category changes)
 * 3. NVIDIA Başlık Denetçisi (Read-only audit — ZERO automatic title rewrites)
 */
export async function runAutonomousAgentNetwork(): Promise<NetworkScanResult> {
  const store = loadStore(true);
  const streams = store.user_streams || [];
  const homeRows = Array.isArray(store.home_rows) ? store.home_rows : [];
  const now = new Date().toISOString();

  const pass = runSafeAutonomousPass(streams, homeRows, now);
  const reports: AgentReport[] = [];

  if (pass.rescuedCount > 0 || pass.posterAdvisories > 0) {
    reports.push({
      agent: "NVIDIA Sağlık Kalkanı",
      issue: `${pass.rescuedCount} hatalı karantina/tek-hata yayını kurtarıldı${pass.posterAdvisories > 0 ? `, ${pass.posterAdvisories} eksik afiş raporlandı` : ""}`,
      solution: "Çalışan yayınlar ve kilitli kayıtlar korunarak yalnızca yanlış karantinalar geri açıldı",
      fixedCount: pass.rescuedCount,
      advisoryCount: pass.posterAdvisories,
      timestamp: now,
    });
  }

  if (pass.categoryAdvisories > 0 || pass.homeRowAdvisories > 0) {
    reports.push({
      agent: "NVIDIA Kategori Denetçisi",
      issue: `${pass.categoryAdvisories} kategori önerisi, ${pass.homeRowAdvisories} vitrin satırı uyarısı tespit edildi`,
      solution: "Koruma kalkanı aktif: Hiçbir yayın otomatik taşınmadı veya yeniden kategorilenmedi (yalnızca rapor)",
      fixedCount: 0,
      advisoryCount: pass.categoryAdvisories + pass.homeRowAdvisories,
      timestamp: now,
    });
  }

  if (pass.titleAdvisories > 0) {
    reports.push({
      agent: "NVIDIA Başlık Denetçisi",
      issue: `${pass.titleAdvisories} yayında kazıma etiketi/başlık gürültüsü tespit edildi`,
      solution: "Koruma kalkanı aktif: Hiçbir başlık otomatik değiştirilmedi (yalnızca rapor)",
      fixedCount: 0,
      advisoryCount: pass.titleAdvisories,
      timestamp: now,
    });
  }

  if (pass.touchedStreams.length > 0) {
    saveStore(store);
    await upsertStreamsBatchToSql(pass.touchedStreams).catch(() => 0);
  }

  const totalFixed = pass.rescuedCount;
  const totalAdvisories =
    pass.categoryAdvisories + pass.titleAdvisories + pass.posterAdvisories + pass.homeRowAdvisories;

  // Cooperative NVIDIA NIM Multi-Model Read-Only Verification
  const aiDelegation: Array<{ agent: string; task: AiTaskDomain; model: string; provider: string; summary: string }> = [];
  if (getNvidiaNimApiKey()) {
    const activeCount = streams.filter((s: any) => !s.deleted_at && s.is_active !== false && !s.quarantine_reason).length;
    const quarantinedCount = streams.filter((s: any) => !s.deleted_at && (s.is_active === false || Boolean(s.quarantine_reason))).length;
    const brokenCount = streams.filter((s: any) => !s.deleted_at && (s.status === "dead" || (s.failure_count || 0) >= 2)).length;

    const snapshotPrompt = `Koruma modu: AÇIK (çalışan yayınlara ve kilitli kayıtlara dokunulmaz). Aktif yayın: ${activeCount}, Karantina: ${quarantinedCount}, Bozuk işaretli: ${brokenCount}, Güvenli kurtarılan: ${totalFixed}, Salt-okunur öneri: ${totalAdvisories} (Kategori: ${pass.categoryAdvisories}, Başlık: ${pass.titleAdvisories}, Afiş: ${pass.posterAdvisories}). Kısa 1-2 cümle Türkçe teknik değerlendirme yaz.`;

    const checks: Array<{ agent: AgentReport["agent"]; task: AiTaskDomain; role: string }> = [
      { agent: "NVIDIA Sağlık Kalkanı", task: "stream_health", role: "Yayın Sağlığı Denetimi" },
      { agent: "NVIDIA Kategori Denetçisi", task: "quarantine", role: "Karantina & Koruma Denetimi" },
      { agent: "NVIDIA Başlık Denetçisi", task: "categorize", role: "Salt-Okunur Kategori & Başlık Denetimi" },
    ];

    const settled = await Promise.allSettled(
      checks.map((c) =>
        callNvidiaNimTask({
          task: c.task,
          prompt: `${c.role}: ${snapshotPrompt}`,
          systemInstruction:
            "Sen TG NexoRA TV koruma kalkanlı otonom denetçisisin. Çalışan yayınları silme/taşıma önerme; en fazla 2 kısa Türkçe cümleyle değerlendir.",
          timeoutMs: 8000,
          maxTokens: 160,
        }).then((res) => ({ check: c, res })),
      ),
    );

    for (const item of settled) {
      if (item.status === "fulfilled" && item.value.res.ok && item.value.res.text) {
        aiDelegation.push({
          agent: item.value.check.agent,
          task: item.value.check.task,
          model: item.value.res.model,
          provider: item.value.res.provider,
          summary: item.value.res.text,
        });
      }
    }

    for (const r of reports) {
      const match = aiDelegation.find((d) => d.agent === r.agent);
      if (match) r.model = match.model;
    }
  }

  const aiTag =
    aiDelegation.length > 0
      ? ` [NVIDIA NIM: ${Array.from(new Set(aiDelegation.map((d) => d.model))).slice(0, 3).join(", ")}]`
      : "";

  const reportMessage =
    totalFixed > 0
      ? `Koruma kalkanı devrede: ${totalFixed} yanlış karantina yayını güvenle kurtarıldı, ${totalAdvisories} salt-okunur öneri raporlandı (hiçbir çalışan yayın değiştirilmedi/silinmedi).${aiTag}`
      : `Koruma kalkanı devrede: Tüm çalışan yayınlar ve kilitli kayıtlar dokunulmaz korundu (${totalAdvisories} salt-okunur öneri).${aiTag}`;

  recordSystemNotification("NVIDIA Otonom Koruma Raporu", reportMessage);

  await logAudit({
    action: "autonomous.agents_run",
    source: "autonomous_network",
    level: totalFixed > 0 ? "success" : "info",
    message: reportMessage,
    meta: { totalFixed, totalAdvisories, reports, recommendations: pass.recommendations, aiDelegation },
  });

  return {
    ok: true,
    totalIssuesFixed: totalFixed,
    totalAdvisories,
    reports,
    recommendations: pass.recommendations,
    notificationDispatched: true,
    reportMessage,
    ...(aiDelegation.length > 0 ? { aiDelegation } : {}),
  };
}
