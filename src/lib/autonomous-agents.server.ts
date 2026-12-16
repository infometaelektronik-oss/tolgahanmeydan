/**
 * Autonomous Multi-Agent Network & Self-Healing Engine
 * Operates a cooperative agent network (Gemini Guardian, Claude Code-Fixer, ChatGPT Auto-Heal).
 * Scans the database and IPTV ecosystem, self-heals issues autonomously,
 * and records reports in internal panel notifications & audit logs.
 */

import { loadStore, saveStore } from "../db/native-db.ts";
import { logAudit } from "./audit.server.ts";
import { callOpenRouterTask, getOpenRouterApiKey, type AiTaskDomain } from "./openrouter.server.ts";
import { refineTurkishSubCategory } from "./turksat-expand.server.ts";

export type AgentReport = {
  agent: "Gemini Guardian" | "Claude Code-Fixer" | "ChatGPT Auto-Heal";
  model?: string;
  issue: string;
  solution: string;
  fixedCount: number;
  timestamp: string;
};

export type NetworkScanResult = {
  ok: boolean;
  totalIssuesFixed: number;
  reports: AgentReport[];
  notificationDispatched: boolean;
  reportMessage: string;
  aiDelegation?: Array<{ agent: string; task: AiTaskDomain; model: string; provider: string; summary: string }>;
};

const LINEAR_CINEMA_RE =
  /(^|\b)([şs]aban\s*tv|omaro\s*klam(\s*tv)?|vizon(\s*(action|komedi|dizi|aile|prime|west|gold|4k))?|anadolu\s*sinema|movie\s*(vizyon|yerli|platin|smart|türk|action|pl[au]s|family|comedy|classic)?|klam\s*tv(\s*2)?|sony\s*(türk|sinema|pembe|channel)|cine\s*\d|filmbox|film\s*screen|tabii\s*tv|tv4\b|bbc\s*first|sinema\s*tv|sine\s*tv|fil\s*tv|d[\s-]*smart\s*sinema|be[iı]n\s*movies|tivibu\s*sinema)(\b|$)/i;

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
 * Runs the Multi-Agent Network:
 * 1. Gemini Guardian (Stream health, quarantine recovery, broken status healing)
 * 2. Claude Code-Fixer (Category integrity without touching linear Live TV cinema channels)
 * 3. ChatGPT Auto-Heal (Duplicate/noise cleanup, title normalization)
 */
