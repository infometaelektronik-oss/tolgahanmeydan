// SERVER-ONLY: Google Colab NVIDIA GPU Hardware Acceleration Bridge Control Plane
// ARCHITECTURAL RULE: Google Cloud remains primary for DB, API, M3U, Live TV proxy & failover.
// Colab is strictly an optional external batch GPU worker (NVENC/NVDEC/CUDA/FFmpeg).
// Never auto-routes Live TV through Colab and never silently falls back to CPU (libx264) on NVENC jobs.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadStore, saveStore } from "../db/native-db.ts";
import { setKvSetting } from "./cloudsql-sync.server.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";
import { logAudit } from "./audit.server.ts";

export const GPU_ERROR_CODES = [
  "GPU_NOT_FOUND",
  "NVIDIA_DRIVER_MISSING",
  "NVENC_UNSUPPORTED",
  "NVDEC_UNSUPPORTED",
  "FFMPEG_GPU_UNSUPPORTED",
  "COLAB_SESSION_EXPIRED",
  "CLOUD_DISCONNECTED",
  "JOB_TIMEOUT",
  "MEDIA_UNREADABLE",
  "OUTPUT_VERIFICATION_FAILED",
] as const;

export type GpuErrorCode = (typeof GPU_ERROR_CODES)[number];

export const GPU_ERROR_MESSAGES: Record<GpuErrorCode, string> = {
  GPU_NOT_FOUND: "Colab oturumunda aktif NVIDIA GPU tespit edilemedi (ücretsiz CPU çalışma zamanı olabilir).",
  NVIDIA_DRIVER_MISSING: "NVIDIA sürücüsü veya nvidia-smi çalıştırılamadı.",
  NVENC_UNSUPPORTED: "GPU veya FFmpeg kurulumu h264_nvenc / hevc_nvenc donanımsal kodlamayı desteklemiyor.",
  NVDEC_UNSUPPORTED: "Donanımsal çözme (NVDEC / h264_cuvid) mevcut ortamda desteklenmiyor.",
  FFMPEG_GPU_UNSUPPORTED: "Kurulu FFmpeg derlemesinde CUDA / NVENC / NVDEC donanım bayrakları bulunmuyor.",
  COLAB_SESSION_EXPIRED: "Google Colab oturumu zaman aşımına uğradı veya tünel bağlantısı kapandı.",
  CLOUD_DISCONNECTED: "Google Cloud ana sunucusu Colab GPU işçisine erişemedi.",
  JOB_TIMEOUT: "GPU işleme görevi belirlenen maksimum zaman aşımı sınırını aştı.",
  MEDIA_UNREADABLE: "Kaynak medya akışı veya dosyası FFmpeg tarafından okunamadı.",
  OUTPUT_VERIFICATION_FAILED: "Üretilen medya çıktısı doğrulama kontrolünden geçemedi.",
};

export type ColabGpuCapabilityReport = {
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
  errorCode: GpuErrorCode | null;
  errorDetail: string | null;
  checkedAt: string;
};

export type ColabGpuConfig = {
  enabled: boolean;
  workerUrl: string;
  timeoutSec: number;
  defaultCodec: "h264_nvenc" | "hevc_nvenc";
  preferNvdec: boolean;
  preserveSourceResolution: boolean;
  allowSoftwareFallback: boolean;
  updatedAt: string;
};

export type GpuBatchJobRecord = {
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
  errorCode?: GpuErrorCode | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
};

const CONFIG_SETTING_KEY = "colab_gpu_config";
const TOKEN_SETTING_KEY = "colab_gpu_bridge_token";
const REPORT_SETTING_KEY = "colab_gpu_last_report";
const JOBS_SETTING_KEY = "colab_gpu_jobs";

