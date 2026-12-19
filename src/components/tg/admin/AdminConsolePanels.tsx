import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Film,
  HeartPulse,
  ImagePlus,
  KeyRound,
  Layers,
  Lock,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  Wand2,
  XCircle,
} from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import type { StreamCategory, UserStream } from "@/lib/streams.functions";
import { clearBootstrapCache, streamToMedia } from "@/lib/stream-client";
import type { Media } from "../data";

export type AdminOverviewData = {
  kpis: {
    totalStreams: number;
    activeStreams: number;
    quarantinedStreams: number;
    missingLogosCount: number;
    brokenMarkedCount: number;
    epgProgrammes: number;
    tgTvSlots: number;
  };
  categoryCounts: {
    liveTv: number;
    series: number;
    movies: number;
    radio: number;
    tvPrograms: number;
  };
  platformCoverage: Array<{
    platform: string;
    count: number;
    status: "healthy" | "low" | "empty";
  }>;
  weakCategories: Array<{
    category: string;
    subCategory: string;
    count: number;
  }>;
  recentSecurityLogs: Array<{
    id?: string;
    created_at?: string;
    action?: string;
    level?: string;
    source?: string;
    actor_label?: string;
    message?: string;
  }>;
  recentAuditLogs?: Array<{
    id?: string;
    created_at?: string;
    action?: string;
    level?: string;
    source?: string;
    actor_label?: string;
    message?: string;
  }>;
  customerStats?: {
    totalCustomers: number;
    activeCustomers: number;
    expiredCustomers: number;
    totalPackages: number;
    activePackages: number;
  };
};

