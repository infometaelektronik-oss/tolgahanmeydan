// SERVER-ONLY: Admin Dashboard Overview, Missing Logo Suggestions, Broken Link Inspector & NVIDIA NIM Agent Network.
// Zero Vite path aliases — compatible with Node.js native ESM type-stripping (`node server.ts`).

import fs from "node:fs";
import path from "node:path";
import { loadStore, saveStore } from "../db/native-db.ts";
import { logAudit } from "./audit.server.ts";
import { upsertStreamsBatchToSql } from "./cloudsql-sync.server.ts";
import { callNvidiaNimTask, type AiTaskDomain } from "./nvidia-nim.server.ts";
import { getChannelLogo } from "./turkishChannelLogos.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";
import { fetchUpstreamWithTlsFallback } from "./m3u-vision-agent.server.ts";

const TARGET_PLATFORMS = ["Netflix", "HBO", "Tabii TV", "BluTV", "Disney+", "Gain", "TOD"] as const;

export type AgentId = "kanal-ajani" | "icerik-ajani" | "epg-ajani" | "denetci-ajani" | "gunluk-ozet";

export function buildAdminOverview() {
  const store = loadStore();
  const allStreams = (store.user_streams || []).filter((s: any) => !s.deleted_at);
  const activeStreams = allStreams.filter((s: any) => s.is_active !== false && !s.quarantine_reason);
  const quarantinedStreams = allStreams.filter((s: any) => s.is_active === false || Boolean(s.quarantine_reason));

  const categoryCounts = {
    liveTv: 0,
    series: 0,
    movies: 0,
    radio: 0,
    tvPrograms: 0,
  };

  let missingLogosCount = 0;
  let brokenMarkedCount = 0;

  for (const s of activeStreams) {
    if (s.category === "Live TV") categoryCounts.liveTv++;
    else if (s.category === "Series") categoryCounts.series++;
    else if (s.category === "Movies") categoryCounts.movies++;
    else if (s.category === "Radio") categoryCounts.radio++;
    else if (s.category === "TV Programs") categoryCounts.tvPrograms++;

    const poster = String(s.logo_url || s.poster_url || "").trim().toLowerCase();
    if (!poster || poster === "none" || poster.includes("picsum.photos") || poster.includes("imgur.com")) {
      missingLogosCount++;
    }
    if (s.status === "dead" || (s.failure_count || 0) >= 2) {
      brokenMarkedCount++;
    }
  }

  const platformCoverage = TARGET_PLATFORMS.map((platform) => {
    const token = platform.toLowerCase().replace(/\s+/g, "");
    const count = activeStreams.filter((s: any) => {
      const sub = String(s.sub_category || "").toLowerCase().replace(/\s+/g, "");
      const grp = String(s.channel_group || "").toLowerCase().replace(/\s+/g, "");
      const tags = Array.isArray(s.tags) ? s.tags.join(" ").toLowerCase().replace(/\s+/g, "") : "";
      if (platform === "HBO") {
        return sub.includes("hbo") || grp.includes("hbo") || tags.includes("hbo") || sub.includes("max");
      }
      return sub.includes(token) || grp.includes(token) || tags.includes(token);
    }).length;
    return {
      platform,
      count,
      status: count >= 5 ? "healthy" : count > 0 ? "low" : "empty",
    };
  });

  // Sub-category distribution for Movies & Series
  const subCatMap = new Map<string, number>();
  for (const s of activeStreams) {
    if (s.category === "Movies" || s.category === "Series") {
      const key = `${s.category}:${s.sub_category || "Diğer"}`;
      subCatMap.set(key, (subCatMap.get(key) || 0) + 1);
    }
  }
  const weakCategories = Array.from(subCatMap.entries())
    .map(([key, count]) => {
      const [category, subCategory] = key.split(":");
      return { category, subCategory, count };
    })
    .filter((c) => c.count < 4)
    .sort((a, b) => a.count - b.count)
    .slice(0, 12);

  const recentSecurityLogs = (store.audit_logs || [])
    .filter((l: any) => l.source === "security" || String(l.action || "").startsWith("auth."))
    .slice(0, 15);
  const recentAuditLogs = (store.audit_logs || []).slice(0, 15);

  const scheduleRows = Array.isArray(store.tg_tv_schedule) ? store.tg_tv_schedule : [];
  const epgCount = Array.isArray(store.epg_programmes) ? store.epg_programmes.length : 0;

  return {
    kpis: {
      totalStreams: allStreams.length,
      activeStreams: activeStreams.length,
      quarantinedStreams: quarantinedStreams.length,
      missingLogosCount,
      brokenMarkedCount,
      epgProgrammes: epgCount,
      tgTvSlots: scheduleRows.length,
    },
    categoryCounts,
    platformCoverage,
    weakCategories,
    recentSecurityLogs,
    recentAuditLogs,
  };
}