const DEFAULT_CONFIG: ColabGpuConfig = {
  enabled: false,
  workerUrl: "",
  timeoutSec: 120,
  defaultCodec: "h264_nvenc",
  preferNvdec: true,
  preserveSourceResolution: true,
  allowSoftwareFallback: false,
  updatedAt: new Date(0).toISOString(),
};

function getSettingValue<T>(key: string, fallback: T): T {
  const store = loadStore();
  const row = (store.app_settings || []).find((s: any) => s && s.key === key);
  if (!row || row.value === undefined || row.value === null) return fallback;
  return row.value as T;
}

async function putSettingValue(key: string, value: unknown): Promise<void> {
  const store = loadStore(true);
  if (!Array.isArray(store.app_settings)) store.app_settings = [];
  const idx = store.app_settings.findIndex((s: any) => s && s.key === key);
  const entry = { key, value, updated_at: new Date().toISOString() };
  if (idx >= 0) store.app_settings[idx] = entry;
  else store.app_settings.push(entry);
  saveStore(store);
  await setKvSetting(key, value).catch(() => {});
}

function getRawBridgeToken(): string {
  const raw = getSettingValue<string>(TOKEN_SETTING_KEY, "");
  return typeof raw === "string" ? raw.trim() : "";
}

function maskSecretToken(token: string): string {
  if (!token) return "";
  if (token.length <= 10) return `${token.slice(0, 2)}••••`;
  return `${token.slice(0, 6)}••••••••${token.slice(-4)}`;
}

export function getGpuConfigServer(): ColabGpuConfig {
  const raw = getSettingValue<Partial<ColabGpuConfig>>(CONFIG_SETTING_KEY, {});
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    allowSoftwareFallback: Boolean(raw.allowSoftwareFallback === true),
    preserveSourceResolution: raw.preserveSourceResolution !== false,
    preferNvdec: raw.preferNvdec !== false,
    defaultCodec: raw.defaultCodec === "hevc_nvenc" ? "hevc_nvenc" : "h264_nvenc",
    timeoutSec: Math.min(600, Math.max(15, Number(raw.timeoutSec) || 120)),
  };
}

export async function saveGpuConfigServer(patch: Partial<ColabGpuConfig>): Promise<ColabGpuConfig> {
  const current = getGpuConfigServer();
  let cleanUrl = current.workerUrl;
  if (typeof patch.workerUrl === "string") {
    const trimmed = patch.workerUrl.trim().replace(/\/+$/, "");
    if (trimmed) {
      validatePublicHttpUrl(trimmed);
    }
    cleanUrl = trimmed;
  }

  const next: ColabGpuConfig = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : current.enabled,
    workerUrl: cleanUrl,
    timeoutSec:
      patch.timeoutSec !== undefined
        ? Math.min(600, Math.max(15, Number(patch.timeoutSec) || 120))
        : current.timeoutSec,
    defaultCodec: patch.defaultCodec === "hevc_nvenc" ? "hevc_nvenc" : current.defaultCodec,
    preferNvdec: typeof patch.preferNvdec === "boolean" ? patch.preferNvdec : current.preferNvdec,
    preserveSourceResolution:
      typeof patch.preserveSourceResolution === "boolean"
        ? patch.preserveSourceResolution
        : current.preserveSourceResolution,
    allowSoftwareFallback:
      typeof patch.allowSoftwareFallback === "boolean"
        ? patch.allowSoftwareFallback
        : current.allowSoftwareFallback,
    updatedAt: new Date().toISOString(),
  };

  await putSettingValue(CONFIG_SETTING_KEY, next);
  return next;
}

export async function rotateGpuBridgeToken(): Promise<{ token: string; tokenMasked: string }> {
  const token = `tgnx_colab_${crypto.randomBytes(24).toString("hex")}`;
  await putSettingValue(TOKEN_SETTING_KEY, token);
  await logAudit({
    action: "gpu.token.rotate",
    source: "gpu_center",
    level: "info",
    message: "Google Colab GPU köprü gizli anahtarı yenilendi.",
  });
  return { token, tokenMasked: maskSecretToken(token) };
}

