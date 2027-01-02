import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bot,
  Calendar,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Wrench,
} from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import type { Media } from "../data";
import {
  AiProcessesTab,
  AutonomousVodCard,
  ConsortiumReportDrawer,
  CoreEngineModal,
  CrawlJobsModal,
  ForeignSeriesTab,
  M3uExportModal,
  NewsTab,
  OverviewCharts,
  PassiveStreamsModal,
  QuarantineTab,
  TriAgentModal,
  TurkishCinemaTab,
  TvBroEnginePanel,
  TvProgramsTab,
  VodTab,
} from "./core-engine";
import { formatShortDate, type CoreEngineStreamRow, type DualStatusResponse } from "./core-engine/types";

type HubSubTab =
  | "overview"
  | "turkish_cinema"
  | "foreign_series"
  | "news"
  | "tv_programs"
  | "vod"
  | "ai_processes"
  | "quarantine"
  | "tvbro";

const SUB_TABS: Array<{ id: HubSubTab; label: string }> = [
  { id: "overview", label: "Genel & Grafikler" },
  { id: "turkish_cinema", label: "Türk Sineması & Yeşilçam" },
  { id: "foreign_series", label: "Yabancı Diziler" },
  { id: "news", label: "Haberler" },
  { id: "tv_programs", label: "TV Programları" },
  { id: "vod", label: "VOD" },
  { id: "ai_processes", label: "AI İşlemleri" },
  { id: "quarantine", label: "Karantina" },
  { id: "tvbro", label: "TV-Bro Motoru" },
];