function listLocalLogoFiles(): Array<{ file: string; slug: string; url: string }> {
  const logoDir = path.resolve(process.cwd(), "public/assets/channel-logos");
  if (!fs.existsSync(logoDir)) return [];
  const out: Array<{ file: string; slug: string; url: string }> = [];
  for (const entry of fs.readdirSync(logoDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!/\.(png|jpe?g|webp|svg)$/i.test(entry.name)) continue;
    const slug = entry.name.replace(/\.[a-z0-9]+$/i, "").toLowerCase();
    out.push({
      file: entry.name,
      slug,
      url: `/assets/channel-logos/${entry.name}`,
    });
  }
  return out;
}

function normalizeLogoSlug(name: string): string {
  return (name || "")
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\b(hd|fhd|uhd|4k|sd|tr)\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function suggestMissingChannelLogos(limit = 100) {
  const store = loadStore();
  const streams = (store.user_streams || []).filter(
    (s: any) => !s.deleted_at && s.category === "Live TV"
  );
  const localFiles = listLocalLogoFiles();

  const missing: any[] = [];
  const suggestions: Array<{
    id: string;
    title: string;
    category: string;
    currentLogo: string | null;
    suggestedLogo: string;
    matchReason: string;
  }> = [];

  for (const s of streams) {
    const cur = String(s.logo_url || s.poster_url || "").trim();
    const lower = cur.toLowerCase();
    const isMissingOrBroken =
      !cur ||
      lower === "none" ||
      lower.includes("picsum.photos") ||
      lower.includes("imgur.com") ||
      lower.includes("unsplash.com");

    if (!isMissingOrBroken) continue;
    missing.push(s);

    const verified = getChannelLogo(s.title, null, Boolean(s.is_foreign));
    if (verified) {
      suggestions.push({
        id: s.id,
        title: s.title,
        category: s.category,
        currentLogo: cur || null,
        suggestedLogo: verified,
        matchReason: "Resmi yayıncı kataloğu eşleşmesi",
      });
      continue;
    }

    const slug = normalizeLogoSlug(s.title);
    if (slug && slug.length >= 3) {
      const hit = localFiles.find(
        (f) => f.slug === slug || (slug.length >= 4 && f.slug.includes(slug))
      );
      if (hit) {
        suggestions.push({
          id: s.id,
          title: s.title,
          category: s.category,
          currentLogo: cur || null,
          suggestedLogo: hit.url,
          matchReason: `Yerel logo paketi (${hit.file})`,
        });
      }
    }
  }

  return {
    ok: true,
    totalMissing: missing.length,
    matchedCount: suggestions.length,
    suggestions: suggestions.slice(0, limit),
    unmatchedSample: missing
      .filter((m) => !suggestions.some((s) => s.id === m.id))
      .slice(0, 30)
      .map((m) => ({ id: m.id, title: m.title, category: m.category })),
  };
}

export async function applySuggestedLogos(
  updates: Array<{ id: string; logoUrl: string }>,
  actorLabel = "admin"
) {
  const store = loadStore();
  const streams = store.user_streams || [];
  const byId = new Map<string, any>(streams.map((s: any) => [s.id, s]));
  const isAutomatedActor = actorLabel.startsWith("7/24-") || actorLabel.includes("ajan");
  const touchedRows: any[] = [];
  let applied = 0;

  for (const u of updates) {
    const row = byId.get(u.id);
    if (!row || row.deleted_at || row.manual_lock || !u.logoUrl || typeof u.logoUrl !== "string") continue;
    const cleanUrl = u.logoUrl.trim();
    if (!cleanUrl.startsWith("/assets/") && !/^https?:\/\//i.test(cleanUrl)) continue;
    if (isAutomatedActor) {
      const cur = String(row.logo_url || row.poster_url || "").trim().toLowerCase();
      const isMissing =
        !cur ||
        cur === "none" ||
        cur.includes("picsum.photos") ||
        cur.includes("imgur.com") ||
        cur.includes("unsplash.com");
      if (!isMissing) continue;
    }
    row.logo_url = cleanUrl;
    row.poster_url = cleanUrl;
    row.updated_at = new Date().toISOString();
    touchedRows.push(row);
    applied++;
  }

  if (applied > 0) {
    saveStore(store);
    await upsertStreamsBatchToSql(touchedRows).catch(() => 0);
    await logAudit({
      action: "channels.logos_applied",
      source: "admin",
      level: "success",
      actorLabel,
      message: `${applied} kanalın eksik logosu yerel arşivden onaylanarak güncellendi.`,
    });
  }

  return { ok: true, applied };
}

async function probeSingleStreamUrl(
  url: string,
): Promise<{ ok: boolean; statusCode: number | null; reason: string; transient?: boolean }> {
  if (!url) return { ok: false, statusCode: null, reason: "Boş URL" };
  let parsed: URL;
  try {
    parsed = validatePublicHttpUrl(url);
  } catch (err: any) {
    return { ok: false, statusCode: null, reason: err?.message || "Yasaklı URL" };
  }

  // YouTube links: check via official oEmbed + treat datacenter 429 rate-limits as transient/healthy
  if (/youtube\.com|youtu\.be/i.test(url)) {
    try {
      const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
      const res = await fetch(oembed, { signal: AbortSignal.timeout(5500) });
      if (res.ok) return { ok: true, statusCode: res.status, reason: "YouTube yayını erişilebilir" };
      if (res.status === 429 || res.status >= 500) {
        return { ok: true, statusCode: res.status, reason: `YouTube hız/sunucu geçici sınırı (${res.status})`, transient: true };
      }
      return {
        ok: false,
        statusCode: res.status,
        reason: res.status === 401 || res.status === 403 ? "Video gömme engelli (401/403)" : `YouTube hatası (${res.status})`,
      };
    } catch (e: any) {
      return { ok: false, statusCode: null, reason: e?.message || "YouTube bağlantı zaman aşımı", transient: true };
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
      const res = await fetchUpstreamWithTlsFallback(url, {
        method: "GET",
        headers: attempt === 0 ? cleanHeaders : refererHeaders,
        timeoutMs: 7500,
      });
      if (res.ok || res.status === 206) {
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (ct.includes("text/html")) {
          if (attempt === 0) continue;
          // Cloudflare / WAF challenge pages shouldn't auto-kill live streams
          const serverHdr = (res.headers.get("server") || "").toLowerCase();
          if (serverHdr.includes("cloudflare") || res.headers.get("cf-mitigated")) {
            return { ok: true, statusCode: res.status, reason: "CDN WAF koruması (tarayıcıda açılır)" };
          }
          return { ok: false, statusCode: res.status, reason: "HTML sayfası döndü" };
        }
        if (ct.includes("mpegurl") || /\.m3u8(\?|$)/i.test(parsed.pathname)) {
          const txt = await res.text().catch(() => "");
          if (!txt.includes("#EXT")) {
            if (attempt === 0) continue;
            return { ok: false, statusCode: res.status, reason: "Geçersiz HLS manifest" };
          }
        }
        return { ok: true, statusCode: res.status, reason: `HTTP ${res.status}` };
      }
      if (attempt === 0) continue;
      if ([401, 403, 405, 406, 429].includes(res.status)) {
        return { ok: true, statusCode: res.status, reason: `CDN erişim koruması (HTTP ${res.status})` };
      }
      return { ok: false, statusCode: res.status, reason: `HTTP ${res.status}` };
    } catch (e: any) {
      if (attempt === 0) continue;
      return {
        ok: false,
        statusCode: null,
        reason: e?.name === "TimeoutError" ? "Zaman aşımı" : e?.message || "Erişim hatası",
        transient: true,
      };
    }
  }
  return { ok: false, statusCode: null, reason: "Erişim hatası", transient: true };
}

export async function runBrokenLinkScan(opts: { limit?: number; category?: string } = {}) {
  const limit = Math.min(80, Math.max(5, Number(opts.limit) || 30));
  const store = loadStore();
  const candidates = (store.user_streams || [])
    .filter((s: any) => !s.deleted_at && s.is_active !== false && !s.manual_lock)
    .filter((s: any) => !opts.category || opts.category === "all" || s.category === opts.category)
    .slice()
    .sort((a: any, b: any) => {
      const ta = a.last_checked_at ? new Date(a.last_checked_at).getTime() : 0;
      const tb = b.last_checked_at ? new Date(b.last_checked_at).getTime() : 0;
      return ta - tb;
    })
    .slice(0, limit);

  const results: Array<{
    id: string;
    title: string;
    category: string;
    sourceUrl: string;
    ok: boolean;
    statusCode: number | null;
    reason: string;
  }> = [];

  const queue = [...candidates];
  const workers = Array.from({ length: 8 }).map(async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item || item.manual_lock || item.deleted_at) break;
      let probe = await probeSingleStreamUrl(item.source_url);
      if (!probe.ok && Array.isArray(item.backup_urls) && item.backup_urls.length > 0) {
        for (const candidate of item.backup_urls) {
          if (!candidate || candidate === item.source_url) continue;
          const bProbe = await probeSingleStreamUrl(String(candidate));
          if (bProbe.ok) {
            item.backup_urls = Array.from(new Set([...item.backup_urls.filter((u: string) => u !== candidate), item.source_url]));
            item.source_url = String(candidate);
            probe = { ...bProbe, reason: "Yedek kaynak doğrulandı ve devreye alındı" };
            break;
          }
        }
      }
      item.last_checked_at = new Date().toISOString();
      item.last_status_code = probe.statusCode;
      item.last_error = probe.ok ? null : probe.reason;
      if (probe.ok) {
        item.failure_count = 0;
        item.status = "active";
        item.quarantine_reason = null;
      } else if (!probe.transient) {
        item.failure_count = (item.failure_count || 0) + 1;
        item.status = item.failure_count >= 3 ? "dead" : "degraded";
      } else {
        // Transient timeout from datacenter probe does not increment failure_count toward quarantine
        item.status = item.status === "dead" ? "degraded" : (item.status || "active");
      }
      results.push({
        id: item.id,
        title: item.title,
        category: item.category,
        sourceUrl: item.source_url,
        ok: probe.ok || Boolean(probe.transient && item.status === "active"),
        statusCode: probe.statusCode,
        reason: probe.ok ? probe.reason : probe.transient ? `${probe.reason} (geçici ağ gecikmesi — karantinaya alınmadı)` : probe.reason,
      });
    }
  });

  await Promise.all(workers);
  saveStore(store);

  const broken = results.filter((r) => !r.ok);
  await logAudit({
    action: "inspector.link_scan",
    source: "admin",
    level: broken.length > 0 ? "warn" : "success",
    message: `Link denetçisi ${results.length} yayını taradı: ${broken.length} bozuk/erişilemeyen yayın tespit edildi.`,
  });

  return {
    ok: true,
    scanned: results.length,
    healthyCount: results.length - broken.length,
    brokenCount: broken.length,
    broken,
    results,
  };
}