export async function revokeGpuBridgeToken(): Promise<void> {
  await putSettingValue(TOKEN_SETTING_KEY, "");
  await logAudit({
    action: "gpu.token.revoke",
    source: "gpu_center",
    level: "warn",
    message: "Google Colab GPU köprü gizli anahtarı iptal edildi.",
  });
}

export function getPublicGpuCenterState() {
  const config = getGpuConfigServer();
  const token = getRawBridgeToken();
  const lastReport = getSettingValue<ColabGpuCapabilityReport | null>(REPORT_SETTING_KEY, null);
  const jobs = getSettingValue<GpuBatchJobRecord[]>(JOBS_SETTING_KEY, []);
  return {
    ok: true,
    config,
    hasToken: Boolean(token),
    tokenMasked: maskSecretToken(token),
    lastReport,
    jobs: Array.isArray(jobs) ? jobs.slice(0, 30) : [],
    architecturalMode: "google-cloud-primary-colab-optional-batch",
  };
}

function classifyNetworkError(err: unknown, httpStatus?: number): GpuErrorCode {
  if (httpStatus === 404 || httpStatus === 502 || httpStatus === 503 || httpStatus === 410) {
    return "COLAB_SESSION_EXPIRED";
  }
  const msg = String((err as any)?.message || err || "").toLowerCase();
  if (msg.includes("abort") || msg.includes("timeout")) return "JOB_TIMEOUT";
  if (msg.includes("ngrok") || msg.includes("tunnel") || msg.includes("expired") || msg.includes("offline")) {
    return "COLAB_SESSION_EXPIRED";
  }
  return "CLOUD_DISCONNECTED";
}

function mapWorkerErrorCode(code: unknown): GpuErrorCode {
  const s = String(code || "").trim().toUpperCase();
  if ((GPU_ERROR_CODES as readonly string[]).includes(s)) return s as GpuErrorCode;
  return "NVENC_UNSUPPORTED";
}

