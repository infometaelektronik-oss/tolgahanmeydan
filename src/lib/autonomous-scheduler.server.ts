// SERVER-ONLY: Unified 7/24 Autonomous AI Agents Scheduler for ALL Admin Tabs
// No Vite path aliases — safe for direct Node ESM execution (`node server.ts`).

import { loadStore, saveStore } from "../db/native-db.ts";
import { getKvSetting, recordAgentRun, setKvSetting, upsertStreamsBatchToSql, deleteStreamsFromSql } from "./cloudsql-sync.server.ts";
import { buildAdminOverview, applySuggestedLogos, runBrokenLinkScan, suggestMissingChannelLogos } from "./admin-agents.server.ts";
import { recordSystemNotification, runAutonomousAgentNetwork } from "./autonomous-agents.server.ts";
import { probeUrl } from "./link-health.server.ts";
import { callNvidiaNimTask, type AiTaskDomain } from "./nvidia-nim.server.ts";
import { sweepExpiredCustomers } from "./customers.server.ts";
import { logAudit } from "./audit.server.ts";
import { expandVerifiedTurkishChannels, auditYouTubeEmbeds } from "./turksat-expand.server.ts";
import { recordDeletedStreams } from "./deleted-blocklist.server.ts";

export const ALL_ADMIN_TABS = [
  "overview",
  "health",
  "channels",
  "cards",
  "episodes",
  "sources",
  "epg",
  "home",
  "layout",
  "inspector",
  "wall",
  "trash",
  "customers",
  "agents",
  "autonomous",
  "smart",
  "backup",
  "logs",
  "monitor",
  "rules",
  "roles",
  "security",
] as const;

export type AdminTabScope = (typeof ALL_ADMIN_TABS)[number];

const TOGGLES_KV_KEY = "agent_24_7_toggles";

export type TabAgentResult = {
  ok: boolean;
  tabScope: string;
  agentName: string;
  scannedCount: number;
  fixedCount: number;
  summary: string;
  recommendations: string[];
  aiPowered: boolean;
  executedAt: string;
};

const TAB_AGENT_NAMES: Record<string, string> = {
  overview: "Genel Merkez Otonom Ajanı",
  health: "Yayın & Altyapı Sağlık Ajanı",
  channels: "Kanal & Logo Tamamlayıcı Ajan",
  cards: "Kart & Yayın Kalibre Ajanı",
  episodes: "Dizi & Bölüm İndeks Ajanı",
  sources: "Kaynak & M3U8 Kazıma Ajanı",
  epg: "EPG & Yayın Akışı Ajanı",
  home: "Ana Sayfa Vitrin Ajanı",
  layout: "Düzen & Tasarım Ajanı",
  inspector: "Link & YouTube Denetçi Ajan",
  wall: "Canlı Duvar İzleme Ajanı",
  trash: "Geri Dönüşüm & Temizlik Ajanı",
  customers: "Müşteri & Abonelik Kesim Ajanı",
  agents: "Çoklu Yapay Zeka Orkestra Ajanı",
  autonomous: "7/24 Otonom Tarama Ajanı",
  smart: "Akıllı Sınıflandırma & Onarım Ajanı",
  backup: "Yedekleme & Cloud SQL Senkron Ajanı",
  logs: "Denetim & Alarm Ajanı",
  monitor: "Sunucu & Bant Genişliği Ajanı",
  rules: "Otomasyon Kuralları Ajanı",
  roles: "Yetki & RBAC Denetim Ajanı",
  security: "Siber Güvenlik & Oturum Ajanı",
};

export async function getTabAgentToggles(): Promise<Record<string, boolean>> {
  const saved = await getKvSetting<Record<string, boolean>>(TOGGLES_KV_KEY, {});
  const merged: Record<string, boolean> = {};
  for (const tab of ALL_ADMIN_TABS) {
    // Safe-by-default: background catalog agents are OFF unless explicitly enabled by admin.
    merged[tab] = saved?.[tab] === true;
  }
  return merged;
}

export async function setTabAgentToggle(tabScope: string, enabled: boolean): Promise<Record<string, boolean>> {
  const current = await getTabAgentToggles();
  current[tabScope] = Boolean(enabled);
  await setKvSetting(TOGGLES_KV_KEY, current);
  return current;
}