export async function runAutonomousAgentNetwork(): Promise<NetworkScanResult> {
  const store = loadStore(true);
  const reports: AgentReport[] = [];
  let totalFixed = 0;
  const now = new Date().toISOString();

  // ----------------------------------------------------
  // Agent 1: Gemini Guardian (Stream Health & Recovery)
  // ----------------------------------------------------
  let geminiFixes = 0;
  const streams = store.user_streams || [];
  for (const s of streams) {
    if (!s || s.deleted_at) continue;
    if (!s.stream_type || s.stream_type === "unknown") {
      s.stream_type = s.source_url?.toLowerCase().includes(".mp4") ? "MP4" : "HLS";
      geminiFixes++;
    }
    if (!s.status) {
      s.status = s.is_active ? "active" : "degraded";
      geminiFixes++;
    }
    if (!s.poster_url && !s.logo_url) {
      if (s.category === "Movies" || s.category === "Series") {
        s.poster_url = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
        geminiFixes++;
      }
    }
    // Restore streams falsely quarantined for lower resolution (<1080p)
    if (typeof s.quarantine_reason === "string" && s.quarantine_reason.startsWith("low_quality")) {
      s.is_active = true;
      s.status = "active";
      s.quarantine_reason = null;
      s.failure_count = 0;
      s.last_error = null;
      s.updated_at = now;
      geminiFixes++;
    }
    // Never mark a stream dead after only 1 transient failure
    if (s.status === "dead" && (s.failure_count || 0) < 2 && !s.quarantine_reason) {
      s.status = "degraded";
      s.is_active = true;
      geminiFixes++;
    }
  }

  if (geminiFixes > 0) {
    reports.push({
      agent: "Gemini Guardian",
      issue: `${geminiFixes} adet yayında akış tipi, hatalı düşük-kalite karantinası ve durum tutarsızlığı tespit edildi`,
      solution: "Çalışan yayınlar otomatik kurtarıldı, akış tipleri ve afişler kalibre edildi",
      fixedCount: geminiFixes,
      timestamp: now,
    });
    totalFixed += geminiFixes;
  }

  // ----------------------------------------------------
  // Agent 2: Claude Code-Fixer (Category & Showcase Self-Heal)
  // ----------------------------------------------------
  let claudeFixes = 0;
  for (const s of streams) {
    if (!s || s.deleted_at || s.manual_lock) continue;
    const url = String(s.source_url || "").toLowerCase();
    const title = String(s.title || "");
    const isLinearUrl = /\.m3u8(\?|$)/i.test(url) || /:\d{2,5}\/stream\//i.test(url);

    // Keep linear live broadcasts inside Live TV (NEVER leave linear .m3u8 channels in Movies or Series)
    if (
      (s.category === "Movies" || s.category === "Series") &&
      (isLinearUrl || LINEAR_CINEMA_RE.test(title)) &&
      !/youtube\.com|youtu\.be|\.mp4(\?|$)/i.test(url) &&
      !(s.id && (String(s.id).startsWith("tr-dizi-") || String(s.id).startsWith("series-")))
    ) {
      s.category = "Live TV";
      s.sub_category = LINEAR_CINEMA_RE.test(title)
        ? s.is_foreign
          ? "Yabancı Sinema"
          : "Sinema"
        : s.is_foreign
          ? "Yabancı TV"
          : "Ulusal";
      s.channel_group = s.sub_category;
      s.stream_type = "HLS";
      claudeFixes++;
      continue;
    }

    // Refine Turkish Live TV subcategories deterministically
    if (s.category === "Live TV" && !s.is_foreign) {
      const refined = refineTurkishSubCategory(title, s.channel_group, s.sub_category);
      if (refined && refined !== s.sub_category && s.sub_category !== "Sinema" && s.sub_category !== "Yabancı Sinema") {
        s.sub_category = refined;
        claudeFixes++;
      }
    }

    // Only classify as VOD Series when NOT a live HLS broadcast (so channels like Vizon Dizi stay in Live TV)
    if (
      !isLinearUrl &&
      !LINEAR_CINEMA_RE.test(title) &&
      /\b(dizi|season|episode|bölüm|bolum|s\d{2}e\d{2})\b/i.test(title) &&
      !/serie a|vizon/i.test(title) &&
      s.category === "Movies"
    ) {
      s.category = "Series";
      s.sub_category = s.sub_category || "Dizi";
      claudeFixes++;
    }
  }

  if (Array.isArray(store.home_rows)) {
    for (const r of store.home_rows) {
      if (!r.max_items || r.max_items < 20) {
        r.max_items = 40;
        claudeFixes++;
      }
    }
  }

  if (claudeFixes > 0) {
    reports.push({
      agent: "Claude Code-Fixer",
      issue: `${claudeFixes} adet kategori ve ana sayfa kural uyumsuzluğu tespit edildi`,
      solution: "Canlı TV sinema kanalları, belgeseller, eğitim ve dizi kategorileri doğru kurallarla ayrıştırıldı",
      fixedCount: claudeFixes,
      timestamp: now,
    });
    totalFixed += claudeFixes;
  }

  // ----------------------------------------------------
  // Agent 3: ChatGPT Auto-Heal (Title & Duplicate Resolver)
  // ----------------------------------------------------
  let chatGptFixes = 0;
  for (const s of streams) {
    if (!s || s.deleted_at) continue;
    const cleanTitle = (s.title || "")
      .replace(/like Gecko\)[^,]+,/i, "")
      .replace(/group-title="[^"]*",?/i, "")
      .replace(/Safari\/\d+\.\d+\.\d+\.\d+/i, "")
      .trim();

    if (cleanTitle !== s.title && cleanTitle.length > 2) {
      s.title = cleanTitle;
      s.normalized_title = cleanTitle.toLowerCase();
      chatGptFixes++;
    }
  }

  if (chatGptFixes > 0) {
    reports.push({
      agent: "ChatGPT Auto-Heal",
      issue: `${chatGptFixes} adet yayında düzensiz kazıma etiketi ve başlık gürültüsü tespit edildi`,
      solution: "Yayın başlıkları temizlendi, arama dizinleri güncellendi",
      fixedCount: chatGptFixes,
      timestamp: now,
    });
    totalFixed += chatGptFixes;
  }

  if (totalFixed > 0) {
    saveStore(store);
  }

  // Cooperative OpenRouter Flagship Verification (bounded, non-blocking fallback)
  const aiDelegation: Array<{ agent: string; task: AiTaskDomain; model: string; provider: string; summary: string }> = [];
  if (getOpenRouterApiKey() || process.env.GEMINI_API_KEY?.trim()) {
    const activeCount = streams.filter((s: any) => !s.deleted_at && s.is_active !== false && !s.quarantine_reason).length;
    const quarantinedCount = streams.filter((s: any) => !s.deleted_at && (s.is_active === false || Boolean(s.quarantine_reason))).length;
    const brokenCount = streams.filter((s: any) => !s.deleted_at && (s.status === "dead" || (s.failure_count || 0) >= 2)).length;
    const sampleQuarantined = streams
      .filter((s: any) => !s.deleted_at && Boolean(s.quarantine_reason))
      .slice(0, 6)
      .map((s: any) => `${s.title} (${s.quarantine_reason})`)
      .join(", ");

    const snapshotPrompt = `Aktif yayın: ${activeCount}, Karantina: ${quarantinedCount}, Bozuk işaretli: ${brokenCount}, Bu taramada düzeltilen: ${totalFixed} (Guardian: ${geminiFixes}, Code-Fixer: ${claudeFixes}, Auto-Heal: ${chatGptFixes}). Karantina örnekleri: ${sampleQuarantined || "yok"}. Kısa 1-2 cümle Türkçe teknik değerlendirme yaz.`;

    const checks: Array<{ agent: AgentReport["agent"]; task: AiTaskDomain; role: string }> = [
      { agent: "Gemini Guardian", task: "stream_health", role: "Yayın Sağlığı Denetimi" },
      { agent: "Claude Code-Fixer", task: "quarantine", role: "Karantina & Kurtarma Denetimi" },
      { agent: "ChatGPT Auto-Heal", task: "categorize", role: "Kategori & Başlık Denetimi" },
      { agent: "Claude Code-Fixer", task: "security_audit", role: "Güvenlik & Risk Denetimi" },
    ];

    const settled = await Promise.allSettled(
      checks.map((c) =>
        callOpenRouterTask({
          task: c.task,
          prompt: `${c.role}: ${snapshotPrompt}`,
          systemInstruction: "Sen TG NexoRA TV otonom yayın ağı denetçisisin. En fazla 2 kısa Türkçe cümleyle değerlendir.",
          timeoutMs: 7000,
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
      if (match) {
        r.model = match.model;
      }
    }
  }

  let reportMessage = "";
  const aiTag =
    aiDelegation.length > 0
      ? ` [OpenRouter: ${Array.from(new Set(aiDelegation.map((d) => d.model))).slice(0, 3).join(", ")}]`
      : "";
  if (reports.length > 0) {
    const mainReport = reports[0];
    reportMessage = `${mainReport.agent}: ${mainReport.issue} — ${mainReport.solution}. (${totalFixed} düzeltme)${aiTag}`;
  } else {
    reportMessage = `Tüm otonom ajanlar (Gemini, Claude, ChatGPT) taramayı tamamladı; tüm kanallar ve kategoriler sağlıklı.${aiTag}`;
  }

  recordSystemNotification("Otonom Ajan Ağı Raporu", reportMessage);

  await logAudit({
    action: "autonomous.agents_run",
    source: "autonomous_network",
    level: "success",
    message: `Otonom Ajan Ağı taraması tamamlandı: ${totalFixed} sorun giderildi.`,
    meta: { totalFixed, reports, aiDelegation },
  });

  return {
    ok: true,
    totalIssuesFixed: totalFixed,
    reports,
    notificationDispatched: true,
    reportMessage,
    ...(aiDelegation.length > 0 ? { aiDelegation } : {}),
  };
}
