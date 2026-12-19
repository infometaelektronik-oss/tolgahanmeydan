import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  KeyRound,
  Play,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  Zap,
} from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

type ColabGpuConfig = {
  enabled: boolean;
  workerUrl: string;
  timeoutSec: number;
  defaultCodec: "h264_nvenc" | "hevc_nvenc";
  preferNvdec: boolean;
  preserveSourceResolution: boolean;
  allowSoftwareFallback: boolean;
  updatedAt: string;
};

type ColabGpuCapabilityReport = {
  reachable: boolean;
  gpuDetected: boolean;
  gpuName: string | null;
  vramTotalMb: number | null;
  driverVersion: string | null;
  cudaVersion: string | null;
  nvencH264: boolean;
  nvencHevc: boolean;
  nvdecH264: boolean;
  nvdecHevc: boolean;
  ffmpegVersion: string | null;
  smokeTestPassed: boolean;
  errorCode: string | null;
  errorDetail: string | null;
  checkedAt: string;
};

type GpuBatchJobRecord = {
  jobId: string;
  sourceUrl: string;
  title: string;
  codec: "h264_nvenc" | "hevc_nvenc";
  useNvdec: boolean;
  preserveSourceResolution: boolean;
  allowSoftwareFallback: boolean;
  status: "queued" | "running" | "completed" | "failed";
  accelerationUsed: "nvidia-nvenc" | "software-explicit" | "none";
  gpuName?: string | null;
  durationMs?: number;
  outputSummary?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
};

type GpuStatusPayload = {
  ok: boolean;
  config: ColabGpuConfig;
  hasToken: boolean;
  tokenMasked: string;
  lastReport: ColabGpuCapabilityReport | null;
  jobs: GpuBatchJobRecord[];
  architecturalMode: string;
  errorCodesCatalog?: Record<string, string>;
};

type GpuTerminalLogEntry = {
  ts: string;
  time: string;
  level: string;
  message: string;
};