// ---------- NVIDIA NIM 4 Single-Purpose Agents + Daily Digest ----------
function buildDeterministicAgentReport(
  agentName: string,
  agentId: AgentId,
  contextData: Record<string, any>,
): string {
  if (agentId === "kanal-ajani") {
    return [
      `### ${agentName} · Otonom Analiz`,
      `- **Aktif Canlı TV Kanalı:** ${contextData.liveTvCount ?? 0} kanal yayında.`,
      `- **Logo Durumu:** ${contextData.missingLogosTotal ?? 0} kanalın logosu eksik, ${contextData.matchedLocalSuggestions ?? 0} tanesi yerel arşivden eşleştirilebilir.`,
      `- **Önerilen Adım:** Eksik logoları tek tıkla uygulayın ve YouTube/HLS sağlık taramasını çalıştırın.`,
    ].join("\n");
  }
  if (agentId === "icerik-ajani") {
    const emptyPlats = (contextData.platformCoverage || [])
      .filter((p: any) => p.status === "empty" || p.status === "low")
      .map((p: any) => `${p.platform} (${p.count})`)
      .join(", ");
    return [
      `### ${agentName} · Katalog Dağılımı`,
      `- **Filmler:** ${contextData.movies ?? 0} · **Diziler:** ${contextData.series ?? 0} · **TV Programları:** ${contextData.tvPrograms ?? 0}`,
      `- **Zayıf Platform Alanları:** ${emptyPlats || "Tüm platformlar dengeli görünüyor."}`,
      `- **Önerilen Adım:** Yeni M3U/MP4 kaynakları eklerken platform etiketlerini güncel tutun.`,
    ].join("\n");
  }
  if (agentId === "epg-ajani") {
    return [
      `### ${agentName} · Yayın Akışı Raporu`,
      `- **Kayıtlı EPG Programı:** ${contextData.epgProgrammesCount ?? 0}`,
      `- **TG NexoRA TV Slotları:** ${contextData.tgTvScheduleCount ?? 0} / ${contextData.tgTvChannelTargetCount ?? 16} kanal aktif.`,
      `- **Önerilen Adım:** Yayın Akışı (EPG) sekmesinden güncel XMLTV verilerini senkronize edin.`,
    ].join("\n");
  }
  if (agentId === "denetci-ajani") {
    return [
      `### ${agentName} · Güvenlik & Kalite Özeti`,
      `- **Karantinadaki Yayın:** ${contextData.quarantinedStreams ?? 0}`,
      `- **Bozuk İşaretli Akış:** ${contextData.brokenMarkedCount ?? 0}`,
      `- **Güvenlik Olayları:** Son ${Array.isArray(contextData.recentSecurityLogs) ? contextData.recentSecurityLogs.length : 0} oturum/güvenlik kaydı denetlendi.`,
    ].join("\n");
  }
  const kpis = contextData.kpis || {};
  return [
    `### TG NexoRA TV Günlük Otonom Sistem Özeti`,
    `- **Toplam Katalog:** ${kpis.totalStreams ?? 0} yayın (${kpis.activeStreams ?? 0} aktif, ${kpis.quarantinedStreams ?? 0} karantina).`,
    `- **Canlı TV:** ${contextData.categoryCounts?.liveTv ?? 0} · **Film:** ${contextData.categoryCounts?.movies ?? 0} · **Dizi:** ${contextData.categoryCounts?.series ?? 0} · **Radyo:** ${contextData.categoryCounts?.radio ?? 0}.`,
    `- **Bakım Önerisi:** ${kpis.missingLogosCount ?? 0} eksik logo ve ${contextData.deadSampleCount ?? 0} sorunlu bağlantı 7/24 ajanlar tarafından izlenmektedir.`,
  ].join("\n");
}