export function CoreEngineHubPanel({
  onPick,
  onChanged,
}: {
  onPick: (m: Media) => void;
  onChanged: () => void;
}) {
  const [status, setStatus] = useState<DualStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<HubSubTab>("overview");

  const [modulesOpen, setModulesOpen] = useState(false);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [passiveOpen, setPassiveOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [triModalOpen, setTriModalOpen] = useState(false);
  const [consortiumReport, setConsortiumReport] = useState<any>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminJson<DualStatusResponse>("/api/core-engine/dual-status");
      if (res?.ok) setStatus(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const runAction = async (
    key: string,
    endpoint: string,
    body?: Record<string, unknown>,
    successLabel?: string
  ) => {
    setBusyAction(key);
    setNotice(null);
    try {
      const res = await adminJson<any>(endpoint, {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res?.ok === false) {
        setNotice(`Hata: ${res.error || "İşlem tamamlanamadı."}`);
      } else {
        setNotice(successLabel || "İşlem başarıyla tamamlandı.");
        onChanged();
        await loadStatus();
      }
    } catch (e: any) {
      setNotice(`Hata: ${e?.message || "Bağlantı hatası"}`);
    } finally {
      setBusyAction(null);
    }
  };

  const toggleSetting = async (patch: { hideUnknown?: boolean; proxyDirectFallback?: boolean }) => {
    setBusyAction("settings");
    try {
      const res = await adminJson<{ ok: boolean; settings: { hideUnknown: boolean; proxyDirectFallback: boolean } }>(
        "/api/core-engine/settings",
        {
          method: "POST",
          body: JSON.stringify(patch),
        }
      );
      if (res?.ok) {
        setStatus((prev) => (prev ? { ...prev, settings: res.settings } : prev));
        setNotice("Core Engine görünüm / oynatma ayarı güncellendi.");
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickTest = (row: CoreEngineStreamRow) => {
    if (!row.stream_url) return;
    const isRadio = row.type === "radio";
    const isLive = row.type === "live_tv" || row.type === "news" || isRadio;
    const genreLabel =
      row.type === "movie"
        ? "Film"
        : row.type === "series"
          ? "Dizi"
          : row.type === "program"
            ? "TV Programı"
            : isRadio
              ? "Radyo"
              : "Canlı TV";
    onPick({
      id: `core-test-${row.id}`,
      streamId: row.id,
      title: row.title || "Test Yayını",
      video: row.stream_url,
      poster: row.poster_image_url || "",
      backdrop: row.poster_image_url || "",
      genre: row.category || genreLabel,
      genres: [row.category || genreLabel],
      duration: isLive ? "CANLI" : "VOD",
      rating: row.quality_tier || row.resolution || "HD",
      year: row.release_year || new Date().getFullYear(),
      description: row.source || "Core Engine Test Yayını",
      isLive,
    });
  };

  const hideUnknown = Boolean(status?.settings?.hideUnknown);
  const proxyFallback = status?.settings?.proxyDirectFallback ?? true;
  const embeddedActive = Number(status?.embedded?.counts?.active ?? 0);
  const embeddedQuarantined = Number(status?.embedded?.counts?.quarantined ?? 0);
  const remoteConnected = Boolean(status?.remote?.connected);

  return (
    <div className="space-y-4">
      {/* Header & Global Actions */}
      <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-purple-400" />
              <h2 className="text-base font-bold text-white">Core Engine (Gömülü Motor + Uzak Core)</h2>
              <span
                className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                  status?.embedded?.schedulerRunning
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-slate-600/30 text-slate-300"
                }`}
              >
                {status?.embedded?.schedulerRunning ? "Otonom Çalışıyor" : "Durduruldu"}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#8c94b1]">
              {status?.embedded?.modulesCount ?? 0} scraper modülü · {status?.embedded?.aiSkillsCount ?? 0} AI skill ·
              Çift kaynak aktif (anahtarlar yalnızca sunucuda saklanır)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Yenile
            </button>
            <button
              type="button"
              onClick={() => setModulesOpen(true)}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-[#d0d5e6] hover:bg-white/10"
            >
              Modüller
            </button>
            <button
              type="button"
              onClick={() => setJobsOpen(true)}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-[#d0d5e6] hover:bg-white/10"
            >
              Kuyruk İşleri
            </button>
            <button
              type="button"
              onClick={() => setPassiveOpen(true)}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-[#d0d5e6] hover:bg-white/10"
            >
              Pasif Yayınlar
            </button>
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-purple-500/30 bg-purple-500/15 px-3 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              M3U Dışa Aktar
            </button>
          </div>
        </div>

        {/* Control Bar */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
          {status?.embedded?.schedulerRunning ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction("stop", "/api/core-engine/scheduler", { action: "stop" }, "Gömülü zamanlayıcı durduruldu.")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/25 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" />
              Motoru Durdur
            </button>
          ) : (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction("start", "/api/core-engine/scheduler", { action: "start" }, "Gömülü zamanlayıcı başlatıldı.")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              Motoru Başlat
            </button>
          )}

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAction("discover", "/api/core-engine/discover", undefined, "Keşif döngüsü çalıştırıldı.")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {busyAction === "discover" ? "Keşfediliyor..." : "Keşif Başlat"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAction("health", "/api/core-engine/health-run", { limit: 40 }, "Ölü yayın onarım/kontrol turu tamamlandı.")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-50"
          >
            <Wrench className="h-3.5 w-3.5" />
            {busyAction === "health" ? "Onarılıyor..." : "Ölü Yayın Onar"}
          </button>

          <button
            type="button"
            onClick={() => setTriModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-500/20"
          >
            <Bot className="h-3.5 w-3.5" />
            Tri-AI Raporu
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={async () => {
              setBusyAction("nvidia-test");
              setNotice(null);
              try {
                const res = await adminJson<{ ok: boolean; report?: { summary?: string; overallStatus?: string } }>(
                  "/api/core-engine/nvidia/smoke-check",
                  { method: "POST", body: JSON.stringify({ runChatProbe: true }) }
                );
                setNotice(res?.report?.summary || (res?.ok ? "NVIDIA NIM bağlantısı doğrulandı." : "NVIDIA NIM testi başarısız."));
                await loadStatus();
              } catch (e: any) {
                setNotice(`Hata: ${e?.message || "NVIDIA NIM testi çalıştırılamadı."}`);
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <Activity className="h-3.5 w-3.5" />
            {busyAction === "nvidia-test" ? "Test..." : "NVIDIA NIM Test"}
          </button>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void toggleSetting({ hideUnknown: !hideUnknown })}
              disabled={busyAction === "settings"}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                hideUnknown
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                  : "border-white/10 bg-white/5 text-[#c8cde0]"
              }`}
            >
              {hideUnknown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              Bilinmeyen: {hideUnknown ? "Gizli" : "Göster"} ({status?.sources?.unknownCount ?? 0})
            </button>

            <button
              type="button"
              onClick={() => void toggleSetting({ proxyDirectFallback: !proxyFallback })}
              disabled={busyAction === "settings"}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                proxyFallback
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                  : "border-white/10 bg-white/5 text-[#c8cde0]"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Proxy → Direct: {proxyFallback ? "Açık" : "Kapalı"}
            </button>
          </div>
        </div>

        {notice ? (
          <div className="mt-3 rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs text-purple-100">
            {notice}
          </div>
        ) : null}
      </div>

      {/* Dual-Source Summary Cards */}
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#8c94b1]">Gömülü Motor (Yerel)</span>
            <Activity className="h-4 w-4 text-purple-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {embeddedActive.toLocaleString("tr-TR")}
            <span className="ml-1.5 text-xs font-normal text-[#8c94b1]">aktif</span>
          </div>
          <div className="mt-1 text-[11px] text-[#8c94b1]">
            Karantina: {embeddedQuarantined.toLocaleString("tr-TR")} · Katalog Payı:{" "}
            {Number(status?.sources?.embedded_engine || 0).toLocaleString("tr-TR")}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#8c94b1]">Uzak Core Stream Engine</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                remoteConnected
                  ? "bg-emerald-500/20 text-emerald-300"
                  : status?.remote?.configured
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-slate-600/30 text-slate-300"
              }`}
            >
              {remoteConnected
                ? `Bağlı · ${status?.remote?.latencyMs ?? "?"} ms`
                : status?.remote?.configured
                  ? status?.remote?.error || "Ulaşılamıyor"
                  : "Tanımsız"}
            </span>
          </div>
          <div className="mt-2 text-sm font-semibold text-white">
            Son Sync: {formatShortDate(status?.remote?.lastSync)}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyAction !== null || !status?.remote?.configured}
              onClick={() =>
                void runAction(
                  "remote-sync",
                  "/api/core-engine/remote-sync",
                  { mode: "delta" },
                  "Uzak Core Engine delta senkronizasyonu tamamlandı."
                )
              }
              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {busyAction === "remote-sync" ? "Sync..." : "Şimdi Sync Et"}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction("epg-sync", "/api/core-engine/epg-sync", undefined, "EPG rehberi yenilendi.")}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white hover:bg-white/10 disabled:opacity-50"
            >
              <Calendar className="h-3 w-3" />
              EPG Yenile
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
          <div className="text-xs font-medium text-[#8c94b1]">Kaynak Dağılımı & AI</div>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <span className="text-[#8c94b1]">Gömülü Motor:</span>
            <span className="text-right font-semibold text-purple-300">
              {Number(status?.sources?.embedded_engine || 0).toLocaleString("tr-TR")}
            </span>
            <span className="text-[#8c94b1]">Uzak Core:</span>
            <span className="text-right font-semibold text-emerald-300">
              {Number(status?.sources?.remote_core || 0).toLocaleString("tr-TR")}
            </span>
            <span className="text-[#8c94b1]">Özel / Küratör:</span>
            <span className="text-right font-semibold text-white">
              {Number(status?.sources?.curated || 0).toLocaleString("tr-TR")}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {(status?.aiProviders || []).map((p) => (
              <span
                key={p.provider}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  p.configured ? "bg-emerald-500/15 text-emerald-300" : "bg-white/5 text-[#8c94b1]"
                }`}
              >
                {p.provider === "nvidia" ? "NVIDIA" : p.provider === "gemini" ? "Gemini" : "Yerel"}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-2">
        {SUB_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === t.id
                ? "bg-purple-600 text-white"
                : "border border-white/10 bg-[#121629] text-[#c8cde0] hover:bg-white/5"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Active Sub-tab Content */}
      {subTab === "overview" && (
        <div className="space-y-4">
          <AutonomousVodCard vodOverview={status?.embedded?.vodOverview} onDone={() => void loadStatus()} />
          <OverviewCharts />
        </div>
      )}
      {subTab === "turkish_cinema" && <TurkishCinemaTab hideUnknown={hideUnknown} onPlay={handleQuickTest} />}
      {subTab === "foreign_series" && <ForeignSeriesTab hideUnknown={hideUnknown} onPlay={handleQuickTest} />}
      {subTab === "news" && <NewsTab hideUnknown={hideUnknown} onPlay={handleQuickTest} />}
      {subTab === "tv_programs" && <TvProgramsTab hideUnknown={hideUnknown} onPlay={handleQuickTest} />}
      {subTab === "vod" && <VodTab hideUnknown={hideUnknown} onPlay={handleQuickTest} />}
      {subTab === "ai_processes" && <AiProcessesTab />}
      {subTab === "quarantine" && <QuarantineTab hideUnknown={hideUnknown} onChanged={() => void loadStatus()} />}
      {subTab === "tvbro" && <TvBroEnginePanel onChanged={() => void loadStatus()} />}

      {/* Modals & Drawers */}
      <CoreEngineModal open={modulesOpen} onClose={() => setModulesOpen(false)} />
      <CrawlJobsModal open={jobsOpen} onClose={() => setJobsOpen(false)} />
      <PassiveStreamsModal open={passiveOpen} onClose={() => setPassiveOpen(false)} hideUnknown={hideUnknown} />
      <M3uExportModal open={exportOpen} onClose={() => setExportOpen(false)} hideUnknownDefault={hideUnknown} />
      <TriAgentModal
        open={triModalOpen}
        onClose={() => setTriModalOpen(false)}
        onReport={(report) => {
          setConsortiumReport(report);
          setDrawerOpen(true);
        }}
      />
      <ConsortiumReportDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} report={consortiumReport} />
    </div>
  );
}