const TAB_AI_TASK_MAP: Record<string, AiTaskDomain> = {
  overview: "executive_summary",
  health: "stream_health",
  channels: "categorize",
  cards: "categorize",
  episodes: "metadata",
  sources: "categorize",
  epg: "epg",
  home: "categorize",
  layout: "assistant_ops",
  inspector: "quarantine",
  wall: "stream_health",
  trash: "assistant_ops",
  customers: "assistant_ops",
  agents: "executive_summary",
  autonomous: "stream_health",
  smart: "stream_health",
  backup: "executive_summary",
  logs: "security_audit",
  monitor: "stream_health",
  rules: "quarantine",
  roles: "security_audit",
  security: "security_audit",
};

async function generateOptionalAiAdvice(
  agentName: string,
  tabScope: string,
  metricsSummary: string,
): Promise<{ text: string | null; aiPowered: boolean; model?: string }> {
  try {
    const task = TAB_AI_TASK_MAP[tabScope] || "assistant_ops";
    const res = await callNvidiaNimTask({
      task,
      prompt: `TG NexoRA TV yönetim panelinin "${tabScope}" sekmesindeki ${agentName} için kısa (en fazla 3 madde) teknik aksiyon önerisi yaz:\n${metricsSummary}`,
      systemInstruction: "Sen TG NexoRA TV 7/24 otonom sistem ajanısın. Kısa, net, teknik Türkçe öneriler yaz.",
      timeoutMs: 8000,
      maxTokens: 320,
    });
    return {
      text: res.ok && res.text ? res.text : null,
      aiPowered: Boolean(res.ok && res.text),
      model: res.ok ? res.model : undefined,
    };
  } catch {
    return { text: null, aiPowered: false };
  }
}