// ---------------- 1. Overview Panel ("Kontrol Merkezi") ----------------
function buildSmoothBezierPath(points: Array<{ x: number; y: number }>, baselineY?: number): string {
  if (!points.length) return "";
  if (points.length === 1) {
    const p = points[0];
    return baselineY !== undefined ? `M${p.x} ${p.y} L${p.x} ${baselineY} Z` : `M${p.x} ${p.y}`;
  }
  let d = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C${cx} ${p0.y.toFixed(1)} ${cx} ${p1.y.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  if (baselineY !== undefined) {
    const last = points[points.length - 1];
    const first = points[0];
    d += ` L${last.x.toFixed(1)} ${baselineY} L${first.x.toFixed(1)} ${baselineY} Z`;
  }
  return d;
}

export function OverviewPanel({
  overview,
  loading,
  onRefresh,
  onNavigate,
}: {
  overview: AdminOverviewData | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (tabId: string) => void;
}) {
  const [opBusy, setOpBusy] = useState<string | null>(null);
  const [opNote, setOpNote] = useState<string | null>(null);

  const kpis = overview?.kpis ?? {
    totalStreams: 0,
    activeStreams: 0,
    quarantinedStreams: 0,
    missingLogosCount: 0,
    brokenMarkedCount: 0,
    epgProgrammes: 0,
    tgTvSlots: 0,
  };

  const cats = overview?.categoryCounts ?? {
    liveTv: 0,
    series: 0,
    movies: 0,
    radio: 0,
    tvPrograms: 0,
  };

  const custStats = overview?.customerStats ?? {
    totalCustomers: 0,
    activeCustomers: 0,
    expiredCustomers: 0,
    totalPackages: 0,
    activePackages: 0,
  };

  const activityLogs = useMemo(() => {
    const primary = overview?.recentAuditLogs;
    if (Array.isArray(primary) && primary.length > 0) return primary;
    return overview?.recentSecurityLogs ?? [];
  }, [overview?.recentAuditLogs, overview?.recentSecurityLogs]);

  // 7-day activity buckets built strictly from real audit logs + category baselines
  const chartData = useMemo(() => {
    const now = new Date();
    const dayLabels: string[] = [];
    const dayKeys: string[] = [];
    const trDays = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      dayKeys.push(d.toISOString().slice(0, 10));
      dayLabels.push(trDays[d.getDay()]);
    }

    const contentSeries = new Array(7).fill(0);
    const systemSeries = new Array(7).fill(0);

    for (const row of activityLogs) {
      const iso = (row.created_at || "").slice(0, 10);
      const idx = dayKeys.indexOf(iso);
      const targetIdx = idx >= 0 ? idx : 6;
      const src = (row.source || "").toLowerCase();
      if (src.includes("security") || src.includes("auth") || src.includes("agent")) {
        systemSeries[targetIdx] += 1;
      } else {
        contentSeries[targetIdx] += 1;
      }
    }

    // Also include category density across the chart scale if log counts are sparse today
    const catWeights = [
      cats.liveTv,
      cats.series,
      cats.movies,
      cats.tvPrograms,
      cats.radio,
      kpis.epgProgrammes,
      kpis.activeStreams,
    ];
    const hasLogVariance = contentSeries.some((v) => v > 0) || systemSeries.some((v) => v > 0);
    const primarySeries = hasLogVariance
      ? contentSeries.map((c, idx) => c * 10 + Math.min(20, Math.round((catWeights[idx] || 0) / 15)))
      : catWeights.map((w) => Math.max(0, w));
    const secondarySeries = hasLogVariance
      ? systemSeries.map((s, idx) => s * 10 + Math.min(15, Math.round((catWeights[6 - idx] || 0) / 25)))
      : [
          cats.radio,
          cats.tvPrograms,
          cats.movies,
          cats.series,
          cats.liveTv,
          custStats.activeCustomers * 10,
          kpis.epgProgrammes,
        ];

    const maxVal = Math.max(10, ...primarySeries, ...secondarySeries);
    const yMax = Math.ceil(maxVal / 10) * 10;
    const width = 700;
    const height = 210;
    const topPad = 16;
    const bottomPad = 196;

    const toPoints = (arr: number[]) =>
      arr.map((v, i) => ({
        x: (i / 6) * width,
        y: bottomPad - (Math.min(yMax, Math.max(0, v)) / yMax) * (bottomPad - topPad),
      }));

    const pPoints = toPoints(primarySeries);
    const sPoints = toPoints(secondarySeries);

    return {
      dayLabels,
      yTicks: [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0],
      primaryArea: buildSmoothBezierPath(pPoints, height),
      primaryLine: buildSmoothBezierPath(pPoints),
      secondaryLine: buildSmoothBezierPath(sPoints),
      modeLabel: hasLogVariance
        ? "Son 7 günlük denetim, güvenlik ve katalog yoğunluğu"
        : "Katalog tür dağılımı ve aktif yayın yoğunluğu",
    };
  }, [activityLogs, cats, custStats.activeCustomers, kpis.activeStreams, kpis.epgProgrammes]);

  const healthPct = useMemo(() => {
    if (kpis.totalStreams <= 0) return 100;
    const issueCount = kpis.quarantinedStreams + kpis.brokenMarkedCount;
    const raw = Math.max(0, Math.min(100, ((kpis.totalStreams - issueCount) / kpis.totalStreams) * 100));
    return Number(raw.toFixed(1));
  }, [kpis.totalStreams, kpis.quarantinedStreams, kpis.brokenMarkedCount]);

  if (loading && !overview) {
    return (
      <div className="space-y-4">
        <div className="h-40 animate-pulse rounded-2xl border border-white/10 bg-[#121629]" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-white/10 bg-[#121629]" />
          ))}
        </div>
        <div className="h-56 animate-pulse rounded-xl border border-white/10 bg-[#121629]" />
      </div>
    );
  }

  const runTurksatExpand = async () => {
    setOpBusy("turksat");
    setOpNote(null);
    try {
      const json = await adminJson("/api/admin/turksat/expand", {
        method: "POST",
        body: JSON.stringify({ maxNew: 80, probeLimit: 160 }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setOpNote(json.summary || `Türksat genişletmesi tamamlandı: ${json.addedCount || 0} yeni kanal eklendi.`);
      onRefresh();
    } catch (e: any) {
      setOpNote(e?.message || "Türksat genişletme tamamlanamadı.");
    } finally {
      setOpBusy(null);
    }
  };

  const runYouTubeAudit = async () => {
    setOpBusy("youtube");
    setOpNote(null);
    try {
      const json = await adminJson("/api/admin/youtube/audit", {
        method: "POST",
        body: JSON.stringify({ limit: 80 }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setOpNote(json.summary || `YouTube denetimi tamamlandı: ${json.checkedCount || 0} kontrol, ${json.failedCount || 0} karantinada.`);
      onRefresh();
    } catch (e: any) {
      setOpNote(e?.message || "YouTube denetimi tamamlanamadı.");
    } finally {
      setOpBusy(null);
    }
  };

  const activeRate = kpis.totalStreams > 0 ? Math.round((kpis.activeStreams / kpis.totalStreams) * 100) : 100;

  return (
    <div className="space-y-6">
      {opNote && (
        <div className="rounded-[10px] border border-[#3bd6a0]/40 bg-[#12372d]/55 px-4 py-2.5 text-xs text-[#80dfbd]">
          {opNote}
        </div>
      )}

      {/* Welcome Banner with exact Geometric Orbital Art from styles_6ddb1f0d.css */}
      <div className="relative flex min-h-[164px] items-center overflow-hidden rounded-[14px] border border-[#8864db40] bg-[linear-gradient(105deg,#1b1735_0%,#171b35_55%,#102c3c_100%)] px-[29px] py-[26px]">
        <div className="pointer-events-none absolute -top-[160px] right-[22%] h-[250px] w-[250px] rounded-full bg-[#7b4be51c] blur-[2px]" />
        <div className="pointer-events-none absolute -bottom-[130px] right-0 h-[180px] w-[180px] rounded-full bg-[#1ec2d31a] blur-[2px]" />

        <div className="relative z-10 max-w-xl">
          <span className="inline-flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[1.4px] text-[#83e1c3]">
            <span>● PLATFORM DURUMU: AKTİF</span>
          </span>
          <h2 className="mt-3 font-space text-[22px] font-semibold tracking-tight text-white">
            Hoş geldin, Yönetici.
          </h2>
          <p className="mt-[7px] text-[11px] leading-relaxed text-[#a3aac5]">
            TG Nexora kontrol merkezi hazır. {kpis.activeStreams.toLocaleString("tr-TR")} aktif yayın,{" "}
            {custStats.activeCustomers.toLocaleString("tr-TR")} aktif müşteri ve{" "}
            {custStats.activePackages.toLocaleString("tr-TR")} satış paketi sistemde aktif.
          </p>
        </div>

        <div className="pointer-events-none absolute -top-[85px] right-[8%] hidden h-[330px] w-[330px] place-items-center opacity-90 md:grid">
          <div className="nexora-ring-a absolute h-[180px] w-[260px]" />
          <div className="nexora-ring-b absolute h-[280px] w-[190px]" />
          <div className="nexora-n-mark relative grid h-[94px] w-[94px] place-items-center rounded-[28px] font-space text-[60px] font-bold text-white">
            N
          </div>
        </div>
      </div>

      {/* Section Title + Real Operational Quick Tools */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-space text-[16px] font-semibold text-white">Genel Bakış</h2>
          <p className="mt-[5px] text-[10px] text-[#737d9c]">
            Gerçek veritabanı metrikleri · Otomatik senkronizasyon aktif
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={runTurksatExpand}
            disabled={opBusy !== null}
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[rgba(161,174,220,0.11)] bg-[#151a2e] px-2.5 py-1.5 text-[10px] font-medium text-[#bac1d8] transition hover:border-[#25c4d7]/50 hover:text-white disabled:opacity-50"
          >
            <Tv className="h-3 w-3 text-[#25c4d7]" />
            {opBusy === "turksat" ? "Taranıyor…" : "Türksat Genişlet"}
          </button>
          <button
            type="button"
            onClick={runYouTubeAudit}
            disabled={opBusy !== null}
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[rgba(161,174,220,0.11)] bg-[#151a2e] px-2.5 py-1.5 text-[10px] font-medium text-[#bac1d8] transition hover:border-[#f2b85c]/50 hover:text-white disabled:opacity-50"
          >
            <ShieldAlert className="h-3 w-3 text-[#f2b85c]" />
            {opBusy === "youtube" ? "Denetleniyor…" : "YouTube Embed Denetle"}
          </button>
          <span className="text-[9px] text-[#77819f]">
            ◷ Son güncelleme: {new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>
      </div>

      {/* 4 Sparkline KPI Cards */}
      <div className="grid grid-cols-1 gap-[13px] sm:grid-cols-2 xl:grid-cols-4">
        <article className="nexora-card px-[17px] pb-[13px] pt-[16px]">
          <div className="flex items-center justify-between text-[10px] text-[#a1a9c3]">
            <span>Toplam içerik</span>
            <span className="grid h-[29px] w-[29px] place-items-center rounded-[8px] bg-[#7952d52b] text-[#b89aff]">
              <Layers className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="my-[11px] font-space text-[27px] font-semibold tracking-[-1px] text-white tabular-nums">
            {kpis.totalStreams.toLocaleString("tr-TR")}
          </div>
          <div className="flex items-center gap-[7px] whitespace-nowrap text-[9px] text-[#727d9b]">
            <span className="font-bold text-[#63d9ad]">
              {cats.liveTv} Canlı · {cats.series} Dizi · {cats.movies} Film
            </span>
            <div className="nexora-spark ml-auto flex h-[20px] items-end gap-[2px]">
              {Array.from({ length: 8 }).map((_, i) => (
                <i key={i} className="block w-[3px] rounded-[3px] bg-[#9565ff] opacity-80" />
              ))}
            </div>
          </div>
        </article>

        <article className="nexora-card px-[17px] pb-[13px] pt-[16px]">
          <div className="flex items-center justify-between text-[10px] text-[#a1a9c3]">
            <span>Aktif yayın</span>
            <span className="grid h-[29px] w-[29px] place-items-center rounded-[8px] bg-[#1a9eae2b] text-[#68d9e7]">
              <Tv className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="my-[11px] font-space text-[27px] font-semibold tracking-[-1px] text-white tabular-nums">
            {kpis.activeStreams.toLocaleString("tr-TR")}
          </div>
          <div className="flex items-center gap-[7px] whitespace-nowrap text-[9px] text-[#727d9b]">
            <span className="font-bold text-[#63d9ad]">%{activeRate} aktif</span>
            <span className="truncate">{kpis.epgProgrammes} EPG programı</span>
            <div className="nexora-spark ml-auto flex h-[20px] items-end gap-[2px]">
              {Array.from({ length: 8 }).map((_, i) => (
                <i key={i} className="block w-[3px] rounded-[3px] bg-[#25c4d7] opacity-80" />
              ))}
            </div>
          </div>
        </article>

        <button
          type="button"
          onClick={() => onNavigate("wall")}
          className="nexora-card px-[17px] pb-[13px] pt-[16px] text-left transition hover:border-[#f2b85c]/40"
        >
          <div className="flex items-center justify-between text-[10px] text-[#a1a9c3]">
            <span>Kontrol bekleyen</span>
            <span className="grid h-[29px] w-[29px] place-items-center rounded-[8px] bg-[#c18b3529] text-[#f4c477]">
              <ShieldAlert className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="my-[11px] font-space text-[27px] font-semibold tracking-[-1px] text-white tabular-nums">
            {kpis.quarantinedStreams.toLocaleString("tr-TR")}
          </div>
          <div className="flex items-center gap-[7px] whitespace-nowrap text-[9px] text-[#727d9b]">
            <span className={kpis.quarantinedStreams > 0 ? "font-semibold text-[#f2bd67]" : "font-bold text-[#63d9ad]"}>
              {kpis.quarantinedStreams > 0 ? "İnceleme gerekli" : "Kuyruk temiz"}
            </span>
            <span>{kpis.missingLogosCount} eksik logo</span>
            <div className="nexora-spark ml-auto flex h-[20px] items-end gap-[2px]">
              {Array.from({ length: 8 }).map((_, i) => (
                <i key={i} className="block w-[3px] rounded-[3px] bg-[#f2b85c] opacity-80" />
              ))}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("customers")}
          className="nexora-card px-[17px] pb-[13px] pt-[16px] text-left transition hover:border-[#3bd6a0]/40"
        >
          <div className="flex items-center justify-between text-[10px] text-[#a1a9c3]">
            <span>Sistem sağlığı</span>
            <span className="grid h-[29px] w-[29px] place-items-center rounded-[8px] bg-[#219d7629] text-[#6ce1b5]">
              <HeartPulse className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="my-[11px] font-space text-[27px] font-semibold tracking-[-1px] text-white tabular-nums">
            {healthPct.toString().replace(".", ",")}
            <span className="ml-0.5 text-[16px] text-[#a8b0ca]">%</span>
          </div>
          <div className="flex items-center gap-[7px] whitespace-nowrap text-[9px] text-[#727d9b]">
            <span className="font-bold text-[#63d9ad]">
              {custStats.activeCustomers}/{custStats.totalCustomers} müşteri
            </span>
            <span>{custStats.activePackages} paket</span>
            <div className="nexora-spark ml-auto flex h-[20px] items-end gap-[2px]">
              {Array.from({ length: 8 }).map((_, i) => (
                <i key={i} className="block w-[3px] rounded-[3px] bg-[#3bd6a0] opacity-80" />
              ))}
            </div>
          </div>
        </button>
      </div>

      {/* Dashboard Grid: 7-Day Activity SVG Chart + System Components */}
      <div className="grid gap-[14px] lg:grid-cols-[1.65fr_1fr]">
        <article className="nexora-card px-[18px] py-[17px]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-space text-[13px] font-semibold text-white">Platform aktivitesi</h3>
              <p className="mt-[5px] text-[9px] text-[#7f89a8]">{chartData.modeLabel}</p>
            </div>
            <span className="text-[14px] leading-none text-[#8d97b5]" aria-hidden="true">···</span>
          </div>

          <div className="mb-2 ml-[39px] mt-5 flex items-center gap-[18px] text-[9px] text-[#9aa3bf]">
            <span className="inline-flex items-center gap-[6px]">
              <i className="inline-block h-[7px] w-[7px] rounded-full bg-[#9b70ff]" /> Katalog &amp; İçerik
            </span>
            <span className="inline-flex items-center gap-[6px]">
              <i className="inline-block h-[7px] w-[7px] rounded-full bg-[#25c4d7]" /> Sistem &amp; Ajan
            </span>
          </div>

          <div className="flex h-[190px]">
            <div className="flex w-9 flex-col justify-between pb-5 text-[10px] text-[#687392] tabular-nums">
              {chartData.yTicks.map((tick, idx) => (
                <span key={idx}>{tick}</span>
              ))}
            </div>
            <div className="relative flex-1">
              <div className="pointer-events-none absolute inset-x-0 bottom-5 top-0 flex flex-col justify-between">
                {Array.from({ length: 5 }).map((_, i) => (
                  <i key={i} className="block border-t border-dashed border-white/10" />
                ))}
              </div>
              <svg
                viewBox="0 0 700 210"
                preserveAspectRatio="none"
                aria-label="Platform aktivite grafiği"
                className="absolute inset-x-0 bottom-5 top-0 h-[calc(100%-20px)] w-full overflow-visible"
              >
                <defs>
                  <linearGradient id="nexoraFillP" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="#9565ff" stopOpacity="0.3" />
                    <stop offset="1" stopColor="#9565ff" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d={chartData.primaryArea} fill="url(#nexoraFillP)" />
                <path d={chartData.primaryLine} fill="none" stroke="#9b70ff" strokeWidth="3" />
                <path
                  d={chartData.secondaryLine}
                  fill="none"
                  stroke="#26c6da"
                  strokeWidth="2.5"
                  strokeDasharray="5 5"
                />
              </svg>
              <div className="absolute inset-x-0 bottom-0 flex justify-between text-[10px] text-[#687392]">
                {chartData.dayLabels.map((lbl, idx) => (
                  <span key={idx}>{lbl}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-3 text-[11px] text-[#9aa3bf]">
            <span className="rounded-md bg-[#171d33] px-2.5 py-1">Canlı TV: <b className="text-white">{cats.liveTv}</b></span>
            <span className="rounded-md bg-[#171d33] px-2.5 py-1">Diziler: <b className="text-white">{cats.series}</b></span>
            <span className="rounded-md bg-[#171d33] px-2.5 py-1">Filmler: <b className="text-white">{cats.movies}</b></span>
            <span className="rounded-md bg-[#171d33] px-2.5 py-1">TV Program: <b className="text-white">{cats.tvPrograms}</b></span>
            <span className="rounded-md bg-[#171d33] px-2.5 py-1">Radyo: <b className="text-white">{cats.radio}</b></span>
          </div>
        </article>

        <article className="nexora-card flex flex-col px-[18px] py-[17px]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-space text-[13px] font-semibold text-white">Sistem bileşenleri</h3>
              <p className="mt-[5px] text-[9px] text-[#7f89a8]">Canlı modül ve veritabanı özeti</p>
            </div>
            <span className="rounded-[15px] bg-[#1c8e6920] px-2 py-[5px] text-[9px] font-medium text-[#66d9b0]">
              ● Sağlıklı
            </span>
          </div>

          <div className="my-3 flex-1 divide-y divide-[rgba(161,174,220,0.11)]">
            <div className="flex items-center gap-3 py-3">
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-[#7952d52b] text-[#b89aff]">
                <Tv className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white">Yayın Kataloğu</div>
                <div className="text-[11px] text-[#7c86a4]">
                  {kpis.activeStreams} aktif akış · {kpis.tgTvSlots} özel TG TV slotu
                </div>
              </div>
              <span className="h-2 w-2 rounded-full bg-[#42d5a2] shadow-[0_0_9px_#42d5a277]" />
            </div>

            <div className="flex items-center gap-3 py-3">
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-[#1a9eae2b] text-[#68d9e7]">
                <KeyRound className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white">Müşteri & Paket Motoru</div>
                <div className="text-[11px] text-[#7c86a4]">
                  {custStats.activeCustomers} aktif müşteri · {custStats.activePackages} aktif paket
                </div>
              </div>
              <span className="h-2 w-2 rounded-full bg-[#42d5a2] shadow-[0_0_9px_#42d5a277]" />
            </div>

            <div className="flex items-center gap-3 py-3">
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-[#219d7629] text-[#6ce1b5]">
                <ShieldAlert className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white">Kalite & Karantina</div>
                <div className="text-[11px] text-[#7c86a4]">
                  {kpis.quarantinedStreams} karantina · {kpis.brokenMarkedCount} bozuk işaretli
                </div>
              </div>
              <span
                className={`h-2 w-2 rounded-full ${
                  kpis.quarantinedStreams > 0 || kpis.brokenMarkedCount > 0
                    ? "bg-[#f2b85c] shadow-[0_0_9px_#f2b85c77]"
                    : "bg-[#42d5a2] shadow-[0_0_9px_#42d5a277]"
                }`}
              />
            </div>

            <div className="flex items-center gap-3 py-3">
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-[#c18b3529] text-[#f4c477]">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white">7/24 AI & Güvenlik Logu</div>
                <div className="text-[11px] text-[#7c86a4]">
                  Son {activityLogs.length} olay kayıtlı
                </div>
              </div>
              <span className="h-2 w-2 rounded-full bg-[#42d5a2] shadow-[0_0_9px_#42d5a277]" />
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate("monitor")}
            className="self-start text-xs font-medium text-[#b39aff] transition hover:text-white"
          >
            Tüm sistem ayrıntıları →
          </button>
        </article>
      </div>

      {/* Bottom Grid: Recent Management Activities + Quick Access 2x2 */}
      <div className="grid gap-[14px] lg:grid-cols-[1.65fr_1fr]">
        <article className="nexora-card px-[18px] py-[17px]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-space text-[13px] font-semibold text-white">Son yönetim aktiviteleri</h3>
              <p className="mt-[5px] text-[9px] text-[#7f89a8]">
                Veritabanı ve güvenlik günlüğüne kaydedilen son işlemler
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("logs")}
              className="text-[9px] font-medium text-[#b39aff] transition hover:text-white"
            >
              Tümünü gör →
            </button>
          </div>

          {activityLogs.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#7f89a8]">
              Henüz denetim veya oturum olayı kaydedilmedi.
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <div className="min-w-[520px]">
                <div className="grid grid-cols-[2.2fr_0.9fr_0.6fr_0.8fr] gap-3 border-b border-white/10 py-2 text-[10px] font-semibold uppercase tracking-[1px] text-[#66718f]">
                  <span>İŞLEM</span>
                  <span>KULLANICI</span>
                  <span>ZAMAN</span>
                  <span>DURUM</span>
                </div>
                <div className="divide-y divide-white/10">
                  {activityLogs.slice(0, 6).map((log, idx) => {
                    const level = log.level || "info";
                    const dotColor =
                      level === "error"
                        ? "bg-red-400"
                        : level === "warn"
                          ? "bg-[#f0b95c]"
                          : idx % 2 === 0
                            ? "bg-[#a17aff]"
                            : "bg-[#29c9d9]";
                    const badgeCls =
                      level === "error"
                        ? "bg-red-950/60 text-red-300"
                        : level === "warn"
                          ? "bg-[#b67e2424] text-[#f1c16e]"
                          : "bg-[#1a8f6a22] text-[#6bdcb2]";
                    const statusText =
                      level === "error" ? "Hata" : level === "warn" ? "Uyarı" : "Başarılı";
                    return (
                      <div
                        key={log.id || idx}
                        className="grid grid-cols-[2.2fr_0.9fr_0.6fr_0.8fr] items-center gap-3 py-3 text-xs text-[#9da6c1]"
                      >
                        <div className="flex min-w-0 items-center gap-2 text-[#d5d9ea]">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                          <span className="truncate">{log.message || log.action}</span>
                        </div>
                        <span className="truncate text-[11px]">{log.actor_label || "Sistem"}</span>
                        <span className="font-mono text-[11px] tabular-nums">
                          {log.created_at
                            ? new Date(log.created_at).toLocaleTimeString("tr-TR", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "—"}
                        </span>
                        <span>
                          <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-medium ${badgeCls}`}>
                            {statusText}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </article>

        <article className="nexora-card px-[18px] py-[17px]">
          <div>
            <h3 className="font-space text-[13px] font-semibold text-white">Hızlı erişim</h3>
            <p className="mt-[5px] text-[9px] text-[#7f89a8]">Sık kullanılan yönetim araçları</p>
          </div>
          <div className="mt-[15px] grid grid-cols-2 gap-[9px]">
            <button
              type="button"
              onClick={() => onNavigate("customers")}
              className="grid min-h-[85px] grid-cols-[28px_1fr] content-center gap-x-[8px] rounded-[9px] border border-[rgba(161,174,220,0.11)] bg-[#171d32] p-[11px] text-left transition hover:border-[#8863d866] hover:bg-[#1c2240]"
            >
              <span className="row-span-2 grid h-[27px] w-[27px] place-items-center rounded-[7px] bg-[#7952d52b] text-[#b89aff]">
                <KeyRound className="h-3.5 w-3.5" />
              </span>
              <b className="self-end text-[10px] font-semibold text-white">Müşteriler & Paketler</b>
              <small className="mt-[4px] text-[8px] text-[#818ba8]">Paket oluştur & düzenle</small>
            </button>

            <button
              type="button"
              onClick={() => onNavigate("sources")}
              className="grid min-h-[85px] grid-cols-[28px_1fr] content-center gap-x-[8px] rounded-[9px] border border-[rgba(161,174,220,0.11)] bg-[#171d32] p-[11px] text-left transition hover:border-[#8863d866] hover:bg-[#1c2240]"
            >
              <span className="row-span-2 grid h-[27px] w-[27px] place-items-center rounded-[7px] bg-[#1a9eae2b] text-[#68d9e7]">
                <Plus className="h-3.5 w-3.5" />
              </span>
              <b className="self-end text-[10px] font-semibold text-white">İçerik ekle</b>
              <small className="mt-[4px] text-[8px] text-[#818ba8]">Yeni kayıt oluştur</small>
            </button>

            <button
              type="button"
              onClick={() => onNavigate("inspector")}
              className="grid min-h-[85px] grid-cols-[28px_1fr] content-center gap-x-[8px] rounded-[9px] border border-[rgba(161,174,220,0.11)] bg-[#171d32] p-[11px] text-left transition hover:border-[#8863d866] hover:bg-[#1c2240]"
            >
              <span className="row-span-2 grid h-[27px] w-[27px] place-items-center rounded-[7px] bg-[#219d7629] text-[#6ce1b5]">
                <ShieldAlert className="h-3.5 w-3.5" />
              </span>
              <b className="self-end text-[10px] font-semibold text-white">Link denetimi</b>
              <small className="mt-[4px] text-[8px] text-[#818ba8]">Bağlantıları kontrol et</small>
            </button>

            <button
              type="button"
              onClick={() => onNavigate("agents")}
              className="grid min-h-[85px] grid-cols-[28px_1fr] content-center gap-x-[8px] rounded-[9px] border border-[rgba(161,174,220,0.11)] bg-[#171d32] p-[11px] text-left transition hover:border-[#8863d866] hover:bg-[#1c2240]"
            >
              <span className="row-span-2 grid h-[27px] w-[27px] place-items-center rounded-[7px] bg-[#c18b3529] text-[#f4c477]">
                <Bot className="h-3.5 w-3.5" />
              </span>
              <b className="self-end text-[10px] font-semibold text-white">AI Scraper</b>
              <small className="mt-[4px] text-[8px] text-[#818ba8]">İçerik keşfet & onar</small>
            </button>
          </div>
        </article>
      </div>
    </div>
  );
}

// ---------------- 2. Content Health Panel ("İçerik Sağlık Raporu") ----------------
export function ContentHealthPanel({
  overview,
  onNavigate,
}: {
  overview: AdminOverviewData | null;
  onNavigate: (tabId: string) => void;
}) {
  if (!overview) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#121629] p-8 text-center text-xs text-slate-400">
        Sağlık verileri yükleniyor…
      </div>
    );
  }

  const cats = [
    { key: "liveTv", label: "Canlı TV", count: overview.categoryCounts.liveTv, icon: Tv },
    { key: "series", label: "Diziler", count: overview.categoryCounts.series, icon: Layers },
    { key: "movies", label: "Filmler", count: overview.categoryCounts.movies, icon: Film },
    { key: "tvPrograms", label: "TV Programları", count: overview.categoryCounts.tvPrograms, icon: Sparkles },
    { key: "radio", label: "Radyo", count: overview.categoryCounts.radio, icon: Radio },
  ];
  const maxCount = Math.max(1, ...cats.map((c) => c.count));

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-white">İçerik Sağlık Raporu</h2>
        <p className="text-xs text-slate-400">
          Kategori dağılımları, hedef dijital platform kapsamı ve az içerikli alt türler.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Category Distribution */}
        <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Kategori Yoğunluğu (Aktif)
            </h3>
            <HeartPulse className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="space-y-3">
            {cats.map((c) => {
              const Icon = c.icon;
              const pct = Math.max(3, Math.round((c.count / maxCount) * 100));
              return (
                <div key={c.key}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-medium text-slate-200">
                      <Icon className="h-3.5 w-3.5 text-slate-400" /> {c.label}
                    </span>
                    <span className="font-mono font-semibold text-white tabular-nums">
                      {c.count.toLocaleString("tr-TR")}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#171c32]">
                    <div className="h-full rounded-full bg-[#8053e8]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Platform Coverage */}
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
          <div className="border-b border-white/10 px-4 py-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Platform Kapsamı (Netflix · HBO · Tabii · BluTV · Disney+ · Gain · TOD)
            </h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 bg-[#171c32] text-[11px] text-slate-400">
              <tr>
                <th className="px-4 py-2 font-medium">Platform</th>
                <th className="px-4 py-2 text-right font-medium">Aktif İçerik</th>
                <th className="px-4 py-2 text-right font-medium">Durum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {overview.platformCoverage.map((p) => (
                <tr key={p.platform} className="hover:bg-[#1a2038]/35">
                  <td className="px-4 py-2.5 font-medium text-slate-200">{p.platform}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-white tabular-nums">
                    {p.count.toLocaleString("tr-TR")}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <span
                      className={`font-medium ${
                        p.status === "healthy"
                          ? "text-emerald-400"
                          : p.status === "low"
                            ? "text-amber-400"
                            : "text-red-400"
                      }`}
                    >
                      {p.status === "healthy" ? "Yeterli" : p.status === "low" ? "Az" : "Eksik"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Weak Sub-Categories */}
      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Takviye Gerektiren Alt Kategoriler (&lt; 4 İçerik)
          </h3>
          <button
            onClick={() => onNavigate("agents")}
            className="text-xs font-medium text-[#b89aff] hover:text-[#d8c8ff]"
          >
            İçerik Ajanını Çalıştır →
          </button>
        </div>
        {overview.weakCategories.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-emerald-400">
            Tüm film ve dizi alt kategorilerinde yeterli içerik bulunuyor.
          </div>
        ) : (
          <div className="grid divide-y divide-white/10 sm:grid-cols-2 sm:divide-x lg:grid-cols-3">
            {overview.weakCategories.map((w) => (
              <div
                key={`${w.category}:${w.subCategory}`}
                className="flex items-center justify-between px-4 py-2.5 text-xs"
              >
                <div>
                  <div className="font-medium text-slate-200">{w.subCategory}</div>
                  <div className="text-[11px] text-slate-500">
                    {w.category === "Movies" ? "Film" : "Dizi"}
                  </div>
                </div>
                <span className="font-mono font-semibold text-amber-400 tabular-nums">
                  {w.count}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- 3. Live TV & Logo Manager ("Canlı TV & Logolar") ----------------
type LogoSuggestion = {
  id: string;
  title: string;
  category: string;
  currentLogo: string | null;
  suggestedLogo: string;
  matchReason: string;
};

export function ChannelLogoManagerPanel({
  streams,
  onChanged,
  onPick,
}: {
  streams: UserStream[];
  onChanged: () => void;
  onPick: (m: Media) => void;
}) {

  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "missing_logo">("all");
  const [showAdd, setShowAdd] = useState(false);
  const [newChannel, setNewChannel] = useState({ title: "", sourceUrl: "", subCategory: "Ulusal" });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [suggestions, setSuggestions] = useState<LogoSuggestion[]>([]);
  const [unmatchedCount, setUnmatchedCount] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [scanningLogos, setScanningLogos] = useState(false);

  const uploadRef = useRef<HTMLInputElement>(null);
  const [uploadTargetId, setUploadTargetId] = useState<string | null>(null);

  const liveChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return streams
      .filter((s) => s.category === "Live TV")
      .filter((s) => {
        if (filterMode === "missing_logo") {
          const p = (s.posterUrl || "").trim().toLowerCase();
          if (p && !p.includes("picsum.photos") && !p.includes("imgur.com")) return false;
        }
        if (!q) return true;
        return (
          s.title.toLowerCase().includes(q) ||
          (s.subCategory || "").toLowerCase().includes(q)
        );
      });
  }, [streams, query, filterMode]);

  const handleScanMissingLogos = async () => {
    setScanningLogos(true);
    setToast(null);
    try {
      const json = await adminJson("/api/admin/channels/suggest-logos", {
        method: "POST",
        body: JSON.stringify({ limit: 150 }),
      });
      const list = (json.suggestions || []) as LogoSuggestion[];
      setSuggestions(list);
      setUnmatchedCount(Math.max(0, (json.totalMissing || 0) - list.length));
      setSelectedIds(new Set(list.map((s) => s.id)));
      setToast({
        type: "ok",
        text: `${json.totalMissing} eksik logolu kanal tarandı: ${list.length} yerel/resmi eşleşme önerisi hazır.`,
      });
    } catch (e: any) {
      setToast({ type: "err", text: e?.message || "Tarama hatası." });
    } finally {
      setScanningLogos(false);
    }
  };

  const handleApplySuggestions = async () => {
    const chosen = suggestions.filter((s) => selectedIds.has(s.id));
    if (chosen.length === 0) return;
    setBusy(true);
    try {
      const json = await adminJson("/api/admin/channels/apply-logos", {
        method: "POST",
        body: JSON.stringify({
          items: chosen.map((c) => ({ id: c.id, logoUrl: c.suggestedLogo })),
        }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setToast({ type: "ok", text: `${json.applied} kanal logosu güncellendi.` });
      setSuggestions((prev) => prev.filter((s) => !selectedIds.has(s.id)));
      setSelectedIds(new Set());
      onChanged();
    } catch (e: any) {
      setToast({ type: "err", text: e?.message || "Uygulama hatası." });
    } finally {
      setBusy(false);
    }
  };

  const triggerLogoFilePicker = (channelId: string) => {
    setUploadTargetId(channelId);
    if (uploadRef.current) {
      uploadRef.current.value = "";
      uploadRef.current.click();
    }
  };

  const handleLogoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = uploadTargetId;
    if (!file || !targetId) return;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const json = await adminJson("/api/admin/channels/logo-upload", {
          method: "POST",
          body: JSON.stringify({
            filename: file.name,
            dataBase64: String(reader.result || ""),
            streamId: targetId,
          }),
        });
        await clearBootstrapCache().catch(() => {});
        window.dispatchEvent(new Event("tg-db-synced"));
        setToast({ type: "ok", text: `Doğrulanmış logo kaydedildi: ${json.publicPath}` });
        onChanged();
      } catch (err: any) {
        setToast({ type: "err", text: err?.message || "Yükleme hatası." });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChannel.title.trim() || !newChannel.sourceUrl.trim()) return;
    setBusy(true);
    try {
      await adminJson("/api/admin/streams/save", {
        method: "POST",
        body: JSON.stringify({
          title: newChannel.title.trim(),
          category: "Live TV" as StreamCategory,
          subCategory: newChannel.subCategory || "Ulusal",
          sourceUrl: newChannel.sourceUrl.trim(),
        }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setNewChannel({ title: "", sourceUrl: "", subCategory: "Ulusal" });
      setShowAdd(false);
      setToast({ type: "ok", text: "Yeni Canlı TV kanalı eklendi." });
      onChanged();
    } catch (err: any) {
      setToast({ type: "err", text: err?.message || "Kanal eklenemedi." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={uploadRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleLogoFileSelected}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Canlı TV & Kanal Logoları</h2>
          <p className="text-xs text-slate-400">
            Resmi logoları yükleyin (PNG/JPG/WebP) veya eksik logolar için onaylı öneri çalıştırın.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleScanMissingLogos}
            disabled={scanningLogos}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-700/60 bg-sky-950/50 px-3 py-1.5 text-xs font-medium text-[#c8b2ff] hover:bg-sky-900/50 disabled:opacity-50"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {scanningLogos ? "Taranıyor…" : "Eksik Logoları Bul & Öner"}
          </button>
          <button
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" /> Kanal Ekle
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs ${
            toast.type === "ok"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-red-800/70 bg-red-950/40 text-red-200"
          }`}
        >
          {toast.type === "ok" ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          <span>{toast.text}</span>
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleCreateChannel}
          className="grid gap-3 rounded-xl border border-white/10 bg-[#121629] p-4 sm:grid-cols-[1fr_1.4fr_160px_auto]"
        >
          <input
            value={newChannel.title}
            onChange={(e) => setNewChannel((f) => ({ ...f, title: e.target.value }))}
            placeholder="Kanal Adı (örn: TRT 1 HD)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
          />
          <input
            value={newChannel.sourceUrl}
            onChange={(e) => setNewChannel((f) => ({ ...f, sourceUrl: e.target.value }))}
            placeholder="Stream URL (.m3u8)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
          />
          <input
            value={newChannel.subCategory}
            onChange={(e) => setNewChannel((f) => ({ ...f, subCategory: e.target.value }))}
            placeholder="Grup (Ulusal, Haber)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Kaydet
          </button>
        </form>
      )}

      {/* Pending Logo Approval Queue */}
      {suggestions.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-sky-800/60 bg-[#121629]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
            <div>
              <span className="text-xs font-semibold text-white">
                Onay Bekleyen Logo Önerileri ({suggestions.length})
              </span>
              {unmatchedCount > 0 && (
                <span className="ml-2 text-[11px] text-slate-400">
                  · {unmatchedCount} kanal için elle dosya yükleyebilirsiniz
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSuggestions([])}
                className="rounded border border-white/15 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-[#1f2642]"
              >
                Kapat
              </button>
              <button
                onClick={handleApplySuggestions}
                disabled={busy || selectedIds.size === 0}
                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" /> Onaylananları Uygula ({selectedIds.size})
              </button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-white/10">
            {suggestions.map((sug) => {
              const checked = selectedIds.has(sug.id);
              return (
                <label
                  key={sug.id}
                  className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2 text-xs hover:bg-[#1a2038]/45"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(sug.id)) next.delete(sug.id);
                          else next.add(sug.id);
                          return next;
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-600 bg-[#121629]"
                    />
                    <img
                      src={sug.suggestedLogo}
                      alt={sug.title}
                      className="h-7 w-11 rounded border border-white/15 bg-white/95 object-contain p-0.5"
                    />
                    <div>
                      <div className="font-medium text-white">{sug.title}</div>
                      <div className="text-[11px] text-slate-400">{sug.matchReason}</div>
                    </div>
                  </div>
                  <code className="hidden font-mono text-[11px] text-slate-500 sm:block">
                    {sug.suggestedLogo}
                  </code>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Canlı TV kanalı ara…"
            className="w-full rounded-lg border border-white/10 bg-[#121629] py-2 pl-9 pr-3 text-xs text-white outline-none focus:border-[#9565ff]"
          />
        </div>
        <div className="flex overflow-hidden rounded-lg border border-white/10 bg-[#121629] text-xs">
          {[
            { id: "all" as const, label: "Tüm Kanallar" },
            { id: "missing_logo" as const, label: "Logosu Eksik" },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilterMode(f.id)}
              className={`px-3 py-2 font-medium ${
                filterMode === f.id ? "bg-[#171c32] text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* High-density channel table */}
      <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#121629]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 bg-[#171c32] text-[11px] text-slate-400">
            <tr>
              <th className="px-4 py-2.5 font-medium">Logo</th>
              <th className="px-4 py-2.5 font-medium">Kanal Adı</th>
              <th className="px-4 py-2.5 font-medium">Grup</th>
              <th className="px-4 py-2.5 font-medium">Durum</th>
              <th className="px-4 py-2.5 text-right font-medium">İşlemler</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {liveChannels.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  Eşleşen canlı TV kanalı bulunamadı.
                </td>
              </tr>
            ) : (
              liveChannels.slice(0, 120).map((ch) => {
                const hasLogo =
                  Boolean(ch.posterUrl) &&
                  !String(ch.posterUrl).includes("picsum.photos") &&
                  !String(ch.posterUrl).includes("imgur.com");
                return (
                  <tr key={ch.id} className="h-11 hover:bg-[#1a2038]/35">
                    <td className="px-4 py-1.5">
                      {hasLogo ? (
                        <img
                          src={ch.posterUrl}
                          alt={ch.title}
                          loading="lazy"
                          className="h-7 w-11 rounded border border-white/15 bg-[#121629] object-contain p-0.5"
                        />
                      ) : (
                        <div className="flex h-7 w-11 items-center justify-center rounded border border-dashed border-white/15 text-[10px] text-slate-500">
                          Yok
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-1.5 font-medium text-white">{ch.title}</td>
                    <td className="px-4 py-1.5 text-slate-400">{ch.subCategory || "Ulusal"}</td>
                    <td className="px-4 py-1.5">
                      <span
                        className={`font-medium ${
                          ch.isActive === false
                            ? "text-amber-400"
                            : ch.status === "dead"
                              ? "text-red-400"
                              : "text-emerald-400"
                        }`}
                      >
                        {ch.isActive === false ? "Karantina" : ch.status === "dead" ? "Bozuk" : "Aktif"}
                      </span>
                    </td>
                    <td className="px-4 py-1.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => onPick(streamToMedia(ch))}
                          title="Önizle"
                          className="rounded border border-white/15 px-2 py-1 text-[11px] text-slate-200 hover:bg-[#1f2642]"
                        >
                          <Play className="h-3 w-3" />
                        </button>
                        <button
                          onClick={() => triggerLogoFilePicker(ch.id)}
                          className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-1 text-[11px] text-slate-200 hover:bg-[#1f2642]"
                        >
                          <ImagePlus className="h-3 w-3 text-[#b89aff]" /> Logo Yükle
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              await adminJson("/api/admin/streams/soft-delete", {
                                method: "POST",
                                body: JSON.stringify({ id: ch.id }),
                              });
                              await clearBootstrapCache().catch(() => {});
                              window.dispatchEvent(new Event("tg-db-synced"));
                              setToast({ type: "ok", text: `"${ch.title}" geri dönüşüm kutusuna taşındı.` });
                              onChanged();
                            } catch (err: any) {
                              setToast({ type: "err", text: err?.message || "Kanal silinemedi." });
                            }
                          }}
                          title="Sil"
                          className="rounded border border-white/10 px-2 py-1 text-[11px] text-red-400 hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- 4. EPG & TG TV Manager ("EPG Yöneticisi") ----------------
export function EpgManagerPanel() {
  const [subTab, setSubTab] = useState<"tgtv" | "livetv">("tgtv");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [data, setData] = useState<{
    tgTvChannels: Array<{ id: string; number: number; name: string; category: string }>;
    tgTvSchedule: Array<{ id: string; channel_id: string; title: string; description?: string; start_time: string; end_time: string }>;
    liveTvChannels: Array<{ id: string; title: string; subCategory: string; description: string }>;
    syncedAt?: string;
  } | null>(null);

  const [slotForm, setSlotForm] = useState({ channelId: "tgtv-hd", title: "", description: "" });
  const [liveEdits, setLiveEdits] = useState<Record<string, { title: string; description: string }>>({});
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadEpg = useCallback(async () => {
    setLoading(true);
    try {
      const json = await adminJson("/api/admin/epg");
      setData(json);
      if (json.tgTvChannels?.[0]?.id) {
        setSlotForm((f) => ({ ...f, channelId: f.channelId || json.tgTvChannels[0].id }));
      }
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "EPG verileri yüklenemedi." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEpg();
  }, [loadEpg]);

  const handleAddTgSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotForm.title.trim()) return;
    setMsg(null);
    try {
      await adminJson("/api/admin/epg/update", {
        method: "POST",
        body: JSON.stringify({
          kind: "tgtv",
          channelId: slotForm.channelId,
          title: slotForm.title.trim(),
          description: slotForm.description.trim(),
        }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setSlotForm((f) => ({ ...f, title: "", description: "" }));
      setMsg({ type: "ok", text: "TG TV yayın akışı slotu eklendi." });
      loadEpg();
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "Slot eklenemedi." });
    }
  };

  const handleSaveLiveChannel = async (ch: { id: string; title: string; description: string }) => {
    const edited = liveEdits[ch.id] ?? { title: ch.title, description: ch.description };
    setMsg(null);
    try {
      await adminJson("/api/admin/epg/update", {
        method: "POST",
        body: JSON.stringify({
          kind: "livetv",
          id: ch.id,
          title: edited.title,
          description: edited.description,
        }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setMsg({ type: "ok", text: `Güncellendi: ${edited.title}` });
      loadEpg();
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "Kanal EPG notu kaydedilemedi." });
    }
  };

  const handleXmltvSync = async () => {
    setSyncing(true);
    setMsg(null);
    try {
      await adminJson("/api/epg/sync", { method: "POST" });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setMsg({ type: "ok", text: "XMLTV EPG verileri senkronize edildi." });
      await loadEpg();
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "XMLTV senkronizasyonu tamamlanamadı." });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">EPG & TG TV Yayın Akışı</h2>
          <p className="text-xs text-slate-400">
            15 özel TG TV kanalı akışını ve canlı TV XMLTV rehberini yönetin.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-white/10 bg-[#121629] text-xs">
            <button
              onClick={() => setSubTab("tgtv")}
              className={`px-3 py-1.5 font-medium ${subTab === "tgtv" ? "bg-[#171c32] text-white" : "text-slate-400"}`}
            >
              TG TV ({data?.tgTvChannels?.length ?? 15} Kanal)
            </button>
            <button
              onClick={() => setSubTab("livetv")}
              className={`px-3 py-1.5 font-medium ${subTab === "livetv" ? "bg-[#171c32] text-white" : "text-slate-400"}`}
            >
              Canlı TV EPG
            </button>
          </div>
          <button
            onClick={handleXmltvSync}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#121629] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2642] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Senkronize Ediliyor…" : "XMLTV Senkronize Et"}
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`rounded-lg border px-3.5 py-2 text-xs ${
            msg.type === "ok"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-red-800/70 bg-red-950/40 text-red-200"
          }`}
        >
          {msg.text}
        </div>
      )}

      {loading && !data ? (
        <div className="h-48 animate-pulse rounded-xl border border-white/10 bg-[#121629]" />
      ) : subTab === "tgtv" ? (
        <div className="space-y-4">
          <form
            onSubmit={handleAddTgSlot}
            className="grid gap-3 rounded-xl border border-white/10 bg-[#121629] p-4 sm:grid-cols-[200px_1fr_1fr_auto]"
          >
            <select
              value={slotForm.channelId}
              onChange={(e) => setSlotForm((f) => ({ ...f, channelId: e.target.value }))}
              className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none"
            >
              {(data?.tgTvChannels || []).map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.number} {ch.name}
                </option>
              ))}
            </select>
            <input
              value={slotForm.title}
              onChange={(e) => setSlotForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Program / Maraton Başlığı"
              className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
            />
            <input
              value={slotForm.description}
              onChange={(e) => setSlotForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Kısa açıklama (opsiyonel)"
              className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2 text-xs font-semibold text-white hover:brightness-110"
            >
              <Calendar className="h-3.5 w-3.5" /> Slot Ekle
            </button>
          </form>

          <div className="overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 bg-[#171c32] text-[11px] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">No</th>
                  <th className="px-4 py-2.5 font-medium">TG TV Kanalı</th>
                  <th className="px-4 py-2.5 font-medium">Kategori</th>
                  <th className="px-4 py-2.5 font-medium">Aktif Özel Slot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {(data?.tgTvChannels || []).map((ch) => {
                  const slot = data?.tgTvSchedule?.find((s) => s.channel_id === ch.id);
                  return (
                    <tr key={ch.id} className="h-10 hover:bg-[#1a2038]/35">
                      <td className="px-4 py-2 font-mono text-slate-400 tabular-nums">{ch.number}</td>
                      <td className="px-4 py-2 font-medium text-white">{ch.name}</td>
                      <td className="px-4 py-2 text-slate-400">{ch.category}</td>
                      <td className="px-4 py-2 text-slate-300">
                        {slot ? slot.title : <span className="text-slate-500">Otomatik 24/7 Maraton</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 bg-[#171c32] text-[11px] text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Kanal Başlığı</th>
                <th className="px-4 py-2.5 font-medium">Program / Açıklama Notu</th>
                <th className="px-4 py-2.5 text-right font-medium">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {(data?.liveTvChannels || []).slice(0, 60).map((ch) => {
                const edit = liveEdits[ch.id] ?? { title: ch.title, description: ch.description || "" };
                return (
                  <tr key={ch.id} className="hover:bg-[#1a2038]/35">
                    <td className="px-4 py-2">
                      <input
                        value={edit.title}
                        onChange={(e) =>
                          setLiveEdits((prev) => ({
                            ...prev,
                            [ch.id]: { ...edit, title: e.target.value },
                          }))
                        }
                        className="w-full rounded border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-xs text-white"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        value={edit.description}
                        onChange={(e) =>
                          setLiveEdits((prev) => ({
                            ...prev,
                            [ch.id]: { ...edit, description: e.target.value },
                          }))
                        }
                        className="w-full rounded border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-xs text-slate-300"
                      />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        onClick={() => handleSaveLiveChannel(ch)}
                        className="rounded border border-white/15 bg-[#171c32] px-3 py-1 text-[11px] font-medium text-white hover:brightness-110"
                      >
                        Kaydet
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------- 5. Broken Link Inspector ("Bozuk Link Denetçisi") ----------------
type ScanResultRow = {
  id: string;
  title: string;
  category: string;
  sourceUrl: string;
  ok: boolean;
  statusCode: number | null;
  reason: string;
};

export function LinkInspectorPanel({ onChanged }: { onChanged: () => void }) {
  const [category, setCategory] = useState("all");
  const [limit, setLimit] = useState(30);
  const [scanning, setScanning] = useState(false);
  const [onlyBroken, setOnlyBroken] = useState(false);
  const [report, setReport] = useState<{
    scanned: number;
    healthyCount: number;
    brokenCount: number;
    results: ScanResultRow[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [ytScope, setYtScope] = useState<"vod" | "Series" | "Movies" | "all">("vod");
  const [ytScanning, setYtScanning] = useState(false);
  const [ytReport, setYtReport] = useState<{
    totalCandidates: number;
    scanned: number;
    healthy: number;
    quarantined: number;
    restored: number;
    episodesScanned: number;
    episodesQuarantined: number;
    remainingUnchecked: number;
    results: Array<{
      id: string;
      title: string;
      category: string;
      ok: boolean;
      reason: string;
      action: string;
      kind: string;
    }>;
  } | null>(null);

  const runScan = async () => {
    setScanning(true);
    setError(null);
    try {
      const json = await adminJson("/api/admin/link-inspector/scan", {
        method: "POST",
        body: JSON.stringify({ category, limit }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setReport(json);
      onChanged();
    } catch (e: any) {
      setError(e?.message || "Link taraması tamamlanamadı.");
    } finally {
      setScanning(false);
    }
  };

  const runYouTubeVodAudit = async (scanAll: boolean) => {
    setYtScanning(true);
    setError(null);
    try {
      const json = await adminJson("/api/admin/youtube/audit", {
        method: "POST",
        body: JSON.stringify({
          category: ytScope,
          limit: scanAll ? 600 : 80,
          scanAll,
          includeEpisodes: true,
        }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setYtReport(json);
      onChanged();
    } catch (e: any) {
      setError(e?.message || "YouTube Dizi/Film taraması başarısız.");
    } finally {
      setYtScanning(false);
    }
  };

  const handleRowAction = async (id: string, action: "approve" | "delete" | "quarantine") => {
    setError(null);
    try {
      await adminJson("/api/quarantine/action", {
        method: "POST",
        body: JSON.stringify({ id, action }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setReport((prev) =>
        prev ? { ...prev, results: prev.results.filter((r) => r.id !== id) } : null
      );
      onChanged();
    } catch (e: any) {
      setError(e?.message || "İşlem gerçekleştirilemedi.");
    }
  };

  const rows = useMemo(() => {
    if (!report) return [];
    return onlyBroken ? report.results.filter((r) => !r.ok) : report.results;
  }, [report, onlyBroken]);

  return (
    <div className="space-y-6">
      {/* YouTube Series / Movies / Episodes Auto-Quarantine Section */}
      <div className="rounded-xl border border-white/10 bg-[#121629] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">YouTube Dizi, Film & Bölüm Doğrulayıcı</h2>
            <p className="text-xs text-slate-400">
              Açılmayan veya gömme engelli (401/403/404) dizi, film ve bölüm YouTube linklerini otomatik tespit edip Karantina sekmesine taşır. Yabancı kanallara dokunulmaz.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={ytScope}
              onChange={(e) => setYtScope(e.target.value as any)}
              className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs text-white"
            >
              <option value="vod">Diziler + Filmler + TV Prog.</option>
              <option value="Series">Yalnızca Diziler</option>
              <option value="Movies">Yalnızca Filmler</option>
              <option value="all">Tüm Katalog (YouTube)</option>
            </select>
            <button
              onClick={() => runYouTubeVodAudit(false)}
              disabled={ytScanning}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-[#1f2642] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${ytScanning ? "animate-spin" : ""}`} />
              Hızlı 80 Kayıt Tara
            </button>
            <button
              onClick={() => runYouTubeVodAudit(true)}
              disabled={ytScanning}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              {ytScanning ? "Taranıyor…" : "Tüm Dizi/Filmleri Tara & Karantinaya Al"}
            </button>
          </div>
        </div>

        {ytReport && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-5 rounded-lg border border-white/10 bg-[#171c32] px-4 py-2.5 font-mono text-xs tabular-nums">
              <span className="text-slate-300">Taranan: {ytReport.scanned} (+{ytReport.episodesScanned} bölüm)</span>
              <span className="text-emerald-400">Açılan: {ytReport.healthy}</span>
              <span className="text-amber-300">Karantinaya Alınan: {ytReport.quarantined + ytReport.episodesQuarantined}</span>
              <span className="text-[#b89aff]">Geri Açılan: {ytReport.restored}</span>
              {ytReport.remainingUnchecked > 0 && (
                <span className="text-slate-400">Kalan Sıra: {ytReport.remainingUnchecked}</span>
              )}
            </div>

            {ytReport.results.some((r) => !r.ok) && (
              <div className="max-h-56 overflow-y-auto rounded-lg border border-white/10 bg-[#171c32]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 text-[11px] text-slate-400">
                    <tr>
                      <th className="px-3 py-2">İçerik / Bölüm</th>
                      <th className="px-3 py-2">Tür</th>
                      <th className="px-3 py-2">Sebep</th>
                      <th className="px-3 py-2 text-right">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {ytReport.results
                      .filter((r) => !r.ok)
                      .slice(0, 40)
                      .map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-1.5 font-medium text-white">{item.title}</td>
                          <td className="px-3 py-1.5 text-slate-400">{item.category}</td>
                          <td className="px-3 py-1.5 font-mono text-[11px] text-red-300">{item.reason}</td>
                          <td className="px-3 py-1.5 text-right font-mono text-[11px] text-amber-300">
                            {item.action === "quarantined" ? "Karantinaya Alındı" : "İncelendi"}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* General HTTP/Stream Health Inspector */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Genel Akış & Bozuk Link Denetçisi</h2>
            <p className="text-xs text-slate-400">
              Canlı akış başlıklarını ve HLS/MP4 yanıtlarını gerçek zamanlı denetler.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-lg border border-white/15 bg-[#121629] px-3 py-1.5 text-xs text-white"
            >
              <option value="all">Tüm Kategoriler</option>
              <option value="Live TV">Canlı TV</option>
              <option value="Movies">Filmler</option>
              <option value="Series">Diziler</option>
              <option value="TV Programs">TV Programları</option>
              <option value="Radio">Radyo</option>
            </select>

            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="rounded-lg border border-white/15 bg-[#121629] px-3 py-1.5 font-mono text-xs text-white"
            >
              <option value={15}>15 kayıt</option>
              <option value={30}>30 kayıt</option>
              <option value={60}>60 kayıt</option>
            </select>

            <button
              onClick={runScan}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`} />
              {scanning ? "Kontrol Ediliyor…" : "Taramayı Başlat"}
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-800/70 bg-red-950/50 px-3.5 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        {!report ? (
          <div className="rounded-xl border border-white/10 bg-[#121629] px-6 py-10 text-center">
            <ShieldAlert className="mx-auto mb-2.5 h-8 w-8 text-slate-500" />
            <p className="text-sm font-medium text-slate-200">Henüz genel akış denetimi başlatılmadı</p>
            <p className="mt-1 text-xs text-slate-400">
              Kategori seçip Taramayı Başlat butonuna tıklayarak HTTP/YouTube yanıtlarını doğrulayın.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#121629] px-4 py-3 text-xs">
              <div className="flex items-center gap-5 font-mono tabular-nums">
                <span className="text-slate-300">Taranan: {report.scanned}</span>
                <span className="text-emerald-400">Sağlıklı: {report.healthyCount}</span>
                <span className="text-red-400">Bozuk: {report.brokenCount}</span>
              </div>
              <button
                onClick={() => setOnlyBroken((v) => !v)}
                className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                  onlyBroken
                    ? "border-red-700/70 bg-red-950/40 text-red-200"
                    : "border-white/15 text-slate-300"
                }`}
              >
                {onlyBroken ? "Tüm Sonuçları Göster" : "Yalnızca Bozukları Göster"}
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#121629]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 bg-[#171c32] text-[11px] text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Durum</th>
                    <th className="px-4 py-2.5 font-medium">İçerik</th>
                    <th className="px-4 py-2.5 font-medium">Kategori</th>
                    <th className="px-4 py-2.5 font-medium">Yanıt / Sebep</th>
                    <th className="px-4 py-2.5 text-right font-medium">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {rows.map((r) => (
                    <tr key={r.id} className="h-10 hover:bg-[#1a2038]/35">
                      <td className="px-4 py-2">
                        <span className={`font-medium ${r.ok ? "text-emerald-400" : "text-red-400"}`}>
                          {r.ok ? "Sağlıklı" : "Bozuk"}
                        </span>
                      </td>
                      <td className="px-4 py-2 font-medium text-white">{r.title}</td>
                      <td className="px-4 py-2 text-slate-400">{r.category}</td>
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-300 tabular-nums">
                        {r.reason}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {!r.ok && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => handleRowAction(r.id, "approve")}
                              className="rounded border border-white/15 px-2 py-1 text-[11px] text-emerald-300 hover:bg-[#1f2642]"
                            >
                              Aktif Tut
                            </button>
                            <button
                              onClick={() => handleRowAction(r.id, "quarantine")}
                              className="rounded border border-amber-700/60 px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-950/40"
                            >
                              Karantina
                            </button>
                            <button
                              onClick={() => handleRowAction(r.id, "delete")}
                              className="rounded border border-red-800/60 px-2 py-1 text-[11px] text-red-300 hover:bg-red-950/40"
                            >
                              Sil
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- 6. NVIDIA NIM Multi-Model Control Center ("NVIDIA NIM Ajanlar") ----------------
type AgentId = "kanal-ajani" | "icerik-ajani" | "epg-ajani" | "denetci-ajani" | "gunluk-ozet";

type NvidiaTaskRoute = {
  task: string;
  label: string;
  description: string;
  primaryModel: string;
  fallbackModels: string[];
};

type NvidiaCatalogEntry = {
  id: string;
  group: string;
  assignedTask?: string;
};

type NvidiaRoutingStatus = {
  ok: boolean;
  provider: string;
  nvidiaConfigured: boolean;
  keyCooldownActive: boolean;
  keyCooldownReason: string | null;
  cooldownModels: string[];
  activeGateway: string;
  catalogCount: number;
  liveCatalogSynced?: boolean;
  liveCatalogCount?: number;
  catalog: NvidiaCatalogEntry[];
  taskDistribution: NvidiaTaskRoute[];
};

const AGENTS_LIST: Array<{
  id: Exclude<AgentId, "gunluk-ozet">;
  name: string;
  role: string;
  desc: string;
  taskKey: string;
}> = [
  {
    id: "kanal-ajani",
    name: "Kanal Ajanı",
    role: "Canlı TV & Logo Analizi",
    desc: "Eksik kanal logolarını, isim tutarsızlıklarını ve yanıt vermeyen canlı TV akışlarını analiz eder.",
    taskKey: "stream_health",
  },
  {
    id: "icerik-ajani",
    name: "İçerik Ajanı",
    role: "Katalog & Platform Dengesi",
    desc: "Netflix, HBO, Tabii TV, BluTV, Disney+, Gain ve TOD dağılımı ile eksik film/dizi türlerini raporlar.",
    taskKey: "categorize",
  },
  {
    id: "epg-ajani",
    name: "EPG Ajanı",
    role: "XMLTV & 16 TG TV Slotları",
    desc: "XMLTV yayın akışı kaynaklarını ve TG TV kanallarının slot doluluğunu denetler.",
    taskKey: "epg",
  },
  {
    id: "denetci-ajani",
    name: "Denetçi Ajan",
    role: "Karantina & Güvenlik Denetimi",
    desc: "Karantina kuyruğunu, bozuk linkleri ve yönetici güvenlik loglarındaki anormallikleri özetler.",
    taskKey: "security_audit",
  },
];

export function GeminiAgentsPanel() {
  const [runningId, setRunningId] = useState<AgentId | null>(null);
  const [result, setResult] = useState<{
    agentName: string;
    model: string;
    report: string;
    generatedAt: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [routing, setRouting] = useState<NvidiaRoutingStatus | null>(null);
  const [showAllModels, setShowAllModels] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [testSummary, setTestSummary] = useState<{
    testedCount: number;
    workingCount: number;
    testedAt: string;
    error?: string;
  } | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; usedModel: string; latencyMs: number; sample: string; error: string | null }>
  >({});

  const runLiveTests = async () => {
    setTestingAll(true);
    setError(null);
    try {
      const json = await adminJson("/api/admin/ai/test", {
        method: "POST",
        body: JSON.stringify({}),
      });
      const map: Record<string, { ok: boolean; usedModel: string; latencyMs: number; sample: string; error: string | null }> = {};
      for (const r of json?.results || []) {
        map[r.task] = {
          ok: Boolean(r.ok),
          usedModel: String(r.usedModel || "none"),
          latencyMs: Number(r.latencyMs) || 0,
          sample: String(r.sample || ""),
          error: r.error ? String(r.error) : null,
        };
      }
      setTestResults(map);
      setTestSummary({
        testedCount: Number(json?.testedCount) || 0,
        workingCount: Number(json?.workingCount) || 0,
        testedAt: String(json?.testedAt || new Date().toISOString()),
        error: json?.error ? String(json.error) : undefined,
      });
      loadRouting();
    } catch (e: any) {
      setError(e?.message || "Canlı NVIDIA NIM testi çalıştırılamadı.");
    } finally {
      setTestingAll(false);
    }
  };

  const [auditReport, setAuditReport] = useState<{
    score: number;
    grade: string;
    verdict: string;
    aiPowered: boolean;
    supervisorModel: string;
    fixesApplied: string[];
    checks: Array<{ id: string; area: string; title: string; status: "pass" | "warn" | "fail"; detail: string }>;
    auditedAt: string;
  } | null>(null);
  const [auditing, setAuditing] = useState(false);

  const loadRouting = useCallback(async () => {
    try {
      const json = await adminJson("/api/admin/ai/routing");
      setRouting(json);
    } catch {
      // Routing endpoint may fail when offline
    }
  }, []);

  const loadAudit = useCallback(async () => {
    try {
      const json = await adminJson("/api/admin/ai/perfection-audit");
      if (json?.ok) setAuditReport(json);
    } catch {
      // Audit endpoint may fail when offline
    }
  }, []);

  const runSupervisorAudit = async (autoFix: boolean) => {
    setAuditing(true);
    setError(null);
    try {
      const json = await adminJson("/api/admin/ai/perfection-audit", {
        method: "POST",
        body: JSON.stringify({ autoFix, withAi: true }),
      });
      if (json?.ok) setAuditReport(json);
    } catch (e: any) {
      setError(e?.message || "Baş Müfettiş denetimi çalıştırılamadı.");
    } finally {
      setAuditing(false);
    }
  };

  useEffect(() => {
    loadRouting();
    loadAudit();
  }, [loadRouting, loadAudit]);

  const runAgent = async (agentId: AgentId) => {
    setRunningId(agentId);
    setError(null);
    try {
      const json = await adminJson("/api/admin/agents/run", {
        method: "POST",
        body: JSON.stringify({ agentId }),
      });
      setResult(json);
      loadRouting();
    } catch (e: any) {
      setError(e?.message || "Ajan isteği sırasında hata oluştu.");
    } finally {
      setRunningId(null);
    }
  };

  const taskMap = useMemo(() => {
    const map = new Map<string, NvidiaTaskRoute>();
    for (const item of routing?.taskDistribution || []) {
      map.set(item.task, item);
    }
    return map;
  }, [routing]);

  const groupedCatalog = useMemo(() => {
    const groups = new Map<string, NvidiaCatalogEntry[]>();
    for (const entry of routing?.catalog || []) {
      const list = groups.get(entry.group) || [];
      list.push(entry);
      groups.set(entry.group, list);
    }
    return Array.from(groups.entries());
  }, [routing]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">NVIDIA NIM Çoklu Model Kontrol Merkezi</h2>
          <p className="text-xs text-slate-400">
            OpenRouter ve Gemini kaldırıldı. Tüm görevler birbirinden farklı uzman NVIDIA NIM modellerine atanmıştır.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {routing && (
            <span
              className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-medium ${
                routing.nvidiaConfigured && !routing.keyCooldownActive
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-200"
              }`}
            >
              {routing.nvidiaConfigured
                ? routing.keyCooldownActive
                  ? `NVIDIA NIM Beklemede (${routing.keyCooldownReason || "cooldown"})`
                  : `NVIDIA NIM Aktif · ${routing.liveCatalogCount || routing.catalogCount} Model`
                : "NVIDIA_API_KEY Bekleniyor"}
            </span>
          )}
          <button
            onClick={runLiveTests}
            disabled={testingAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <Activity className="h-3.5 w-3.5" />
            {testingAll ? "Test Ediliyor…" : "11 Modeli Canlı Test Et"}
          </button>
          <button
            onClick={() => runAgent("gunluk-ozet")}
            disabled={runningId !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {runningId === "gunluk-ozet" ? "Üretiliyor…" : "Günlük Özet Raporu Al"}
          </button>
        </div>
      </div>

      {testSummary && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            testSummary.workingCount > 0
              ? "border-emerald-600/40 bg-emerald-950/35 text-emerald-200"
              : "border-red-700/50 bg-red-950/40 text-red-200"
          }`}
        >
          <span>
            {testSummary.error
              ? testSummary.error
              : `Canlı Test Tamamlandı: ${testSummary.workingCount}/${testSummary.testedCount} uzman model yanıt verdi.`}
          </span>
          <span className="font-mono text-[10px] opacity-80">
            {new Date(testSummary.testedAt).toLocaleTimeString("tr-TR")}
          </span>
        </div>
      )}

      {routing && !routing.nvidiaConfigured && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-600/50 bg-amber-950/40 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Çalışma ortamında <span className="font-mono font-semibold">NVIDIA_API_KEY</span> henüz görünmüyor. Sırlar bölümünde anahtar adının{" "}
            <span className="font-mono font-semibold">NVIDIA_API_KEY</span> olduğundan emin olup sunucuyu yeniden başlatın.
          </span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-800/70 bg-red-950/50 px-4 py-3 text-xs text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {auditReport && (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#171c32] px-4 py-3">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-11 w-11 items-center justify-center rounded-xl border font-mono text-sm font-bold tabular-nums ${
                  auditReport.score >= 85
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : auditReport.score >= 70
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                      : "border-red-500/40 bg-red-500/15 text-red-300"
                }`}
              >
                {auditReport.score}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-white">AI Kusursuzluk Denetçisi (Baş Müfettiş)</h3>
                  <span className="rounded bg-[#7049d7]/25 px-2 py-0.5 text-[10px] font-semibold text-[#c8b2ff]">
                    {auditReport.grade}
                  </span>
                </div>
                <p className="font-mono text-[10px] text-slate-400">
                  Model: {auditReport.supervisorModel} ·{" "}
                  {auditReport.aiPowered ? "Canlı AI Analizi" : "Deterministik Denetim"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => runSupervisorAudit(false)}
                disabled={auditing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#121629] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#9565ff]/60 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${auditing ? "animate-spin" : ""}`} />
                {auditing ? "Denetleniyor…" : "Şimdi Denetle"}
              </button>
              <button
                onClick={() => runSupervisorAudit(true)}
                disabled={auditing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Denetle + Güvenli Onar
              </button>
            </div>
          </div>
          <div className="space-y-3 p-4">
            <p className="text-xs leading-relaxed text-slate-200">{auditReport.verdict}</p>
            {auditReport.fixesApplied?.length > 0 && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-3 py-2 text-[11px] text-emerald-200">
                Uygulanan Onarımlar: {auditReport.fixesApplied.join(" · ")}
              </div>
            )}
            <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
              {auditReport.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="flex items-start gap-2 rounded-lg border border-white/5 bg-[#0f1324] px-3 py-2 text-[11px]"
                >
                  {chk.status === "pass" ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : chk.status === "warn" ? (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  ) : (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-white">
                      {chk.title} <span className="font-normal text-slate-500">({chk.area})</span>
                    </div>
                    <div className="text-slate-400">{chk.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {AGENTS_LIST.map((agent) => {
          const busy = runningId === agent.id;
          const assignedModel = taskMap.get(agent.taskKey)?.primaryModel;
          return (
            <div
              key={agent.id}
              className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#121629] p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bot className="h-4 w-4 text-[#b89aff]" />
                    <h3 className="text-sm font-semibold text-white">{agent.name}</h3>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">{agent.role}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{agent.desc}</p>
                {assignedModel && (
                  <p className="mt-2 truncate font-mono text-[10px] text-[#b89aff]">
                    Model: {assignedModel}
                  </p>
                )}
              </div>
              <div className="mt-4 flex justify-end">
                <button
                  onClick={() => runAgent(agent.id)}
                  disabled={runningId !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#9565ff]/60 hover:text-white disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#b89aff]" />
                  {busy ? "Analiz Ediliyor…" : "Çalıştır"}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {result && (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#171c32] px-4 py-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Bot className="h-4 w-4 text-emerald-400" />
              <span>{result.agentName} Raporu</span>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400 tabular-nums">
              <span>{result.model}</span>
              <span>
                {new Date(result.generatedAt).toLocaleTimeString("tr-TR", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
            </div>
          </div>
          <div className="whitespace-pre-wrap px-4 py-4 text-xs leading-relaxed text-slate-200">
            {result.report}
          </div>
        </div>
      )}

      {routing && (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#171c32] px-4 py-3">
            <div>
              <h3 className="text-xs font-semibold text-white">
                Görev Bazlı NVIDIA NIM Atamaları ({routing.taskDistribution.length} Uzman Görev)
              </h3>
              <p className="text-[11px] text-slate-400">
                Her görev kendine özel bir birincil NVIDIA NIM modeline ve yedek zincire bağlandı.
              </p>
            </div>
            <button
              onClick={() => setShowAllModels((v) => !v)}
              className="rounded-lg border border-white/15 bg-[#121629] px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#9565ff]/60"
            >
              {showAllModels ? "Model Kataloğunu Gizle" : `Tüm Kataloğu Göster (${routing.catalogCount})`}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 bg-[#0f1324] text-[11px] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Görev Alanı</th>
                  <th className="px-4 py-2.5 font-medium">Birincil Model</th>
                  <th className="px-4 py-2.5 font-medium">Yedek Modeller</th>
                  <th className="px-4 py-2.5 font-medium">Canlı Durum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {routing.taskDistribution.map((route) => {
                  const cooled = routing.cooldownModels?.includes(route.primaryModel);
                  const liveRes = testResults[route.task];
                  return (
                    <tr key={route.task} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-white">{route.label}</div>
                        <div className="text-[11px] text-slate-500">{route.task}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#c8b2ff]">
                        <span>{route.primaryModel}</span>
                        {cooled && (
                          <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                            beklemede
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[10px] text-slate-400">
                        {route.fallbackModels.join(" → ")}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[10px]">
                        {!liveRes ? (
                          <span className="text-slate-500">—</span>
                        ) : liveRes.ok ? (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300" title={liveRes.usedModel}>
                            OK · {liveRes.latencyMs}ms
                          </span>
                        ) : (
                          <span className="rounded bg-red-500/15 px-2 py-0.5 text-red-300" title={liveRes.error || ""}>
                            Hata
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {showAllModels && (
            <div className="border-t border-white/10 bg-[#0f1324] p-4">
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {groupedCatalog.map(([group, entries]) => (
                  <div key={group} className="rounded-lg border border-white/10 bg-[#121629] p-3">
                    <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-white">
                      <span>{group}</span>
                      <span className="font-mono text-slate-400">{entries.length}</span>
                    </div>
                    <ul className="space-y-1">
                      {entries.map((m) => (
                        <li key={m.id} className="flex items-center justify-between gap-2 font-mono text-[10px]">
                          <span className="truncate text-slate-300">{m.id}</span>
                          {m.assignedTask && (
                            <span className="shrink-0 rounded bg-[#7049d7]/25 px-1.5 py-0.5 text-[9px] text-[#c8b2ff]">
                              {m.assignedTask}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- 7. Password & 2FA Security Settings ("Şifre & 2FA Ayarları") ----------------
export function SecuritySettingsPanel({ currentUsername }: { currentUsername: string | null }) {
  const [curPassword, setCurPassword] = useState("");
  const [newUsername, setNewUsername] = useState(currentUsername || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [qrPreview, setQrPreview] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [tfaBusy, setTfaBusy] = useState(false);
  const [tfaMsg, setTfaMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: "err", text: "Yeni şifre en az 8 karakter olmalıdır." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: "err", text: "Yeni şifreler eşleşmiyor." });
      return;
    }
    setPwBusy(true);
    try {
      const json = await adminJson("/api/admin/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: curPassword,
          newUsername: newUsername.trim() || undefined,
          newPassword,
        }),
      });
      setCurPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg({
        type: "ok",
        text: `Kullanıcı adı (${json.username}) ve yeni şifre kaydedildi. Bir sonraki girişte yeni şifreniz geçerlidir.`,
      });
    } catch (err: any) {
      setPwMsg({ type: "err", text: err?.message || "Şifre güncellenemedi." });
    } finally {
      setPwBusy(false);
    }
  };

  const handleGenerate2FA = async () => {
    setTfaBusy(true);
    setTfaMsg(null);
    try {
      const json = await adminJson("/api/admin/auth/2fa/preview", { method: "POST" });
      setQrPreview({ secret: json.secret, qrDataUrl: json.qrDataUrl });
      setRecoveryCodes([]);
    } catch (err: any) {
      setTfaMsg({ type: "err", text: err?.message || "QR oluşturulamadı." });
    } finally {
      setTfaBusy(false);
    }
  };

  const handleEnable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrPreview) return;
    setTfaBusy(true);
    setTfaMsg(null);
    try {
      const json = await adminJson("/api/admin/auth/2fa/enable", {
        method: "POST",
        body: JSON.stringify({ totpSecret: qrPreview.secret, totpCode }),
      });
      setRecoveryCodes(Array.isArray(json.recoveryCodes) ? json.recoveryCodes : []);
      setQrPreview(null);
      setTotpCode("");
      setTfaMsg({ type: "ok", text: "2FA Authenticator doğrulaması etkinleştirildi." });
    } catch (err: any) {
      setTfaMsg({ type: "err", text: err?.message || "2FA etkinleştirilemedi." });
    } finally {
      setTfaBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-white">Şifre & 2FA Güvenlik Ayarları</h2>
        <p className="text-xs text-slate-400">
          Yönetici şifrenizi değiştirin ve Google Authenticator (TOTP) iki adımlı doğrulamasını etkinleştirin.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <form
          onSubmit={handlePasswordChange}
          className="space-y-3 rounded-xl border border-white/10 bg-[#121629] p-5"
        >
          <div className="flex items-center gap-2 border-b border-white/10 pb-3 text-sm font-semibold text-white">
            <Lock className="h-4 w-4 text-[#b89aff]" />
            <span>Kullanıcı Adı & Şifre Güncelle</span>
          </div>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-400">Mevcut Şifre</span>
            <input
              type="password"
              value={curPassword}
              onChange={(e) => setCurPassword(e.target.value)}
              autoComplete="current-password"
              className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-400">Kullanıcı Adı</span>
            <input
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              autoComplete="username"
              className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-400">Yeni Şifre (en az 8 karakter)</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-400">Yeni Şifre Tekrar</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>

          {pwMsg && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                pwMsg.type === "ok"
                  ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
                  : "border-red-800/70 bg-red-950/40 text-red-200"
              }`}
            >
              {pwMsg.text}
            </div>
          )}

          <button
            type="submit"
            disabled={pwBusy}
            className="w-full rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {pwBusy ? "Güncelleniyor…" : "Şifreyi Güncelle"}
          </button>
        </form>

        <div className="space-y-4 rounded-xl border border-white/10 bg-[#121629] p-5">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <KeyRound className="h-4 w-4 text-emerald-400" />
              <span>2FA Authenticator (TOTP)</span>
            </div>
            <button
              type="button"
              onClick={handleGenerate2FA}
              disabled={tfaBusy}
              className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2642] disabled:opacity-50"
            >
              {qrPreview ? "Yeni QR Oluştur" : "2FA QR Kur / Yenile"}
            </button>
          </div>

          <p className="text-xs leading-relaxed text-slate-400">
            İki adımlı doğrulama açıkken girişte şifreye ek olarak Google Authenticator uygulamasındaki 6 haneli tek kullanımlık kod istenir.
          </p>

          {qrPreview && (
            <form onSubmit={handleEnable2FA} className="space-y-3 rounded-lg border border-white/10 bg-[#171c32] p-4">
              <div className="flex flex-col items-center">
                <img src={qrPreview.qrDataUrl} alt="2FA QR" className="h-40 w-40 rounded bg-white p-1" />
                <div className="mt-2 flex w-full items-center justify-between gap-2 rounded border border-white/10 bg-[#121629] px-2.5 py-1.5">
                  <code className="truncate font-mono text-[11px] text-slate-300">{qrPreview.secret}</code>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(qrPreview.secret).catch(() => {});
                      setCopiedSecret(true);
                      setTimeout(() => setCopiedSecret(false), 1500);
                    }}
                    className="shrink-0 text-[11px] text-[#b89aff]"
                  >
                    {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
              <input
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                maxLength={6}
                placeholder="6 haneli Authenticator kodu"
                className="w-full rounded-lg border border-white/15 bg-[#121629] px-3 py-2 text-center font-mono text-sm tracking-widest text-white"
              />
              <button
                type="submit"
                disabled={tfaBusy || totpCode.length !== 6}
                className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Doğrula ve 2FA Etkinleştir
              </button>
            </form>
          )}

          {recoveryCodes.length > 0 && (
            <div className="space-y-2 rounded-lg border border-amber-800/60 bg-amber-950/30 p-3">
              <div className="text-xs font-medium text-amber-200">Tek Seferlik Kurtarma Kodları (Kaydedin):</div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-slate-200 tabular-nums">
                {recoveryCodes.map((c) => (
                  <div key={c} className="rounded border border-white/10 bg-[#171c32] px-2 py-1 text-center">
                    {c}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tfaMsg && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                tfaMsg.type === "ok"
                  ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
                  : "border-red-800/70 bg-red-950/40 text-red-200"
              }`}
            >
              {tfaMsg.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
