// SERVER-ONLY: AI Perfection Supervisor ("Baş Müfettiş") for TG NexoRA TV
// Audits AI gateway health, catalog integrity, invalid/duplicate URLs, EPG coverage,
// storage/Cloud SQL reachability, and security posture; performs safe idempotent auto-fixes
// and requests a concise Turkish executive verdict from NVIDIA NIM qa_supervisor (moonshotai/kimi-k3.1-pro).

import { sql } from "drizzle-orm";
import { db, isSqlConfigured, withSqlRetry } from "../db/index.ts";
import { loadStore, saveStore } from "../db/native-db.ts";
import { logAudit } from "./audit.server.ts";
import {
  AI_TASK_ROUTING,
  NVIDIA_NIM_CATALOG,
  callNvidiaNimTask,
  getNvidiaNimRoutingStatus,
} from "./nvidia-nim.server.ts";

export type CheckSeverity = "pass" | "warn" | "fail";

export interface AuditCheckItem {
  id: string;
  area: "Yapay Zeka" | "Katalog" | "Bağlantılar" | "EPG & TG TV" | "Veritabanı" | "Güvenlik";
  title: string;
  status: CheckSeverity;
  detail: string;
}

export interface PerfectionAuditReport {
  ok: true;
  score: number;
  grade: "Kusursuz" | "Çok İyi" | "İyi" | "Dikkat" | "Kritik";
  checks: AuditCheckItem[];
  fixesApplied: string[];
  totalFixes: number;
  verdict: string;
  aiPowered: boolean;
  supervisorModel: string;
  stats: {
    activeStreams: number;
    quarantinedStreams: number;
    deletedStreams: number;
    invalidUrlCount: number;
    duplicateActiveUrlCount: number;
    missingLogoCount: number;
    brokenHighFailCount: number;
    epgSlotsCount: number;
    sqlConnected: boolean | null;
  };
  auditedAt: string;
}

let lastAuditReport: PerfectionAuditReport | null = null;