export async function runTabAgent(
  tabScope: string,
  opts: { triggerMode?: "manual" | "scheduler"; runDeepProbe?: boolean; skipAiAdvice?: boolean } = {},
): Promise<TabAgentResult> {
  const agentName = TAB_AGENT_NAMES[tabScope] || `Otonom Ajan (${tabScope})`;
  const store = loadStore(true);
  const streams = store.user_streams || [];
  let scannedCount = 0;
  let fixedCount = 0;
  let summary = "";
  const recommendations: string[] = [];

  try {
    switch (tabScope) {
      case "channels": {
        const missingReport = suggestMissingChannelLogos(40);
        scannedCount = missingReport.totalMissing;
        const toApply = missingReport.suggestions.slice(0, 25).map((s) => ({
          id: s.id,
          logoUrl: s.suggestedLogo,
        }));
        if (toApply.length > 0) {
          const applied = await applySuggestedLogos(toApply, "7/24-Kanal-Ajanı");
          fixedCount = applied.applied;
        }
        summary = `${scannedCount} eksik logolu kanal tarandı, ${fixedCount} yayıncı logosu otomatik eşleştirildi.`;
        recommendations.push("Eşleşmeyen özel kanallar için Yönetim -> Kanal Logoları sekmesinden PNG/WebP yükleyebilirsiniz.");
        break;
      }

      case "inspector": {
        const ytAudit = await auditYouTubeEmbeds({
          limit: opts.runDeepProbe ? 100 : 40,
          category: "vod",
          includeEpisodes: true,
        });
        const linkScan = await runBrokenLinkScan({ limit: opts.runDeepProbe ? 25 : 12 });
        const { verifyAndHandleDeadStreamsOnly } = await import("./dead-stream-guard.server.ts");
        const freshStore = loadStore(true);
        const guardOutcome = await verifyAndHandleDeadStreamsOnly(freshStore.user_streams || [], {
          limit: opts.runDeepProbe ? 20 : 12,
          allowSoftDelete: true,
        });
        if (guardOutcome.rescued > 0 || guardOutcome.promotedBackup > 0 || guardOutcome.quarantined > 0 || guardOutcome.softDeleted > 0) {
          saveStore(freshStore);
          const touchedIds = new Set(guardOutcome.actions.map((a) => a.id));
          const touchedRows = (freshStore.user_streams || []).filter((s: any) => touchedIds.has(String(s.id)));
          if (touchedRows.length > 0) {
            await upsertStreamsBatchToSql(touchedRows).catch(() => 0);
          }
        }
        scannedCount = ytAudit.scanned + ytAudit.episodesScanned + linkScan.scanned + guardOutcome.checked;
        fixedCount =
          ytAudit.restored +
          guardOutcome.rescued +
          guardOutcome.promotedBackup +
          guardOutcome.quarantined +
          guardOutcome.softDeleted;
        summary = `Koruma kalkanlı denetim: ${guardOutcome.rescued + guardOutcome.promotedBackup + ytAudit.restored} çalışan yayın kurtarıldı/yedekten açıldı, ${guardOutcome.quarantined} kesin ölü link karantinaya alındı, ${guardOutcome.softDeleted} 24s+ ölü kayıt Çöp Kutusuna taşındı.${guardOutcome.abortedBySafetyBreaker ? " (Sigorta limiti devrede — toplu işlem durduruldu)" : ""}`;
        recommendations.push("Çalışan yayınlar, TV Programları ve kilitli kayıtlar koruma kalkanıyla dokunulmaz tutuldu.");
        break;
      }

      case "customers": {
        const expired = await sweepExpiredCustomers();
        scannedCount = Math.max(1, expired);
        fixedCount = expired;
        summary = `Müşteri abonelik denetimi tamamlandı: Süresi dolan ${expired} üyelik anında kesildi ve oturumları sonlandırıldı.`;
        recommendations.push("Satış/Kapı Kilidi modunu Müşteri Yönetimi üst çubuğundan tek tıkla açıp kapatabilirsiniz.");
        break;
      }

      case "sources": {
        if (opts.runDeepProbe) {
          const exp = await expandVerifiedTurkishChannels({ maxNew: 30, probeLimit: 60 });
          scannedCount = exp.probed;
          fixedCount = exp.added;
          summary = `Türksat/TR kaynak taraması: ${exp.probed} aday denendi, ${exp.added} doğrulanmış canlı Türk kanalı eklendi (yabancı kanallara dokunulmadı).`;
        } else {
          const activeTr = streams.filter((s: any) => !s.deleted_at && !s.is_foreign && s.is_active !== false).length;
          const activeForeign = streams.filter((s: any) => !s.deleted_at && s.is_foreign && s.is_active !== false).length;
          scannedCount = streams.length;
          summary = `Katalog dengesi doğrulandı: ${activeTr} Türk/Ulusal ve ${activeForeign} Yabancı kanal korunuyor.`;
          recommendations.push("'Şimdi Tara / Onar' ile canlı HTTP doğrulamalı yeni Türksat kanalları çekilebilir.");
        }
        break;
      }

      case "epg": {
        const { getLiveEpgScheduleData } = await import("./epg.server.ts");
        const { getAllTGTVCurrentData } = await import("./tgtv-schedule.server.ts");
        const tgTv = getAllTGTVCurrentData();
        const tgCount = Object.keys(tgTv.items || {}).length;
        const epg = await getLiveEpgScheduleData(Boolean(opts.runDeepProbe));
        const freshStore = loadStore();
        const xmlSourcesCount = Array.isArray(freshStore.epg_sources) ? freshStore.epg_sources.length : 0;
        scannedCount = (epg.channels?.length || 0) + tgCount;
        fixedCount = opts.runDeepProbe ? scannedCount : 0;
        summary = `Canlı EPG senkronu: ${epg.channels?.length || 0} XMLTV kanalı (${xmlSourcesCount} kaynak), ${tgCount} TG TV yayın akışı slotu güncel.`;
        if (xmlSourcesCount === 0) {
          recommendations.push("Henüz harici XMLTV EPG kaynağı eklenmemiş; EPG sekmesinden kaynak ekleyebilirsiniz.");
        }
        break;
      }

      case "trash": {
        const nowMs = Date.now();
        const expiredRows: any[] = [];
        const kept: any[] = [];
        for (const s of streams) {
          if (!s.deleted_at) {
            kept.push(s);
            continue;
          }
          const ageDays = (nowMs - new Date(s.deleted_at).getTime()) / 86400_000;
          if (ageDays > 30) expiredRows.push(s);
          else kept.push(s);
        }
        const purged = expiredRows.length;
        if (purged > 0) {
          store.user_streams = kept;
          saveStore(store);
          await recordDeletedStreams(expiredRows);
          await deleteStreamsFromSql(expiredRows.map((x: any) => String(x.id))).catch(() => 0);
          fixedCount = purged;
        }
        scannedCount = kept.filter((s: any) => Boolean(s.deleted_at)).length;
        summary = `Geri dönüşüm kutusu tarandı: ${scannedCount} bekleyen kayıt, 30 günü aşan ${purged} çöp kalıcı temizlendi ve kara listeye alındı.`;
        break;
      }

      case "rules": {
        const { loadAutomationRules, applyRules } = await import("./automation.server.ts");
        const rules = await loadAutomationRules();
        let updated = 0;
        const touchedRows: any[] = [];
        for (const s of streams) {
          if (s.manual_lock || s.deleted_at) continue;
          const beforeStr = JSON.stringify({ c: s.category, sc: s.sub_category, ct: s.country, f: s.is_foreign });
          const res = applyRules(rules, s);
          const afterStr = JSON.stringify({ c: res.row.category, sc: res.row.sub_category, ct: res.row.country, f: res.row.is_foreign });
          if (beforeStr !== afterStr) {
            s.category = res.row.category;
            s.sub_category = res.row.sub_category;
            s.country = res.row.country;
            s.is_foreign = res.row.is_foreign;
            s.updated_at = new Date().toISOString();
            touchedRows.push(s);
            updated++;
          }
        }
        if (updated > 0) {
          saveStore(store);
          await upsertStreamsBatchToSql(touchedRows.slice(0, 200)).catch(() => 0);
        }
        scannedCount = rules.length;
        fixedCount = updated;
        summary = `${rules.length} otomasyon kuralı uygulandı, ${updated} yayının kategori/etiketi güncellendi.`;
        break;
      }

      case "backup": {
        const sample = streams.filter((s: any) => !s.deleted_at).slice(0, 150);
        const synced = await upsertStreamsBatchToSql(sample);
        scannedCount = sample.length;
        fixedCount = synced;
        summary = `Cloud SQL & JSON yedek bütünlüğü kontrol edildi (${synced} yayın PostgreSQL ile senkronize).`;
        break;
      }

      case "smart":
      case "cards":
      case "home":
      case "layout":
      case "episodes":
      case "autonomous":
      case "agents": {
        const net = await runAutonomousAgentNetwork();
        const recovered = await recoverQuarantinedStreams(opts.runDeepProbe ? 30 : 15);
        scannedCount = streams.length;
        fixedCount = net.totalIssuesFixed + recovered.restored;
        if (Array.isArray(net.recommendations) && net.recommendations.length > 0) {
          recommendations.push(...net.recommendations.slice(0, 4));
        }
        summary = `Koruma kalkanlı tarama: ${net.totalIssuesFixed + recovered.restored} yanlış karantina yayını kurtarıldı, ${net.totalAdvisories} salt-okunur öneri raporlandı (çalışan yayınlara dokunulmadı).`;
        break;
      }

      case "security":
      case "roles":
      case "logs":
      case "monitor":
      case "health":
      case "wall":
      case "overview":
      default: {
        const ov = buildAdminOverview();
        const expiredSweep = await sweepExpiredCustomers();
        const { runPerfectionAudit } = await import("./perfection-auditor.server.ts");
        const audit = await runPerfectionAudit({
          autoFix: false,
          withAi: opts.triggerMode === "scheduler" ? false : true,
          actorLabel: "7/24-bas-mufettis",
        });
        scannedCount = ov.kpis.totalStreams;
        fixedCount = expiredSweep + audit.totalFixes;
        summary = `Baş Müfettiş ${audit.score}/100 (${audit.grade}) · ${ov.kpis.activeStreams} aktif, ${ov.kpis.quarantinedStreams} karantina, ${expiredSweep} süresi dolan müşteri kapatıldı, ${audit.totalFixes} güvenli onarım.`;
        if (ov.kpis.brokenMarkedCount > 0) {
          recommendations.push(`${ov.kpis.brokenMarkedCount} bozuk işaretli akış Link Denetçisi tarafından izleniyor.`);
        }
        break;
      }
    }
  } catch (err: any) {
    summary = `${agentName} çalışırken uyarı: ${err?.message || String(err)}`;
  }

  const aiAdvice = opts.skipAiAdvice
    ? { text: null, aiPowered: false }
    : await generateOptionalAiAdvice(agentName, tabScope, summary);
  if (aiAdvice.text) {
    recommendations.unshift(aiAdvice.text);
  }

  const executedAt = new Date().toISOString();

  await recordAgentRun({
    agentId: `tab-${tabScope}`,
    tabScope,
    status: "completed",
    fixedCount,
    scannedCount,
    summary,
    details: { recommendations, aiPowered: aiAdvice.aiPowered },
    triggerMode: opts.triggerMode || "manual",
  });

  await logAudit({
    action: `agent.24_7.${tabScope}`,
    source: "autonomous_24_7",
    level: fixedCount > 0 ? "success" : "info",
    message: `[${agentName}] ${summary}`,
  });

  return {
    ok: true,
    tabScope,
    agentName,
    scannedCount,
    fixedCount,
    summary,
    recommendations,
    aiPowered: aiAdvice.aiPowered,
    executedAt,
  };
}