const AGENT_TASK_MAP: Record<AgentId, AiTaskDomain> = {
  "kanal-ajani": "stream_health",
  "icerik-ajani": "metadata",
  "epg-ajani": "epg",
  "denetci-ajani": "security_audit",
  "gunluk-ozet": "executive_summary",
};

export async function runSinglePurposeGeminiAgent(opts: {
  agentId: AgentId;
  actorLabel?: string;
}) {
  const store = loadStore();
  const overview = buildAdminOverview();
  const logoReport = suggestMissingChannelLogos(25);
  const deadStreams = (store.user_streams || [])
    .filter((s: any) => !s.deleted_at && (s.status === "dead" || (s.failure_count || 0) >= 2))
    .slice(0, 15)
    .map((s: any) => ({ id: s.id, title: s.title, category: s.category, error: s.last_error || "unreachable" }));

  const epgSources = (store.epg_sources || []).map((e: any) => ({
    name: e.name,
    disabled: Boolean(e.disabled),
    lastError: e.last_error || null,
    lastSyncedAt: e.last_synced_at || null,
  }));

  let systemInstruction = "";
  let contextData: Record<string, unknown> = {};
  let agentName = "";

  switch (opts.agentId) {
    case "kanal-ajani":
      agentName = "Kanal Ajanı";
      systemInstruction =
        "Sen TG NexoRA TV IPTV yayın platformunun Kanal Ajanısın. Canlı TV kanallarının logo eksiklerini, isim tutarsızlıklarını ve ölü akışlarını analiz et. Yalnızca somut, uygulanabilir 3-5 maddelik Türkçe aksiyon raporu yaz.";
      contextData = {
        liveTvCount: overview.categoryCounts.liveTv,
        missingLogosTotal: logoReport.totalMissing,
        matchedLocalSuggestions: logoReport.matchedCount,
        sampleUnmatched: logoReport.unmatchedSample.slice(0, 10),
        deadSample: deadStreams.filter((d) => d.category === "Live TV"),
      };
      break;

    case "icerik-ajani":
      agentName = "İçerik Ajanı";
      systemInstruction =
        "Sen TG NexoRA TV platformunun İçerik Ajanısın. Film/Dizi sayıları ve platform (Netflix, HBO, Tabii TV, BluTV, Disney+, Gain, TOD) dağılımına bakarak eksik kategorileri ve yeni içerik önerilerini Türkçe özetle.";
      contextData = {
        movies: overview.categoryCounts.movies,
        series: overview.categoryCounts.series,
        tvPrograms: overview.categoryCounts.tvPrograms,
        platformCoverage: overview.platformCoverage,
        weakCategories: overview.weakCategories,
      };
      break;

    case "epg-ajani":
      agentName = "EPG Ajanı";
      systemInstruction =
        "Sen TG NexoRA TV EPG Ajanısın. XMLTV yayın akışı kaynaklarını ve 16 TG TV kanalının program slot durumunu denetleyip eksikleri ve senkronizasyon adımlarını Türkçe raporla.";
      contextData = {
        epgProgrammesCount: overview.kpis.epgProgrammes,
        tgTvScheduleCount: overview.kpis.tgTvSlots,
        tgTvChannelTargetCount: 16,
        epgSources,
      };
      break;

    case "denetci-ajani":
      agentName = "Denetçi Ajan";
      systemInstruction =
        "Sen TG NexoRA TV Güvenlik ve Kalite Denetçi Ajanısın. Karantina kuyruğunu, bozuk linkleri ve güvenlik/giriş loglarını değerlendirip acil riskleri Türkçe maddelerle bildir.";
      contextData = {
        quarantinedStreams: overview.kpis.quarantinedStreams,
        brokenMarkedCount: overview.kpis.brokenMarkedCount,
        deadSample: deadStreams,
        recentSecurityLogs: overview.recentSecurityLogs.slice(0, 10),
      };
      break;

    case "gunluk-ozet":
    default:
      agentName = "Günlük Özet Raporu";
      systemInstruction =
        "Sen TG NexoRA TV Baş Operasyon Yöneticisisin. Tüm platform sağlığını (aktif yayın, karantina, eksik logolar, platform dağılımı, EPG, güvenlik logları) yönetici için tek bakışta okunabilir net bir günlük Türkçe özet haline getir.";
      contextData = {
        kpis: overview.kpis,
        categoryCounts: overview.categoryCounts,
        platformCoverage: overview.platformCoverage,
        deadSampleCount: deadStreams.length,
        recentSecurityCount: overview.recentSecurityLogs.length,
      };
      break;
  }

  let summaryText = "";
  let modelUsed = "autonomous-engine";
  const taskDomain = AGENT_TASK_MAP[opts.agentId] || "executive_summary";

  try {
    const prompt = `Aşağıdaki canlı veritabanı özetini analiz et ve yönetici için Türkçe rapor oluştur:\n\n${JSON.stringify(contextData, null, 2)}`;
    const aiRes = await callNvidiaNimTask({
      task: taskDomain,
      prompt,
      systemInstruction,
      timeoutMs: 12_000,
      maxTokens: 900,
    });
    if (aiRes.ok && aiRes.text) {
      summaryText = aiRes.text;
      modelUsed = aiRes.provider === "nvidia-nim" ? `nvidia:${aiRes.model}` : aiRes.model;
    }
  } catch (e: any) {
    console.warn(`[Admin Agent ${opts.agentId}] Falling back to local engine:`, e?.message || e);
  }

  if (!summaryText) {
    summaryText = buildDeterministicAgentReport(agentName, opts.agentId, contextData);
  }

  await logAudit({
    action: `nvidia.agent.${opts.agentId}`,
    source: "nvidia_nim_agent",
    level: "success",
    actorLabel: opts.actorLabel || "admin",
    message: `${agentName} çalıştırıldı (${modelUsed} · ${summaryText.length} karakter analiz üretildi).`,
  });

  return {
    ok: true as const,
    agentId: opts.agentId,
    agentName,
    model: modelUsed,
    report: summaryText,
    metrics: contextData,
    generatedAt: new Date().toISOString(),
  };
}