function isValidHttpUrl(raw: unknown): boolean {
  const s = String(raw || "").trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function getLastPerfectionAuditReport(): PerfectionAuditReport | null {
  return lastAuditReport;
}

function gradeFromScore(score: number): PerfectionAuditReport["grade"] {
  if (score >= 95) return "Kusursuz";
  if (score >= 85) return "Çok İyi";
  if (score >= 70) return "İyi";
  if (score >= 50) return "Dikkat";
  return "Kritik";
}

function buildDeterministicVerdict(report: Pick<PerfectionAuditReport, "score" | "checks" | "fixesApplied">): string {
  const fails = report.checks.filter((c) => c.status === "fail");
  const warns = report.checks.filter((c) => c.status === "warn");
  const parts: string[] = [];
  parts.push(`Sistem kusursuzluk skoru: ${report.score}/100 (${gradeFromScore(report.score)}).`);
  if (report.fixesApplied.length > 0) {
    parts.push(`Güvenli otomatik onarım: ${report.fixesApplied.join("; ")}.`);
  }
  if (fails.length > 0) {
    parts.push(`Kritik bulgular: ${fails.map((f) => f.title).join(", ")}.`);
  } else if (warns.length > 0) {
    parts.push(`İyileştirme önerileri: ${warns.map((w) => w.title).join(", ")}.`);
  } else {
    parts.push("Tüm alt sistemler sağlıklı ve kusursuz çalışıyor.");
  }
  return parts.join(" ");
}

export function evaluateStoreIntegrity(
  store: any,
  autoFix: boolean,
): {
  stats: Omit<PerfectionAuditReport["stats"], "sqlConnected">;
  fixesApplied: string[];
  mutated: boolean;
} {
  const streams: any[] = Array.isArray(store?.user_streams) ? store.user_streams : [];
  const fixesApplied: string[] = [];
  let mutated = false;

  let trimmedTitles = 0;
  let restoredLowQuality = 0;
  let autoQuarantinedDead = 0;

  if (autoFix) {
    const nowIso = new Date().toISOString();
    for (const s of streams) {
      if (s.deleted_at) continue;
      const rawTitle = String(s.title || "");
      const cleanTitle = rawTitle.replace(/\s+/g, " ").trim();
      if (cleanTitle && cleanTitle !== rawTitle) {
        s.title = cleanTitle;
        s.normalized_title = cleanTitle.toLowerCase();
        s.updated_at = nowIso;
        trimmedTitles++;
        mutated = true;
      }

      if (typeof s.quarantine_reason === "string" && s.quarantine_reason.startsWith("low_quality")) {
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.updated_at = nowIso;
        restoredLowQuality++;
        mutated = true;
      }

      if (
        s.manual_lock !== true &&
        s.is_active !== false &&
        Number(s.failure_count || 0) >= 3 &&
        s.status === "dead"
      ) {
        s.is_active = false;
        s.quarantine_reason = "link_health_failed";
        s.updated_at = nowIso;
        autoQuarantinedDead++;
        mutated = true;
      }
    }

    if (trimmedTitles > 0) fixesApplied.push(`${trimmedTitles} başlık boşluğu temizlendi`);
    if (restoredLowQuality > 0) fixesApplied.push(`${restoredLowQuality} yanlış karantina yayını geri açıldı`);
    if (autoQuarantinedDead > 0) fixesApplied.push(`${autoQuarantinedDead} kesin ölü link (3+ hata) karantinaya alındı`);
  }

  let activeStreams = 0;
  let quarantinedStreams = 0;
  let deletedStreams = 0;
  let invalidUrlCount = 0;
  let missingLogoCount = 0;
  let brokenHighFailCount = 0;
  const activeUrlSet = new Set<string>();
  let duplicateActiveUrlCount = 0;

  for (const s of streams) {
    if (s.deleted_at) {
      deletedStreams++;
      continue;
    }
    const isActive = s.is_active !== false && !s.quarantine_reason;
    if (isActive) {
      activeStreams++;
      const urlStr = String(s.source_url || "").trim();
      if (!isValidHttpUrl(urlStr)) {
        invalidUrlCount++;
      } else {
        const key = urlStr.toLowerCase();
        if (activeUrlSet.has(key)) duplicateActiveUrlCount++;
        else activeUrlSet.add(key);
      }
      if (!s.logo && !s.poster && s.category === "Live TV") {
        missingLogoCount++;
      }
      if (Number(s.failure_count || 0) >= 3 || s.status === "dead") {
        brokenHighFailCount++;
      }
    } else {
      quarantinedStreams++;
    }
  }

  const epgSlotsCount =
    (Array.isArray(store?.tg_tv_schedule) ? store.tg_tv_schedule.length : 0) +
    (Array.isArray(store?.epg_programmes) ? store.epg_programmes.length : 0);

  return {
    stats: {
      activeStreams,
      quarantinedStreams,
      deletedStreams,
      invalidUrlCount,
      duplicateActiveUrlCount,
      missingLogoCount,
      brokenHighFailCount,
      epgSlotsCount,
    },
    fixesApplied,
    mutated,
  };
}

export async function runPerfectionAudit(opts: {
  autoFix?: boolean;
  withAi?: boolean;
  actorLabel?: string;
} = {}): Promise<PerfectionAuditReport> {
  const autoFix = Boolean(opts.autoFix);
  const withAi = opts.withAi !== false;

  const store = loadStore(true);
  const evaluated = evaluateStoreIntegrity(store, autoFix);
  if (evaluated.mutated) {
    saveStore(store);
  }

  let sqlConnected: boolean | null = null;
  if (isSqlConfigured()) {
    try {
      await withSqlRetry(async () => {
        await db.execute(sql`SELECT 1`);
      }, 1);
      sqlConnected = true;
    } catch {
      sqlConnected = false;
    }
  }

  const nim = getNvidiaNimRoutingStatus();
  const distinctPrimaries = new Set(Object.values(AI_TASK_ROUTING).map((r) => r.primaryModel)).size;
  const totalTasks = Object.keys(AI_TASK_ROUTING).length;

  const checks: AuditCheckItem[] = [];
  let score = 100;

  // 1. AI Gateway
  if (!nim.nvidiaConfigured) {
    score -= 20;
    checks.push({
      id: "ai-key",
      area: "Yapay Zeka",
      title: "NVIDIA NIM Anahtarı",
      status: "fail",
      detail: "NVIDIA_API_KEY tanımlı değil; yapay zeka yedek modda çalışıyor.",
    });
  } else if (nim.keyCooldownActive) {
    score -= 12;
    checks.push({
      id: "ai-key",
      area: "Yapay Zeka",
      title: "NVIDIA NIM Bağlantısı",
      status: "warn",
      detail: `Anahtar beklemede (${nim.keyCooldownReason || "cooldown"}).`,
    });
  } else {
    checks.push({
      id: "ai-key",
      area: "Yapay Zeka",
      title: "NVIDIA NIM Aktif",
      status: "pass",
      detail: `${NVIDIA_NIM_CATALOG.length} model kayıtlı, ${distinctPrimaries}/${totalTasks} ayrı uzman model atandı.`,
    });
  }

  if (distinctPrimaries !== totalTasks) {
    score -= 8;
    checks.push({
      id: "ai-routing",
      area: "Yapay Zeka",
      title: "Model Çakışması",
      status: "warn",
      detail: `Bazı görevler aynı birincil modeli paylaşıyor (${distinctPrimaries}/${totalTasks}).`,
    });
  }

  // 2. Catalog & Streams
  const st = evaluated.stats;
  if (st.activeStreams === 0) {
    score -= 25;
    checks.push({
      id: "catalog-active",
      area: "Katalog",
      title: "Aktif Yayın Sayısı",
      status: "fail",
      detail: "Katalogda aktif yayın bulunamadı.",
    });
  } else {
    checks.push({
      id: "catalog-active",
      area: "Katalog",
      title: "Aktif Katalog",
      status: "pass",
      detail: `${st.activeStreams.toLocaleString("tr-TR")} aktif, ${st.quarantinedStreams.toLocaleString("tr-TR")} karantina, ${st.deletedStreams.toLocaleString("tr-TR")} silinen.`,
    });
  }

  if (st.invalidUrlCount > 0) {
    score -= Math.min(18, st.invalidUrlCount * 2);
    checks.push({
      id: "urls-invalid",
      area: "Bağlantılar",
      title: "Geçersiz Yayın URL",
      status: st.invalidUrlCount > 5 ? "fail" : "warn",
      detail: `${st.invalidUrlCount} aktif yayında geçersiz veya boş URL var.`,
    });
  } else {
    checks.push({
      id: "urls-invalid",
      area: "Bağlantılar",
      title: "URL Format Sağlığı",
      status: "pass",
      detail: "Tüm aktif yayınların HTTP/HTTPS adres formatı geçerli.",
    });
  }

  if (st.brokenHighFailCount > 0) {
    score -= Math.min(15, st.brokenHighFailCount);
    checks.push({
      id: "urls-dead",
      area: "Bağlantılar",
      title: "Yüksek Hatalı Aktif Linkler",
      status: st.brokenHighFailCount > 10 ? "fail" : "warn",
      detail: `${st.brokenHighFailCount} aktif yayında 3+ ardışık hata veya ölü işaret var.`,
    });
  } else {
    checks.push({
      id: "urls-dead",
      area: "Bağlantılar",
      title: "Ölü Link Kontrolü",
      status: "pass",
      detail: "Aktif listede 3+ hatalı ölü yayın bulunmuyor.",
    });
  }

  if (st.duplicateActiveUrlCount > 0) {
    score -= Math.min(10, Math.ceil(st.duplicateActiveUrlCount / 2));
    checks.push({
      id: "urls-dup",
      area: "Katalog",
      title: "Yinelenen Aktif Yayın URL",
      status: "warn",
      detail: `${st.duplicateActiveUrlCount} aktif kayıt aynı URL adresini paylaşıyor.`,
    });
  }

  if (st.missingLogoCount > 0) {
    score -= Math.min(8, Math.ceil(st.missingLogoCount / 15));
    checks.push({
      id: "logos",
      area: "Katalog",
      title: "Eksik Kanal Logoları",
      status: "warn",
      detail: `${st.missingLogoCount} Canlı TV kanalında logo/poster eksik.`,
    });
  } else {
    checks.push({
      id: "logos",
      area: "Katalog",
      title: "Kanal Logoları",
      status: "pass",
      detail: "Tüm aktif Canlı TV kanallarında görsel/logo mevcut.",
    });
  }

  // 3. EPG
  if (st.epgSlotsCount === 0) {
    score -= 8;
    checks.push({
      id: "epg",
      area: "EPG & TG TV",
      title: "EPG / Yayın Akışı Verisi",
      status: "warn",
      detail: "Kayıtlı EPG veya TG TV programı bulunmuyor.",
    });
  } else {
    checks.push({
      id: "epg",
      area: "EPG & TG TV",
      title: "EPG & TG TV Akışı",
      status: "pass",
      detail: `${st.epgSlotsCount.toLocaleString("tr-TR")} yayın akışı/program kaydı mevcut.`,
    });
  }

  // 4. Database
  if (sqlConnected === true) {
    checks.push({
      id: "db-sql",
      area: "Veritabanı",
      title: "Cloud SQL PostgreSQL",
      status: "pass",
      detail: "Bağlantı aktif (SELECT 1 başarılı).",
    });
  } else if (sqlConnected === false) {
    score -= 15;
    checks.push({
      id: "db-sql",
      area: "Veritabanı",
      title: "Cloud SQL PostgreSQL",
      status: "fail",
      detail: "Cloud SQL yanıt vermedi; uygulama JSON yedek deposuyla çalışıyor.",
    });
  } else {
    checks.push({
      id: "db-sql",
      area: "Veritabanı",
      title: "Yerel Veri Deposu",
      status: "pass",
      detail: "Native JSON veri deposu okunabilir ve aktif.",
    });
  }

  // 5. Security
  const recentAudit: any[] = Array.isArray(store?.audit_logs) ? store.audit_logs.slice(-40) : [];
  const criticalSecCount = recentAudit.filter((l) => l.level === "error" || String(l.action || "").includes("login_failed")).length;
  if (criticalSecCount >= 5) {
    score -= 8;
    checks.push({
      id: "security",
      area: "Güvenlik",
      title: "Son Güvenlik Uyarıları",
      status: "warn",
      detail: `Son 40 işlem içinde ${criticalSecCount} hatalı giriş veya kritik uyarı var.`,
    });
  } else {
    checks.push({
      id: "security",
      area: "Güvenlik",
      title: "Güvenlik & Erişim",
      status: "pass",
      detail: "Anormal oturum açma veya kritik güvenlik olayı tespit edilmedi.",
    });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let verdict = buildDeterministicVerdict({ score, checks, fixesApplied: evaluated.fixesApplied });
  let aiPowered = false;
  let supervisorModel = AI_TASK_ROUTING.qa_supervisor.primaryModel;

  if (withAi && nim.nvidiaConfigured && !nim.keyCooldownActive) {
    const promptPayload = {
      score,
      grade: gradeFromScore(score),
      stats: { ...st, sqlConnected },
      fixesApplied: evaluated.fixesApplied,
      issues: checks.filter((c) => c.status !== "pass").map((c) => ({ area: c.area, status: c.status, title: c.title, detail: c.detail })),
    };
    const aiRes = await callNvidiaNimTask({
      task: "qa_supervisor",
      prompt: `TG NexoRA TV canlı sistem denetim sonuçlarını incele ve yöneticiye en fazla 3 kısa Türkçe cümleyle net durum değerlendirmesi + en öncelikli aksiyonu yaz:\n${JSON.stringify(promptPayload)}`,
      systemInstruction:
        "Sen TG NexoRA TV AI Kusursuzluk Denetçisi (Baş Müfettiş) ajanısın. Abartmadan, sadece verilen gerçek metriklere dayanarak net Türkçe rapor ver.",
      timeoutMs: 10_000,
      maxTokens: 220,
    });
    if (aiRes.ok && aiRes.text) {
      verdict = aiRes.text;
      aiPowered = true;
      supervisorModel = aiRes.model;
    }
  }

  const report: PerfectionAuditReport = {
    ok: true,
    score,
    grade: gradeFromScore(score),
    checks,
    fixesApplied: evaluated.fixesApplied,
    totalFixes: evaluated.fixesApplied.length,
    verdict,
    aiPowered,
    supervisorModel,
    stats: { ...st, sqlConnected },
    auditedAt: new Date().toISOString(),
  };

  lastAuditReport = report;

  if (evaluated.fixesApplied.length > 0 || score < 70) {
    await logAudit({
      action: "ai.perfection_audit",
      source: "qa_supervisor",
      level: score >= 85 ? "success" : score >= 70 ? "info" : "warn",
      actorLabel: opts.actorLabel || "ai-supervisor",
      message: `Baş Müfettiş Skoru: ${score}/100 (${report.grade}) · ${evaluated.fixesApplied.join(", ") || "Onarım gerekmedi"}`,
    }).catch(() => {});
  }

  return report;
}