export async function recoverQuarantinedStreams(limit = 20): Promise<{ checked: number; restored: number }> {
  const SKIP_REASONS = new Set([
    "moved_to_youtube_vod_education",
    "youtube_shorts_vertical_replaced",
    "duplicate_merged",
    "manual",
  ]);
  const store = loadStore(true);
  const candidates = (store.user_streams || [])
    .filter(
      (s: any) =>
        !s.deleted_at &&
        !s.manual_lock &&
        (s.is_active === false || Boolean(s.quarantine_reason)) &&
        !SKIP_REASONS.has(String(s.quarantine_reason || "")),
    )
    .sort((a: any, b: any) => {
      const ta = a.last_checked_at ? new Date(a.last_checked_at).getTime() : 0;
      const tb = b.last_checked_at ? new Date(b.last_checked_at).getTime() : 0;
      return ta - tb;
    })
    .slice(0, limit);

  let checked = 0;
  let restored = 0;
  const touched: any[] = [];
  const now = new Date().toISOString();

  for (const s of candidates) {
    checked++;
    if (typeof s.quarantine_reason === "string" && s.quarantine_reason.startsWith("low_quality")) {
      s.is_active = true;
      s.status = "active";
      s.quarantine_reason = null;
      s.failure_count = 0;
      s.last_error = null;
      s.last_checked_at = now;
      s.updated_at = now;
      restored++;
      touched.push(s);
      continue;
    }

    const candidatesUrls = [s.source_url, ...(Array.isArray(s.backup_urls) ? s.backup_urls : [])].filter(Boolean);
    for (const candidateUrl of candidatesUrls) {
      const probe = await probeUrl(String(candidateUrl));
      if (probe.ok) {
        if (candidateUrl !== s.source_url) {
          s.backup_urls = Array.from(new Set([...(Array.isArray(s.backup_urls) ? s.backup_urls : []).filter((u: string) => u !== candidateUrl), s.source_url]));
          s.source_url = String(candidateUrl);
        }
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.last_error = null;
        s.health_score = 100;
        s.promoted_at = now;
        s.last_checked_at = now;
        s.updated_at = now;
        restored++;
        touched.push(s);
        break;
      }
    }
    if (s.last_checked_at !== now) {
      s.last_checked_at = now;
    }
  }

  if (restored > 0 || checked > 0) {
    saveStore(store);
    if (touched.length > 0) {
      await upsertStreamsBatchToSql(touched).catch(() => 0);
    }
  }
  return { checked, restored };
}