/** Step 1: Verify Colab worker HTTP endpoint reachability + Bearer token auth */
export async function checkColabConnection(
  workerUrlInput?: string,
): Promise<{ reachable: boolean; latencyMs: number; errorCode: GpuErrorCode | null; detail?: string }> {
  const config = getGpuConfigServer();
  const rawUrl = (workerUrlInput ?? config.workerUrl).trim().replace(/\/+$/, "");
  if (!rawUrl) {
    return {
      reachable: false,
      latencyMs: 0,
      errorCode: "CLOUD_DISCONNECTED",
      detail: "Colab işçi tünel URL adresi henüz tanımlanmadı.",
    };
  }
  validatePublicHttpUrl(rawUrl);

  const token = getRawBridgeToken();
  const started = Date.now();
  try {
    const res = await fetch(`${rawUrl}/health`, {
      method: "GET",
      redirect: "manual",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "User-Agent": "TG-NexoRA-TV-Cloud-Bridge/1.0",
      },
      signal: AbortSignal.timeout(10_000),
    });
    const latencyMs = Date.now() - started;
    if (res.status === 401 || res.status === 403) {
      return {
        reachable: false,
        latencyMs,
        errorCode: "CLOUD_DISCONNECTED",
        detail: "Colab işçisi Bearer anahtarını reddetti (yetkisiz token).",
      };
    }
    if (!res.ok) {
      return {
        reachable: false,
        latencyMs,
        errorCode: classifyNetworkError(null, res.status),
        detail: `Colab işçisi HTTP ${res.status} döndürdü.`,
      };
    }
    return { reachable: true, latencyMs, errorCode: null };
  } catch (err) {
    return {
      reachable: false,
      latencyMs: Date.now() - started,
      errorCode: classifyNetworkError(err),
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Step 2: Detect real NVIDIA GPU, NVENC (H.264/HEVC), NVDEC & CUDA FFmpeg support on Colab */
export async function detectColabGpuAndNvenc(
  workerUrlInput?: string,
  runSmokeTest = true,
): Promise<ColabGpuCapabilityReport> {
  const config = getGpuConfigServer();
  const rawUrl = (workerUrlInput ?? config.workerUrl).trim().replace(/\/+$/, "");
  const checkedAt = new Date().toISOString();

  const conn = await checkColabConnection(rawUrl);
  if (!conn.reachable) {
    const code = conn.errorCode || "CLOUD_DISCONNECTED";
    const failReport: ColabGpuCapabilityReport = {
      reachable: false,
      gpuDetected: false,
      gpuName: null,
      vramTotalMb: null,
      driverVersion: null,
      cudaVersion: null,
      nvencH264: false,
      nvencHevc: false,
      nvdecH264: false,
      nvdecHevc: false,
      ffmpegVersion: null,
      smokeTestPassed: false,
      errorCode: code,
      errorDetail: conn.detail || GPU_ERROR_MESSAGES[code],
      checkedAt,
    };
    await putSettingValue(REPORT_SETTING_KEY, failReport);
    return failReport;
  }

  const token = getRawBridgeToken();
  const endpoint = runSmokeTest ? `${rawUrl}/verify-gpu` : `${rawUrl}/capabilities`;
  try {
    const res = await fetch(endpoint, {
      method: runSmokeTest ? "POST" : "GET",
      redirect: "manual",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": "application/json",
        "User-Agent": "TG-NexoRA-TV-Cloud-Bridge/1.0",
      },
      body: runSmokeTest ? JSON.stringify({ codec: config.defaultCodec }) : undefined,
      signal: AbortSignal.timeout(25_000),
    });

    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data) {
      const code = data?.errorCode
        ? mapWorkerErrorCode(data.errorCode)
        : classifyNetworkError(null, res.status);
      const report: ColabGpuCapabilityReport = {
        reachable: res.status < 500,
        gpuDetected: false,
        gpuName: null,
        vramTotalMb: null,
        driverVersion: null,
        cudaVersion: null,
        nvencH264: false,
        nvencHevc: false,
        nvdecH264: false,
        nvdecHevc: false,
        ffmpegVersion: null,
        smokeTestPassed: false,
        errorCode: code,
        errorDetail: data?.error || GPU_ERROR_MESSAGES[code],
        checkedAt,
      };
      await putSettingValue(REPORT_SETTING_KEY, report);
      return report;
    }

    let inferredCode: GpuErrorCode | null = data.errorCode ? mapWorkerErrorCode(data.errorCode) : null;
    if (!inferredCode) {
      if (!data.driverOk) inferredCode = "NVIDIA_DRIVER_MISSING";
      else if (!data.gpuDetected) inferredCode = "GPU_NOT_FOUND";
      else if (!data.ffmpegGpuSupported) inferredCode = "FFMPEG_GPU_UNSUPPORTED";
      else if (!data.nvencH264 && !data.nvencHevc) inferredCode = "NVENC_UNSUPPORTED";
      else if (runSmokeTest && !data.smokeTestPassed) inferredCode = "NVENC_UNSUPPORTED";
    }

    const report: ColabGpuCapabilityReport = {
      reachable: true,
      gpuDetected: Boolean(data.gpuDetected),
      gpuName: data.gpuName || null,
      vramTotalMb: typeof data.vramTotalMb === "number" ? data.vramTotalMb : null,
      driverVersion: data.driverVersion || null,
      cudaVersion: data.cudaVersion || null,
      nvencH264: Boolean(data.nvencH264),
      nvencHevc: Boolean(data.nvencHevc),
      nvdecH264: Boolean(data.nvdecH264),
      nvdecHevc: Boolean(data.nvdecHevc),
      ffmpegVersion: data.ffmpegVersion || null,
      smokeTestPassed: Boolean(data.smokeTestPassed),
      errorCode: inferredCode,
      errorDetail: data.errorDetail || (inferredCode ? GPU_ERROR_MESSAGES[inferredCode] : null),
      checkedAt,
    };

    await putSettingValue(REPORT_SETTING_KEY, report);
    await logAudit({
      action: "gpu.capabilities.checked",
      source: "gpu_center",
      level: report.errorCode ? "warn" : "success",
      message: report.errorCode
        ? `Colab GPU doğrulaması başarısız (${report.errorCode}): ${report.errorDetail}`
        : `Colab GPU doğrulandı: ${report.gpuName} · h264_nvenc=${report.nvencH264} · hevc_nvenc=${report.nvencHevc}`,
    });
    return report;
  } catch (err) {
    const code = classifyNetworkError(err);
    const report: ColabGpuCapabilityReport = {
      reachable: false,
      gpuDetected: false,
      gpuName: null,
      vramTotalMb: null,
      driverVersion: null,
      cudaVersion: null,
      nvencH264: false,
      nvencHevc: false,
      nvdecH264: false,
      nvdecHevc: false,
      ffmpegVersion: null,
      smokeTestPassed: false,
      errorCode: code,
      errorDetail: err instanceof Error ? err.message : GPU_ERROR_MESSAGES[code],
      checkedAt,
    };
    await putSettingValue(REPORT_SETTING_KEY, report);
    return report;
  }
}