export function GpuCenterPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [state, setState] = useState<GpuStatusPayload | null>(null);
  const [config, setConfig] = useState<ColabGpuConfig>({
    enabled: false,
    workerUrl: "",
    timeoutSec: 120,
    defaultCodec: "h264_nvenc",
    preferNvdec: true,
    preserveSourceResolution: true,
    allowSoftwareFallback: false,
    updatedAt: "",
  });

  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [scriptText, setScriptText] = useState<string | null>(null);
  const [showScript, setShowScript] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyingCell, setCopyingCell] = useState(false);
  const [waitingHandshake, setWaitingHandshake] = useState(false);

  const [remoteLogs, setRemoteLogs] = useState<GpuTerminalLogEntry[]>([]);
  const [localLogs, setLocalLogs] = useState<GpuTerminalLogEntry[]>([]);
  const [workerReachable, setWorkerReachable] = useState(false);
  const [liveTail, setLiveTail] = useState(true);
  const [tunnelHint, setTunnelHint] = useState<string | null>(null);

  const [jobForm, setJobForm] = useState({
    title: "",
    sourceUrl: "",
    codec: "h264_nvenc" as "h264_nvenc" | "hevc_nvenc",
    useNvdec: true,
    preserveSourceResolution: true,
    allowSoftwareFallback: false,
  });

  const pushLocalLog = useCallback((message: string, level: "INFO" | "OK" | "WARN" | "ERR" = "INFO") => {
    const now = new Date();
    setLocalLogs((prev) =>
      [
        ...prev,
        {
          ts: now.toISOString(),
          time: now.toLocaleTimeString("tr-TR", { hour12: false }),
          level,
          message,
        },
      ].slice(-80),
    );
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      const data = await adminJson<{
        ok: boolean;
        reachable: boolean;
        tunnelStatus?: string | null;
        lastHandshake?: string | null;
        logs: GpuTerminalLogEntry[];
        error?: string;
      }>("/api/admin/gpu/logs");
      setWorkerReachable(Boolean(data.reachable));
      if (Array.isArray(data.logs)) {
        setRemoteLogs(data.logs);
      }
      if (data.lastHandshake) {
        setTunnelHint(data.lastHandshake);
      } else if (data.error && config.workerUrl) {
        setTunnelHint(data.error);
      } else {
        setTunnelHint(null);
      }
    } catch {
      // ignore transient polling failure
    }
  }, [config.workerUrl]);

  const loadStatus = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const data = await adminJson<GpuStatusPayload>("/api/admin/gpu/status");
      setState(data);
      if (data.config) {
        setConfig(data.config);
        setJobForm((prev) => ({
          ...prev,
          codec: data.config.defaultCodec,
          useNvdec: data.config.preferNvdec,
          preserveSourceResolution: data.config.preserveSourceResolution,
          allowSoftwareFallback: data.config.allowSoftwareFallback,
        }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "GPU durumu yüklenemedi.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    void loadLogs();
  }, [loadStatus, loadLogs]);

  useEffect(() => {
    if (!liveTail && !waitingHandshake && !testing && !dispatching) return;
    const intervalMs = testing || dispatching ? 2000 : waitingHandshake ? 3500 : 5000;
    const id = window.setInterval(() => {
      void loadLogs();
      if (waitingHandshake) {
        void loadStatus(true);
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [liveTail, waitingHandshake, testing, dispatching, loadLogs, loadStatus]);

  const copyValue = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError("Panoya kopyalama başarısız oldu.");
    }
  };

  const handleSaveConfig = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    pushLocalLog(`GPU yapılandırması kaydediliyor (${config.workerUrl || "URL boş"})...`, "INFO");
    try {
      const res = await adminJson<{ ok: boolean; config: ColabGpuConfig }>("/api/admin/gpu/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      setConfig(res.config);
      setNotice("Colab GPU yapılandırması Google Cloud üzerinde kaydedildi.");
      pushLocalLog("Yapılandırma kaydedildi.", "OK");
      await loadStatus(true);
      await loadLogs();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Ayarlar kaydedilemedi.";
      setError(msg);
      pushLocalLog(`Ayar kaydetme hatası: ${msg}`, "ERR");
    } finally {
      setSaving(false);
    }
  };

  const handleRotateToken = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await adminJson<{ ok: boolean; token: string; tokenMasked: string }>(
        "/api/admin/gpu/token/rotate",
        { method: "POST" },
      );
      setRevealedToken(res.token);
      setNotice("Yeni Colab köprü gizli anahtarı üretildi. Colab betiğine eklemek için kopyalayın.");
      pushLocalLog("Yeni Bearer köprü anahtarı üretildi.", "OK");
      await loadStatus(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Token yenilenemedi.");
    }
  };

  const handleRevokeToken = async () => {
    setError(null);
    setNotice(null);
    try {
      await adminJson("/api/admin/gpu/token/revoke", { method: "POST" });
      setRevealedToken(null);
      setNotice("Colab köprü gizli anahtarı iptal edildi.");
      pushLocalLog("Bearer köprü anahtarı iptal edildi.", "WARN");
      await loadStatus(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Token iptal edilemedi.");
    }
  };

  const handleVerifyGpu = async () => {
    setTesting(true);
    setError(null);
    setNotice(null);
    const trimmedUrl = config.workerUrl.trim().replace(/\/+$/, "");
    pushLocalLog(`Bağlantı ve NVENC duman testi başlatılıyor -> ${trimmedUrl || "URL tanımlı değil"}`, "INFO");
    try {
      if (trimmedUrl) {
        await adminJson("/api/admin/gpu/config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...config, enabled: true, workerUrl: trimmedUrl }),
        });
      }
      const res = await adminJson<{ ok: boolean; report?: ColabGpuCapabilityReport }>("/api/admin/gpu/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerUrl: trimmedUrl,
          smokeTest: true,
        }),
      });
      if (res.report?.smokeTestPassed) {
        pushLocalLog(
          `Donanım doğrulandı: ${res.report.gpuName} · H.264=${res.report.nvencH264} · HEVC=${res.report.nvencHevc}`,
          "OK",
        );
      } else {
        pushLocalLog(
          `Doğrulama sonucu (${res.report?.errorCode || "HATA"}): ${res.report?.errorDetail || "GPU hazır değil"}`,
          "ERR",
        );
      }
      setNotice("Donanım doğrulaması tamamlandı.");
      await loadStatus(true);
      await loadLogs();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Donanım testi başarısız oldu.";
      setError(msg);
      pushLocalLog(`Donanım testi hatası: ${msg}`, "ERR");
    } finally {
      setTesting(false);
    }
  };

  const handleDispatchJob = async () => {
    if (!jobForm.sourceUrl.trim()) {
      setError("İşlenecek medya veya M3U/MP4 kaynak URL adresi giriniz.");
      return;
    }
    setDispatching(true);
    setError(null);
    setNotice(null);
    pushLocalLog(`Medya GPU görevi gönderiliyor (${jobForm.codec}): ${jobForm.sourceUrl.trim()}`, "INFO");
    try {
      const res = await adminJson<{ ok: boolean; job: GpuBatchJobRecord }>("/api/admin/gpu/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(jobForm),
      });
      if (res.job.status === "completed") {
        setNotice(`GPU görevi tamamlandı (${res.job.jobId} · ${res.job.accelerationUsed}).`);
        pushLocalLog(`Görev tamamlandı (${res.job.jobId}): ${res.job.outputSummary || res.job.accelerationUsed}`, "OK");
        setJobForm((prev) => ({ ...prev, title: "", sourceUrl: "" }));
      } else {
        const errMsg = `Görev başarısız (${res.job.errorCode || "NVENC_UNSUPPORTED"}): ${res.job.errorMessage || "Donanım hızlandırma kullanılamıyor."}`;
        setError(errMsg);
        pushLocalLog(errMsg, "ERR");
      }
      await loadStatus(true);
      await loadLogs();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Görev başlatılamadı.";
      setError(msg);
      pushLocalLog(`Görev hatası: ${msg}`, "ERR");
    } finally {
      setDispatching(false);
    }
  };

  const handleLoadScript = async () => {
    if (scriptText) {
      setShowScript((s) => !s);
      return;
    }
    try {
      const res = await adminJson<{ ok: boolean; filename: string; script: string }>(
        "/api/admin/gpu/script",
      );
      setScriptText(res.script);
      setShowScript(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Colab betiği yüklenemedi.");
    }
  };

  const handleCopyReadyColabCell = async () => {
    setCopyingCell(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminJson<{ ok: boolean; cellCode: string; tokenMasked: string; callbackUrl: string }>(
        "/api/admin/gpu/colab-cell",
      );
      await navigator.clipboard.writeText(res.cellCode);
      setCopiedId("colab-cell");
      setWaitingHandshake(true);
      setNotice(
        "Tek hücrelik hazır Colab kodu (aktif token + otomatik Cloudflare tüneli + otomatik panel kaydı dahil) kopyalandı! Colab'da Çalışma Zamanı > T4 GPU seçip yapıştırarak çalıştırın; panel otomatik bağlanacaktır.",
      );
      setTimeout(() => setCopiedId(null), 3000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Hazır Colab hücresi kopyalanamadı.");
    } finally {
      setCopyingCell(false);
    }
  };

  const downloadScript = () => {
    if (!scriptText) return;
    const blob = new Blob([scriptText], { type: "text/x-python;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "colab_gpu_worker.py";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const report = state?.lastReport;
  const jobs = state?.jobs || [];
  const isHardwareReady = Boolean(
    report?.reachable && report?.gpuDetected && (report.nvencH264 || report.nvencHevc) && report.smokeTestPassed,
  );

  if (loading && !state) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#121629] p-8 text-center text-xs text-slate-400">
        Google Colab GPU köprü durumu yükleniyor…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Architecture Rule & Status Header */}
      <section className="rounded-xl border border-white/10 bg-[#121629] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <Cpu className="h-5 w-5 text-[#b89aff]" />
              <h2 className="text-base font-semibold text-white">
                Google Colab NVIDIA GPU Donanım Hızlandırma Merkezi
              </h2>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                  isHardwareReady
                    ? "bg-emerald-950/70 text-emerald-300 border border-emerald-800/70"
                    : config.enabled
                      ? "bg-amber-950/70 text-amber-300 border border-amber-800/70"
                      : "bg-[#171c32] text-slate-300 border border-white/15"
                }`}
              >
                {isHardwareReady
                  ? "NVENC Hazır"
                  : config.enabled
                    ? "Doğrulama Bekleniyor"
                    : "İsteğe Bağlı / Devre Dışı"}
              </span>
            </div>
            <p className="max-w-3xl text-xs text-slate-400">
              Ana yayın, API, veritabanı ve Canlı TV yedekleme sunucuları Google Cloud üzerinde çalışır.
              Google Colab yalnızca uygun VOD/M3U medya görevleri için isteğe bağlı NVENC, NVDEC ve CUDA hızlandırma işçisidir; Colab kapandığında platform etkilenmez.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void loadStatus();
                void loadLogs();
              }}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#1f2642]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Yenile
            </button>
            <button
              type="button"
              onClick={handleVerifyGpu}
              disabled={testing || !config.workerUrl.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5" />
              {testing ? "Doğrulanıyor…" : "GPU & NVENC Test Et"}
            </button>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-white/10 bg-[#171c32] p-3">
            <div className="text-[11px] font-medium text-slate-400">Ana Mimari</div>
            <div className="mt-1 text-xs font-semibold text-white">Google Cloud Birincil</div>
            <div className="mt-0.5 text-[11px] text-slate-500">Canlı TV Colab&apos;a yönlendirilmez</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#171c32] p-3">
            <div className="text-[11px] font-medium text-slate-400">Tespit Edilen GPU</div>
            <div className="mt-1 truncate font-mono text-xs font-semibold text-white">
              {report?.gpuName || "Tespit edilmedi"}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              {report?.vramTotalMb ? `${report.vramTotalMb.toLocaleString("tr-TR")} MB VRAM` : "VRAM bilgisi yok"}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#171c32] p-3">
            <div className="text-[11px] font-medium text-slate-400">NVENC / NVDEC Desteği</div>
            <div className="mt-1 font-mono text-xs font-semibold text-white">
              {report?.nvencH264 ? "H.264 ✓" : "H.264 ✗"} · {report?.nvencHevc ? "HEVC ✓" : "HEVC ✗"}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500">
              NVDEC: {report?.nvdecH264 ? "h264_cuvid Aktif" : "Pasif"}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#171c32] p-3">
            <div className="text-[11px] font-medium text-slate-400">Yazılımsal CPU Geçişi</div>
            <div className="mt-1 text-xs font-semibold text-white">
              {config.allowSoftwareFallback ? "Açık (Açık İzinli)" : "Kapalı (Katı GPU Kuralı)"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              NVENC yoksa görev GPU hatası verir
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-800/70 bg-red-950/40 px-4 py-3 text-xs text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-800/70 bg-emerald-950/35 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Left Column: Bridge Config & Bearer Auth */}
        <section className="space-y-4 rounded-xl border border-white/10 bg-[#121629] p-5">
          <div className="border-b border-white/10 pb-3">
            <h3 className="text-sm font-semibold text-white">Colab Tünel & Donanım Ayarları</h3>
            <p className="text-xs text-slate-400">
              Ücretsiz Colab oturumunda başlattığınız FastAPI GPU işçisinin HTTPS adresini girin.
            </p>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#171c32] px-3 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">İsteğe Bağlı Colab GPU Hızlandırmayı Etkinleştir</div>
              <div className="text-[11px] text-slate-400">Kapalıyken tüm işlemler standart bulut modunda kalır.</div>
            </div>
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig((c) => ({ ...c, enabled: e.target.checked }))}
              className="h-4 w-4 accent-sky-500"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-400">
              Colab GPU İşçi URL (HTTPS Tünel)
            </span>
            <input
              value={config.workerUrl}
              onChange={(e) => setConfig((c) => ({ ...c, workerUrl: e.target.value }))}
              placeholder="https://xxxx.trycloudflare.com veya https://xxxx.ngrok-free.app"
              className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-400">Donanım Kodlayıcı</span>
              <select
                value={config.defaultCodec}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    defaultCodec: e.target.value === "hevc_nvenc" ? "hevc_nvenc" : "h264_nvenc",
                  }))
                }
                className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
              >
                <option value="h264_nvenc">NVIDIA H.264 (h264_nvenc)</option>
                <option value="hevc_nvenc">NVIDIA HEVC / H.265 (hevc_nvenc)</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-400">
                Maksimum Zaman Aşımı (sn)
              </span>
              <input
                type="number"
                min={15}
                max={600}
                value={config.timeoutSec}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, timeoutSec: Math.min(600, Math.max(15, Number(e.target.value) || 120)) }))
                }
                className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
              />
            </label>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2.5 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={config.preferNvdec}
                onChange={(e) => setConfig((c) => ({ ...c, preferNvdec: e.target.checked }))}
                className="h-4 w-4 accent-sky-500"
              />
              <span>Desteklenen akışlarda NVDEC (h264_cuvid) donanımsal çözme kullan</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={config.preserveSourceResolution}
                onChange={(e) => setConfig((c) => ({ ...c, preserveSourceResolution: e.target.checked }))}
                className="h-4 w-4 accent-sky-500"
              />
              <span>Kaynak çözünürlüğü, en-boy oranını ve doğal bit hızını koru (otomatik büyütme yok)</span>
            </label>

            <label className="flex items-start gap-2.5 rounded-lg border border-amber-900/50 bg-amber-950/20 p-2.5 text-xs text-amber-200">
              <input
                type="checkbox"
                checked={config.allowSoftwareFallback}
                onChange={(e) => setConfig((c) => ({ ...c, allowSoftwareFallback: e.target.checked }))}
                className="mt-0.5 h-4 w-4 accent-amber-500"
              />
              <span>
                NVENC yokken açık izinle yazılımsal CPU (libx264) seçeneğine izin ver. Varsayılan kapalıdır; gizli CPU kodlaması asla yapılmaz.
              </span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? "Kaydediliyor…" : "GPU Ayarlarını Kaydet"}
          </button>

          {/* Bridge Bearer Token Section */}
          <div className="border-t border-white/10 pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <KeyRound className="h-4 w-4 text-[#b89aff]" />
                <span>Colab Köprü Gizli Anahtarı (Bearer Token)</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {state?.hasToken ? state.tokenMasked : "Anahtar yok"}
              </span>
            </div>

            {revealedToken && (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-emerald-800/70 bg-emerald-950/30 px-3 py-2">
                <code className="truncate font-mono text-[11px] text-emerald-200">{revealedToken}</code>
                <button
                  type="button"
                  onClick={() => copyValue("token", revealedToken)}
                  className="shrink-0 rounded border border-emerald-700 px-2 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-900/50"
                >
                  {copiedId === "token" ? "Kopyalandı" : "Kopyala"}
                </button>
              </div>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRotateToken}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2642]"
              >
                <KeyRound className="h-3.5 w-3.5" /> Token Üret / Yenile
              </button>
              {state?.hasToken && (
                <button
                  type="button"
                  onClick={handleRevokeToken}
                  className="flex items-center gap-1.5 rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/60"
                >
                  <Trash2 className="h-3.5 w-3.5" /> İptal Et
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Right Column: Real Hardware Verification Report & Script */}
        <section className="space-y-4 rounded-xl border border-white/10 bg-[#121629] p-5">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Gerçek Donanım Doğrulama Raporu</h3>
              <p className="text-xs text-slate-400">
                Colab oturumundaki sürücü, CUDA, FFmpeg, NVENC ve 1 sn duman testi sonucu.
              </p>
            </div>
            {report?.checkedAt && (
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {new Date(report.checkedAt).toLocaleString("tr-TR")}
              </span>
            )}
          </div>

          {!report ? (
            <div className="rounded-lg border border-white/10 bg-[#171c32] p-6 text-center text-xs text-slate-400">
              Henüz donanım testi çalıştırılmadı. Colab tünel adresini kaydedip &quot;GPU &amp; NVENC Test Et&quot; butonuna basın.
            </div>
          ) : (
            <div className="space-y-3">
              {report.errorCode && (
                <div className="rounded-lg border border-red-800/70 bg-red-950/40 p-3 text-xs text-red-200">
                  <div className="flex items-center gap-2 font-mono font-semibold text-red-300">
                    <ShieldAlert className="h-4 w-4" />
                    <span>Hata Kodu: {report.errorCode}</span>
                  </div>
                  <p className="mt-1 text-red-200/90">
                    {report.errorDetail || state?.errorCodesCatalog?.[report.errorCode] || "Donanım doğrulanamadı."}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-white/10 bg-[#171c32] p-2.5">
                  <span className="text-[11px] text-slate-500">Colab Erişimi</span>
                  <div className="mt-0.5 font-semibold text-white">
                    {report.reachable ? "Erişilebilir" : "Bağlantı Yok"}
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#171c32] p-2.5">
                  <span className="text-[11px] text-slate-500">NVIDIA Sürücü / CUDA</span>
                  <div className="mt-0.5 truncate font-mono text-white">
                    {report.driverVersion || "—"} / {report.cudaVersion || "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#171c32] p-2.5">
                  <span className="text-[11px] text-slate-500">h264_nvenc / hevc_nvenc</span>
                  <div className="mt-0.5 font-mono text-white">
                    {report.nvencH264 ? "Aktif" : "Yok"} · {report.nvencHevc ? "Aktif" : "Yok"}
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#171c32] p-2.5">
                  <span className="text-[11px] text-slate-500">1 sn NVENC Duman Testi</span>
                  <div className="mt-0.5 font-semibold text-white">
                    {report.smokeTestPassed ? "Başarılı (Gerçek GPU)" : "Başarısız / Yapılmadı"}
                  </div>
                </div>
              </div>

              {report.ffmpegVersion && (
                <div className="truncate rounded-lg border border-white/10 bg-[#171c32] px-3 py-2 font-mono text-[11px] text-slate-400">
                  {report.ffmpegVersion}
                </div>
              )}
            </div>
          )}

          {/* One-Click Auto Colab Setup + Script Box */}
          <div className="border-t border-white/10 pt-4 space-y-3">
            <div className="rounded-lg border border-sky-800/60 bg-sky-950/25 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
                  <Sparkles className="h-4 w-4 text-[#b89aff]" />
                  <span>1-Tık Hazır Google Colab Kurulumu (Otomatik Tünel &amp; Bağlantı)</span>
                </div>
                {waitingHandshake && !isHardwareReady && (
                  <span className="font-mono text-[11px] text-amber-300">Colab bağlantısı bekleniyor…</span>
                )}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-300">
                Token veya tünel adresi kopyalamayla uğraşmayın. Aşağıdaki butona basıp tek hücre kodunu kopyalayın, Colab&apos;da <strong>T4 GPU</strong> seçip yapıştırın ve çalıştırın; tünel URL&apos;si ve NVENC doğrulaması panele otomatik kaydedilir.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyReadyColabCell}
                  disabled={copyingCell}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copyingCell
                    ? "Hazırlanıyor…"
                    : copiedId === "colab-cell"
                      ? "Hazır Hücre Kopyalandı ✓"
                      : "Hazır Colab Hücresini Kopyala"}
                </button>
                <a
                  href="https://colab.research.google.com/#create=true"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#1f2642]"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Google Colab&apos;ı Aç
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Terminal className="h-4 w-4 text-[#b89aff]" />
                <span>Ham İşçi Betiği (colab_gpu_worker.py)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadScript}
                  className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-[#1f2642]"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showScript ? "Gizle" : "Betiği Göster"}
                </button>
                {scriptText && (
                  <>
                    <button
                      type="button"
                      onClick={() => copyValue("script", scriptText)}
                      className="flex items-center gap-1 rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-[#1f2642]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedId === "script" ? "Kopyalandı" : "Kopyala"}
                    </button>
                    <button
                      type="button"
                      onClick={downloadScript}
                      className="flex items-center gap-1 rounded-lg bg-[#171c32] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#242c4c]"
                    >
                      <Download className="h-3.5 w-3.5" /> İndir (.py)
                    </button>
                  </>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              Elle çalıştırmak isterseniz Colab&apos;da NVIDIA T4/L4 GPU seçip{" "}
              <code className="font-mono text-slate-300">TG_GPU_BRIDGE_TOKEN</code> değişkeniyle başlatın; otomatik Cloudflared tünel adresi konsolda basılır.
            </p>
            {showScript && scriptText && (
              <pre className="mt-3 max-h-64 overflow-auto rounded-lg border border-white/10 bg-[#171c32] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                {scriptText}
              </pre>
            )}
          </div>

          {/* Live Streaming Right-Hand Colab & GPU Terminal */}
          <div className="border-t border-white/10 pt-4">
            <div className="rounded-xl border border-white/10 bg-[#090b14] p-3.5">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      workerReachable
                        ? "animate-pulse bg-emerald-400"
                        : waitingHandshake || testing || dispatching
                          ? "animate-pulse bg-amber-400"
                          : "bg-slate-500"
                    }`}
                  />
                  <span>Canlı Colab &amp; GPU İşlem Terminali</span>
                  <span className="rounded border border-white/15 bg-[#121629] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {workerReachable ? "BAĞLI · CANLI AKIŞ" : config.workerUrl ? "BEKLEMEDE" : "TÜNEL BEKLENİYOR"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-[11px] text-slate-400">
                    <input
                      type="checkbox"
                      checked={liveTail}
                      onChange={(e) => setLiveTail(e.target.checked)}
                      className="h-3.5 w-3.5 accent-sky-500"
                    />
                    Oto-akış
                  </label>
                  <button
                    type="button"
                    onClick={() => void loadLogs()}
                    className="rounded border border-white/15 bg-[#121629] px-2 py-1 text-[11px] text-slate-300 hover:bg-[#1f2642]"
                  >
                    Çek
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocalLogs([])}
                    className="rounded border border-white/15 bg-[#121629] px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                  >
                    Temizle
                  </button>
                </div>
              </div>

              {tunnelHint && !workerReachable && (
                <div className="mb-2 rounded border border-amber-800/50 bg-amber-950/30 px-2.5 py-1.5 font-mono text-[11px] text-amber-200">
                  {tunnelHint}
                </div>
              )}

              <div className="max-h-64 space-y-1 overflow-y-auto font-mono text-[11px] leading-relaxed">
                {[...remoteLogs, ...localLogs].length === 0 ? (
                  <div className="py-6 text-center text-slate-500">
                    {config.workerUrl
                      ? "Colab işçisi ile bağlantı kurulduğunda FFmpeg/NVENC ve tünel kayıtları burada anlık akacaktır."
                      : "Colab hücresini çalıştırdıktan sonra ekrana gelen https://....trycloudflare.com adresini sol kutuya kaydedin; tüm GPU işlemleri burada anlık akacaktır."}
                  </div>
                ) : (
                  [...remoteLogs, ...localLogs]
                    .slice(-120)
                    .map((entry, idx) => (
                      <div
                        key={`${entry.ts}-${idx}`}
                        className={`break-words ${
                          entry.level === "ERR"
                            ? "text-red-300"
                            : entry.level === "WARN"
                              ? "text-amber-300"
                              : entry.level === "OK"
                                ? "text-emerald-300"
                                : "text-slate-300"
                        }`}
                      >
                        <span className="mr-1.5 text-slate-500">[{entry.time || "--:--:--"}]</span>
                        <span className="mr-1.5 font-semibold">[{entry.level || "INFO"}]</span>
                        <span>{entry.message}</span>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Optional Batch VOD/M3U GPU Task Dispatcher & Job History */}
      <section className="rounded-xl border border-white/10 bg-[#121629] p-5">
        <div className="mb-4 border-b border-white/10 pb-3">
          <h3 className="text-sm font-semibold text-white">
            İsteğe Bağlı VOD / M3U Toplu Donanım Görevi Başlat
          </h3>
          <p className="text-xs text-slate-400">
            Canlı yayınlar otomatik Colab&apos;dan geçirilmez. Yalnızca uygun film, dizi veya M3U ortam önizlemeleri için donanımsal NVENC kodlama doğrulaması çalıştırın.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-[1fr_1.4fr_180px_auto]">
          <input
            value={jobForm.title}
            onChange={(e) => setJobForm((j) => ({ ...j, title: e.target.value }))}
            placeholder="Görev Başlığı (örn: Belgesel Remux)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
          />
          <input
            value={jobForm.sourceUrl}
            onChange={(e) => setJobForm((j) => ({ ...j, sourceUrl: e.target.value }))}
            placeholder="https://.../video.mp4 veya .m3u8"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
          />
          <select
            value={jobForm.codec}
            onChange={(e) =>
              setJobForm((j) => ({
                ...j,
                codec: e.target.value === "hevc_nvenc" ? "hevc_nvenc" : "h264_nvenc",
              }))
            }
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
          >
            <option value="h264_nvenc">h264_nvenc</option>
            <option value="hevc_nvenc">hevc_nvenc</option>
          </select>
          <button
            type="button"
            onClick={handleDispatchJob}
            disabled={dispatching}
            className="flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {dispatching ? "Çalışıyor…" : "GPU Görevi Başlat"}
          </button>
        </div>

        {/* Job History Table */}
        <div className="mt-5 overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 bg-[#171c32] text-[11px] font-medium text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Görev ID</th>
                <th className="px-3 py-2.5">Başlık</th>
                <th className="px-3 py-2.5">Codec / Mod</th>
                <th className="px-3 py-2.5">Durum</th>
                <th className="px-3 py-2.5">Süre</th>
                <th className="px-3 py-2.5">Sonuç / Hata Kodu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                    Henüz GPU medya işleme görevi kaydı bulunmuyor.
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.jobId} className="hover:bg-[#1a2038]/35">
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-300">{job.jobId}</td>
                    <td className="max-w-[200px] truncate px-3 py-2.5 font-medium text-white">
                      {job.title}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-300">
                      {job.codec} · {job.accelerationUsed}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          job.status === "completed"
                            ? "bg-emerald-950/70 text-emerald-300"
                            : job.status === "failed"
                              ? "bg-red-950/70 text-red-300"
                              : "bg-[#171c32] text-slate-300"
                        }`}
                      >
                        {job.status === "completed" ? "Tamamlandı" : job.status === "failed" ? "Başarısız" : job.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
                      {typeof job.durationMs === "number" ? `${job.durationMs} ms` : "—"}
                    </td>
                    <td className="max-w-[300px] truncate px-3 py-2.5 text-[11px] text-slate-300">
                      {job.errorCode
                        ? `${job.errorCode}: ${job.errorMessage || ""}`
                        : job.outputSummary || "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