let schedulerStarted = false;
let schedulerBootTimer: ReturnType<typeof setTimeout> | null = null;
let customerSweepTimer: ReturnType<typeof setInterval> | null = null;
let agentCycleTimer: ReturnType<typeof setInterval> | null = null;

export function start247AutonomousScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const CYCLE_TABS: AdminTabScope[] = [
    "customers",
    "overview",
  ];
  let cursor = 0;

  // Delay background timers by 15s so Cloud Run Startup CPU Boost prioritizes initial HTTP requests
  schedulerBootTimer = setTimeout(() => {
    customerSweepTimer = setInterval(() => {
      sweepExpiredCustomers().catch(() => {});
    }, 60_000);
    customerSweepTimer.unref?.();

    agentCycleTimer = setInterval(async () => {
      try {
        const toggles = await getTabAgentToggles();
        const tab = CYCLE_TABS[cursor % CYCLE_TABS.length];
        cursor++;
        if (toggles[tab] !== true) return;

        const res = await runTabAgent(tab, {
          triggerMode: "scheduler",
          runDeepProbe: false,
          skipAiAdvice: true,
        });
        if (res.fixedCount > 0) {
          recordSystemNotification(`7/24 Otonom Ajan (${res.agentName})`, res.summary);
        }
      } catch (err: any) {
        console.warn("[7/24 Autonomous Scheduler] cycle warning:", err?.message || err);
      }
    }, 5 * 60_000);
    agentCycleTimer.unref?.();
  }, 15_000);
  schedulerBootTimer.unref?.();
}

export function stop247AutonomousScheduler() {
  if (schedulerBootTimer) clearTimeout(schedulerBootTimer);
  if (customerSweepTimer) clearInterval(customerSweepTimer);
  if (agentCycleTimer) clearInterval(agentCycleTimer);
  schedulerBootTimer = null;
  customerSweepTimer = null;
  agentCycleTimer = null;
  schedulerStarted = false;
}