/**
 * Step 3: Dispatch an optional batch hardware transcode job to Colab.
 * - Strict idempotency by `jobId`
 * - Enforces public http/https SSRF validation on sourceUrl
 * - Strict ZERO silent CPU fallback unless `allowSoftwareFallback` is explicitly true
 */
export async function dispatchGpuBatchJob(input: {
  jobId?: string;
  sourceUrl: string;
  title?: string;
  codec?: "h264_nvenc" | "hevc_nvenc";
  useNvdec?: boolean;
  preserveSourceResolution?: boolean;
  allowSoftwareFallback?: boolean;
}): Promise<GpuBatchJobRecord> {
  const config = getGpuConfigServer();
  const sourceUrl = String(input.sourceUrl || "").trim();
  validatePublicHttpUrl(sourceUrl);

  const jobId = (input.jobId || `gpu-${crypto.randomUUID().slice(0, 8)}`).trim();
  const existingJobs = getSettingValue<GpuBatchJobRecord[]>(JOBS_SETTING_KEY, []);
  const duplicate = existingJobs.find((j) => j.jobId === jobId);
  if (duplicate) return duplicate;

  const codec = input.codec === "hevc_nvenc" ? "hevc_nvenc" : config.defaultCodec;
  const useNvdec = input.useNvdec !== undefined ? Boolean(input.useNvdec) : config.preferNvdec;
  const preserveSourceResolution =
    input.preserveSourceResolution !== undefined
      ? Boolean(input.preserveSourceResolution)
      : config.preserveSourceResolution;
  const allowSoftwareFallback = Boolean(input.allowSoftwareFallback === true);

  const now = new Date().toISOString();
  const record: GpuBatchJobRecord = {
    jobId,
    sourceUrl,
    title: (input.title || "Medya İşleme Görevi").trim().slice(0, 140),
    codec,
    useNvdec,
    preserveSourceResolution,
    allowSoftwareFallback,
    status: "running",
    accelerationUsed: "none",
    createdAt: now,
    updatedAt: now,
  };

  if (!config.workerUrl) {
    record.status = "failed";
    record.errorCode = "CLOUD_DISCONNECTED";
    record.errorMessage = "Colab GPU tünel adresi yapılandırılmadığı için görev başlatılamadı.";
    await saveJobRecord(record);
    return record;
  }

  const token = getRawBridgeToken();
  const timeoutMs = config.timeoutSec * 1000;

  try {
    const res = await fetch(`${config.workerUrl.replace(/\/+$/, "")}/jobs/transcode`, {
      method: "POST",
      redirect: "manual",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": "application/json",
        "User-Agent": "TG-NexoRA-TV-Cloud-Bridge/1.0",
      },
      body: JSON.stringify({
        jobId,
        sourceUrl,
        codec,
        useNvdec,
        preserveSourceResolution,
        allowSoftwareFallback,
        timeoutSec: config.timeoutSec,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const data: any = await res.json().catch(() => null);
    record.updatedAt = new Date().toISOString();

    if (!res.ok || !data?.ok) {
      const code = data?.errorCode
        ? mapWorkerErrorCode(data.errorCode)
        : classifyNetworkError(null, res.status);
      record.status = "failed";
      record.errorCode = code;
      record.errorMessage = data?.errorMessage || GPU_ERROR_MESSAGES[code];
      record.gpuName = data?.gpuName || null;
      record.durationMs = data?.durationMs;
      await saveJobRecord(record);
      return record;
    }

    record.status = "completed";
    record.accelerationUsed = data.accelerationUsed === "software-explicit" ? "software-explicit" : "nvidia-nvenc";
    record.gpuName = data.gpuName || null;
    record.durationMs = data.durationMs;
    record.outputSummary = data.outputSummary || `${codec} ile doğrulandı`;
    await saveJobRecord(record);

    await logAudit({
      action: "gpu.job.completed",
      source: "gpu_center",
      level: "success",
      message: `GPU görevi tamamlandı (${record.title} · ${record.codec} · ${record.accelerationUsed})`,
    });
    return record;
  } catch (err) {
    record.status = "failed";
    record.errorCode = classifyNetworkError(err);
    record.errorMessage = err instanceof Error ? err.message : GPU_ERROR_MESSAGES[record.errorCode];
    record.updatedAt = new Date().toISOString();
    await saveJobRecord(record);
    return record;
  }
}

async function saveJobRecord(record: GpuBatchJobRecord): Promise<void> {
  const existing = getSettingValue<GpuBatchJobRecord[]>(JOBS_SETTING_KEY, []);
  const next = [record, ...existing.filter((j) => j.jobId !== record.jobId)].slice(0, 40);
  await putSettingValue(JOBS_SETTING_KEY, next);
}

export async function ensureGpuBridgeToken(): Promise<string> {
  const existing = getRawBridgeToken();
  if (existing) return existing;
  const issued = await rotateGpuBridgeToken();
  return issued.token;
}

export async function registerColabWorkerFromHandshake(
  bearerToken: string,
  workerUrlInput: string,
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  config?: ColabGpuConfig;
  report?: ColabGpuCapabilityReport;
}> {
  const expected = getRawBridgeToken();
  const provided = String(bearerToken || "").trim();
  if (!expected || !provided) {
    return { ok: false, status: 401, error: "Colab köprü anahtarı eksik." };
  }
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, status: 403, error: "Geçersiz Colab köprü anahtarı." };
  }

  const cleanUrl = String(workerUrlInput || "").trim().replace(/\/+$/, "");
  if (!cleanUrl) {
    return { ok: false, status: 400, error: "workerUrl gereklidir." };
  }
  validatePublicHttpUrl(cleanUrl);

  const config = await saveGpuConfigServer({ enabled: true, workerUrl: cleanUrl });
  const report = await detectColabGpuAndNvenc(cleanUrl, true);

  await logAudit({
    action: "gpu.colab.auto_registered",
    source: "gpu_center",
    level: report.smokeTestPassed ? "success" : "warn",
    message: `Colab GPU tüneli otomatik bağlandı (${cleanUrl}) · GPU=${report.gpuName || "Yok"} · NVENC=${report.smokeTestPassed}`,
  });

  return { ok: true, status: 200, config, report };
}

export function getColabWorkerScriptSource(): string {
  const scriptPath = path.resolve(process.cwd(), "scripts/colab_gpu_worker.py");
  if (fs.existsSync(scriptPath)) {
    return fs.readFileSync(scriptPath, "utf-8");
  }
  return "# scripts/colab_gpu_worker.py bulunamadı";
}

export type ColabWorkerLogEntry = {
  ts: string;
  time: string;
  level: string;
  message: string;
};

export async function fetchColabWorkerLogs(
  workerUrlInput?: string,
  limit = 120,
): Promise<{
  ok: boolean;
  reachable: boolean;
  tunnelUrl?: string | null;
  tunnelStatus?: string | null;
  lastHandshake?: string | null;
  logs: ColabWorkerLogEntry[];
  error?: string;
}> {
  const config = getGpuConfigServer();
  const rawUrl = (workerUrlInput ?? config.workerUrl).trim().replace(/\/+$/, "");
  if (!rawUrl) {
    return {
      ok: false,
      reachable: false,
      logs: [],
      error: "Colab işçi URL adresi henüz tanımlanmadı.",
    };
  }
  validatePublicHttpUrl(rawUrl);

  const token = getRawBridgeToken();
  try {
    const res = await fetch(`${rawUrl}/logs?limit=${Math.min(350, Math.max(10, limit))}`, {
      method: "GET",
      redirect: "manual",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "User-Agent": "TG-NexoRA-TV-Cloud-Bridge/1.0",
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) {
      return {
        ok: false,
        reachable: false,
        logs: [],
        error: `Colab işçisi HTTP ${res.status} döndürdü.`,
      };
    }
    const data: any = await res.json().catch(() => null);
    if (!data?.ok) {
      return {
        ok: false,
        reachable: false,
        logs: [],
        error: "Colab işçisinden geçersiz log yanıtı geldi.",
      };
    }
    return {
      ok: true,
      reachable: true,
      tunnelUrl: data.tunnelUrl || rawUrl,
      tunnelStatus: data.tunnelStatus || "connected",
      lastHandshake: data.lastHandshake || null,
      logs: Array.isArray(data.logs) ? data.logs : [],
    };
  } catch (err) {
    return {
      ok: false,
      reachable: false,
      logs: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function buildReadyColabCellSnippet(panelOrigin: string): Promise<{
  cellCode: string;
  tokenMasked: string;
  callbackUrl: string;
}> {
  const token = await ensureGpuBridgeToken();
  const cleanOrigin = String(panelOrigin || "").trim().replace(/\/+$/, "");
  const isLocalOrigin = /localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(cleanOrigin);
  const callbackUrl = cleanOrigin && !isLocalOrigin ? `${cleanOrigin}/api/public/gpu/colab-register` : "";
  const scriptB64 = Buffer.from(getColabWorkerScriptSource(), "utf-8").toString("base64");

  const lines = [
    "# TG NexoRA TV — Tek Hücre Google Colab NVIDIA GPU Kurulumu",
    "# (Çalışma Zamanı > Çalışma zamanı türünü değiştir > T4 GPU seçip çalıştırın)",
    "!pip install -q fastapi uvicorn",
    "import os, base64",
    `os.environ["PYTHONUNBUFFERED"] = "1"`,
    `os.environ["TG_GPU_BRIDGE_TOKEN"] = ${JSON.stringify(token)}`,
  ];
  if (callbackUrl) {
    lines.push(`os.environ["TG_PANEL_CALLBACK_URL"] = ${JSON.stringify(callbackUrl)}`);
  }
  lines.push(
    `with open("colab_gpu_worker.py", "wb") as _f:`,
    `    _f.write(base64.b64decode(${JSON.stringify(scriptB64)}))`,
    "!python -u colab_gpu_worker.py",
  );

  return {
    cellCode: lines.join("\n"),
    tokenMasked: maskSecretToken(token),
    callbackUrl,
  };
}

