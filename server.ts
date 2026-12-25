import express from "express";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  AI_TASK_ROUTING,
  callNvidiaNimTask,
  fetchLiveNvidiaModels,
  getNvidiaNimRoutingStatus,
  type AiTaskDomain,
} from "./src/lib/nvidia-nim.server.ts";
import { loadStore, saveStore } from "./src/db/native-db.ts";
import {
  authenticateAdminLogin,
  changeAdminCredentials,
  createCaptchaChallenge,
  enableAuthorized2FA,
  extractBearerToken,
  generateAuthorized2FAPreview,
  generateSetupPreview,
  getAdminAuthStatus,
  getClientIp,
  requireAdminMiddleware,
  resetAdminPasswordWithRecovery,
  revokeAdminToken,
  saveVerifiedChannelLogo,
  scanUploadedContent,
  setupAdminCredentials,
} from "./src/lib/admin-security.server.ts";
import {
  getCoreStreamEngine,
  resetCoreStreamEngine,
  type M3uParsedEntry,
} from "./src/core/stream/index.ts";
import {
  clearDlq,
  evaluateQuarantineDecision,
  getProtocolStatus,
  recordQuarantineGuardBlock,
  RedLineId,
  startGracePeriod,
  updateDeployGate,
  validateAndRecordEnvelope,
} from "./src/core/protocol/master-protocol.server.ts";
import { fetchUpstreamWithTlsFallback } from "./src/lib/http-upstream.server.ts";
import { runLinkHealthCheckCore } from "./src/lib/link-health.server.ts";
import {
  isBlockedSensitiveHttpPath,
  safeFetchPublicUrl,
  sanitizeHttpHeaderUrl,
  validatePublicHttpUrl,
} from "./src/lib/url-security.server.ts";
import { closePool, isSqlConfigured } from "./src/db/index.ts";
import { detectGpuAcceleration } from "./src/lib/gpu-accel.server.ts";
import {
  deleteStreamsFromSql,
  hydrateKvFromSql,
  hydrateStreamsFromSql,
  listRecentAgentRuns,
  listSqlUsersAndRoles,
  setKvSetting,
  setSqlMemberRole,
  upsertStreamToSql,
  upsertStreamsBatchToSql,
} from "./src/lib/cloudsql-sync.server.ts";
import {
  applyPackageUpdatesToCustomers,
  checkCustomerLoginLockout,
  clearCustomerLoginFailures,
  createCustomer,
  deleteCustomer,
  deletePackage,
  ensureDefaultPackages,
  ensureOwnerUnlimitedCustomer,
  expireCustomerNow,
  extendCustomerSubscription,
  getCustomerGateConfig,
  isCategoryAllowedForCustomer,
  isFeatureAllowedForCustomer,
  isStreamAllowedForCustomer,
  issueCustomerSessionById,
  listCustomers,
  loginCustomer,
  logoutCustomerToken,
  recordFailedCustomerLogin,
  sanitizeCustomerForClient,
  savePackage,
  setCustomerGateConfig,
  updateCustomer,
  verifyCustomerToken,
} from "./src/lib/customers.server.ts";
import { extractStrictYouTubeId, resolveYouTubePlayback } from "./src/lib/youtube-resolver.server.ts";
import {
  getPublicShowcasePayload,
  getReleaseDistributionConfig,
  resolveVerifiedGithubAsset,
  saveReleaseDistributionConfig,
  validateSafeExternalHttpsUrl,
} from "./src/lib/releases.server.ts";
import {
  buildPlatformDownloadBundle,
  type DownloadablePlatformId,
} from "./src/lib/package-builder.server.ts";
import { classify } from "./src/lib/media-classifier.ts";
import { normalizeCatalogAndRepairs } from "./src/lib/catalog-repair.server.ts";
import {
  buildReadyColabCellSnippet,
  checkColabConnection,
  detectColabGpuAndNvenc,
  dispatchGpuBatchJob,
  ensureGpuBridgeToken,
  fetchColabWorkerLogs,
  getColabWorkerScriptSource,
  getPublicGpuCenterState,
  GPU_ERROR_MESSAGES,
  registerColabWorkerFromHandshake,
  rotateGpuBridgeToken,
  revokeGpuBridgeToken,
  saveGpuConfigServer,
} from "./src/lib/colab-gpu.server.ts";
import {
  isStreamPermanentlyDeleted,
  recordDeletedStreams,
  unblockRestoredStream,
} from "./src/lib/deleted-blocklist.server.ts";
import {
  fetchGithubWorkflowRuns,
  getGithubAutomationStatus,
  pushWorkspaceToGithub,
  queueAutoGithubSync,
  readBuildWorkflowYaml,
  saveGithubAutomationSettings,
} from "./src/lib/github-sync.server.ts";
import { Readable } from "node:stream";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SENSITIVE_SETTING_KEYS = new Set([
  "admin_credentials",
  "session_signing_key",
  "core_stream_engine_api_key",
  "colab_gpu_bridge_token",
  "colab_gpu_config",
  "colab_gpu_last_report",
  "colab_gpu_jobs",
  "deleted_stream_blocklist",
  "github_sync_config",
  "github_sync_token",
  "release_distribution_config",
  "customers_fallback",
  "customer_sessions_fallback",
  "customer_packages_fallback",
  "customer_gate_config",
]);

function sanitizePublicSettings(settings: any[] | undefined): any[] {
  if (!Array.isArray(settings)) return [];
  return settings.filter((s) => s && !SENSITIVE_SETTING_KEYS.has(String(s.key || "")));
}

function sendJsonGzip(req: express.Request, res: express.Response, data: unknown, cacheHeader?: string) {
  const json = JSON.stringify(data);
  if (cacheHeader) res.setHeader("Cache-Control", cacheHeader);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const enc = String(req.headers["accept-encoding"] || "");
  if (enc.includes("gzip") && json.length > 2048) {
    const gz = zlib.gzipSync(json);
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    return res.send(gz);
  }
  return res.send(json);
}

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  const httpServer = http.createServer(app);
  // Align timeouts above Cloud Run GFE / Envoy 60s idle window to avoid intermittent 502s
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 300_000;

  const PORT = Number(process.env.PORT) || 3000;
  const HOST = process.env.HOSTNAME || "0.0.0.0";
  const gpuStatus = detectGpuAcceleration();

  let warmupDone = false;
  let warmupPromise: Promise<void> | null = null;
  const ensureWarmedUp = () => {
    if (warmupDone) return Promise.resolve();
    if (!warmupPromise) {
      warmupPromise = (async () => {
        const initialStore = loadStore();
        if (!initialStore.scraper_seeds || initialStore.scraper_seeds.length === 0) {
          initialStore.scraper_seeds = [
            { id: "seed-tr-1", url: "https://raw.githubusercontent.com/iptv-org/iptv/master/streams/tr.m3u", hint: "iptv-org TR canlı", force_category: "Live TV", priority: 95, disabled: false, created_at: new Date().toISOString() },
            { id: "seed-tr-2", url: "https://raw.githubusercontent.com/iptv-org/iptv/master/streams/tr_kablo.m3u", hint: "iptv-org TR Kablo", force_category: "Live TV", priority: 90, disabled: false, created_at: new Date().toISOString() },
            { id: "seed-tr-3", url: "https://iptv-org.github.io/iptv/countries/tr.m3u", hint: "iptv-org TR mirror", force_category: "Live TV", priority: 85, disabled: false, created_at: new Date().toISOString() },
            { id: "seed-tr-4", url: "https://iptv-org.github.io/iptv/languages/tur.m3u", hint: "Türkçe dil filtresi", force_category: "Live TV", priority: 80, disabled: false, created_at: new Date().toISOString() },
            { id: "seed-tr-5", url: "https://iptv-org.github.io/iptv/categories/news.m3u", hint: "Haber kanalları", force_category: "Live TV", priority: 60, disabled: false, created_at: new Date().toISOString() },
            { id: "seed-tr-6", url: "https://iptv-org.github.io/iptv/categories/movies.m3u", hint: "Film kanalları", force_category: "Movies", priority: 60, disabled: false, created_at: new Date().toISOString() },
            { id: "seed-tr-7", url: "https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/TR?hidebroken=true&order=clickcount&reverse=true&limit=400", hint: "Türk radyoları (Radio Browser)", force_category: "Radio", priority: 88, disabled: false, created_at: new Date().toISOString() },
            { id: "seed-tr-8", url: "https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8", hint: "Free-TV genel", force_category: "Live TV", priority: 40, disabled: false, created_at: new Date().toISOString() },
          ];
          saveStore(initialStore);
        }
        const sqlHydration = await hydrateStreamsFromSql().catch((err) => {
          console.warn("[TG NexoRA TV] Stream hydration warning:", err?.message || err);
          return { ok: false, sqlCount: 0, mergedCount: 0, restoredCount: 0 };
        });
        await Promise.allSettled([
          hydrateKvFromSql(),
          ensureDefaultPackages(),
          ensureOwnerUnlimitedCustomer(),
        ]);
        await normalizeCatalogAndRepairs(isSqlConfigured()).catch((err) =>
          console.warn("[TG NexoRA TV] Catalog repair warning:", err?.message || err),
        );
        try {
          const { getAllTGTVCurrentData } = await import("./src/lib/tgtv-schedule.server.ts");
          getAllTGTVCurrentData();
        } catch (err) {
          console.warn("[TG NexoRA TV] TG TV schedule warmup warning:", (err as Error)?.message || err);
        }
        invalidateBootstrapCache();
        await getCoreStreamEngine().catch((err) =>
          console.warn("[TG NexoRA TV] Core Stream Engine init warning:", (err as Error)?.message || err),
        );
        warmupDone = true;
        const warmedStore = loadStore(true);
        console.log(
          `[TG NexoRA TV] Warmup complete (${warmedStore.user_streams?.length || 0} streams, restoredFromSql=${sqlHydration.restoredCount}, GPU=${gpuStatus.accelerator}, region=${gpuStatus.region}).`,
        );
      })().catch((err) => {
        warmupDone = true;
        console.warn("[TG NexoRA TV] Non-fatal warmup warning:", err?.message || err);
      });
    }
    return warmupPromise;
  };

  let proxyRequestsCount = 0;
  let proxyBytesCount = 0;

  // Ultra-fast Cloud Run Startup & Liveness Health Probes (<1ms, zero DB blocking)
  app.get("/healthz", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      ok: true,
      service: "TG NexoRA TV",
      ready: true,
      warmedUp: warmupDone,
      uptimeSec: Math.round(process.uptime()),
      sqlConfigured: isSqlConfigured(),
      gpu: gpuStatus,
    });
  });

  app.get("/readyz", async (_req, res) => {
    await ensureWarmedUp();
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ ok: true, service: "TG NexoRA TV", warmedUp: warmupDone });
  });

  const largeJsonParser = express.json({ limit: "64mb" });
  const standardJsonParser = express.json({ limit: "2mb" });
  const LARGE_UPLOAD_PATHS = new Set([
    "/api/admin/backup/import",
    "/api/import-m3u",
    "/api/admin/channels/logo-upload",
  ]);
  app.use((req, res, next) => {
    if (LARGE_UPLOAD_PATHS.has(req.path)) return largeJsonParser(req, res, next);
    return standardJsonParser(req, res, next);
  });

  // Ensure store/SQL warmup finishes before serving protected or catalog APIs
  app.use("/api", async (_req, _res, next) => {
    if (!warmupDone) {
      await ensureWarmedUp();
    }
    next();
  });

  // Hardened HTTP response headers & explicit CORS allowlist (direct admin URL https://tgnexoratv.ai.studio/admin + local dev)
  const ALLOWED_ADMIN_ORIGINS = new Set([
    "https://tgnexoratv.ai.studio",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ]);
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (isHttpsRequest(req)) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }

    const origin = req.headers.origin;
    const hostHeader = req.headers["x-forwarded-host"] || req.headers.host;
    if (origin) {
      let originHostMatches = false;
      try {
        originHostMatches = Boolean(hostHeader && new URL(origin).host === String(hostHeader).split(",")[0].trim());
      } catch {
        originHostMatches = false;
      }
      if (ALLOWED_ADMIN_ORIGINS.has(origin) || originHostMatches) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Customer-Token, X-Requested-With");
      }
      if (req.method === "OPTIONS" && !req.originalUrl.startsWith("/api/public/stream-proxy")) {
        return res.status(204).end();
      }
    }
    next();
  });

  // Static assets with strong immutable-friendly cache (public/ first for runtime uploads, dist/ fallback in slim prod containers)
  app.use("/assets", express.static(path.resolve(__dirname, "public/assets"), { maxAge: "7d" }));
  app.use("/assets", express.static(path.resolve(__dirname, "dist/assets"), { maxAge: "7d" }));
  app.use("/public", express.static(path.resolve(__dirname, "public"), { maxAge: "7d" }));
  app.use("/public", express.static(path.resolve(__dirname, "dist"), { maxAge: "7d" }));

  // Stream proxy CORS headers
  const CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, Content-Type, Accept, Authorization",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type",
    "Access-Control-Max-Age": "86400",
  };

  // Bootstrap cache for ultra-fast public load
  let bootstrapCache: { payload: unknown; gzipBuf: Buffer; builtAt: number } | null = null;
  const invalidateBootstrapCache = () => {
    bootstrapCache = null;
  };

  const CUSTOMER_COOKIE_NAME = "tg_customer_session";

  function parseCookieMap(req: express.Request): Map<string, string> {
    const out = new Map<string, string>();
    const raw = req.headers.cookie;
    if (!raw || typeof raw !== "string") return out;
    for (const part of raw.split(";")) {
      const eqIdx = part.indexOf("=");
      if (eqIdx <= 0) continue;
      const k = part.slice(0, eqIdx).trim();
      const v = part.slice(eqIdx + 1).trim();
      if (!k) continue;
      try {
        out.set(k, decodeURIComponent(v));
      } catch {
        out.set(k, v);
      }
    }
    return out;
  }

  function extractCustomerToken(req: express.Request): string | null {
    const headerTok = req.headers["x-customer-token"];
    if (typeof headerTok === "string" && headerTok.trim()) {
      return headerTok.trim();
    }
    const bearer = extractBearerToken(req);
    if (bearer && bearer.startsWith("nxc_")) {
      return bearer;
    }
    const cookieTok = parseCookieMap(req).get(CUSTOMER_COOKIE_NAME);
    return cookieTok && cookieTok.trim() ? cookieTok.trim() : null;
  }

  function isHttpsRequest(req: express.Request): boolean {
    if (req.secure) return true;
    const fwdProto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
    return fwdProto.split(",").some((p) => p.trim() === "https");
  }

  function setCustomerSessionCookie(
    req: express.Request,
    res: express.Response,
    token: string,
    expiresAtIso: string,
  ): void {
    const expMs = new Date(expiresAtIso).getTime();
    const diffSec = Number.isFinite(expMs) ? Math.floor((expMs - Date.now()) / 1000) : 30 * 86400;
    const maxAgeSec = Math.max(60, Math.min(30 * 86400, diffSec));
    const parts = [
      `${CUSTOMER_COOKIE_NAME}=${encodeURIComponent(token)}`,
      "Path=/",
      `Max-Age=${maxAgeSec}`,
      "HttpOnly",
    ];
    if (isHttpsRequest(req)) {
      parts.push("Secure", "SameSite=None", "Partitioned");
    } else {
      parts.push("SameSite=Lax");
    }
    res.setHeader("Set-Cookie", parts.join("; "));
  }

  function clearCustomerSessionCookie(req: express.Request, res: express.Response): void {
    const parts = [`${CUSTOMER_COOKIE_NAME}=`, "Path=/", "Max-Age=0", "HttpOnly"];
    if (isHttpsRequest(req)) {
      parts.push("Secure", "SameSite=None", "Partitioned");
    } else {
      parts.push("SameSite=Lax");
    }
    res.setHeader("Set-Cookie", parts.join("; "));
  }

  function verifySameOriginMutation(req: express.Request): boolean {
    if (
      req.headers["x-requested-with"] ||
      req.headers["x-customer-token"] ||
      req.headers.authorization
    ) {
      const origin = req.headers.origin;
      if (!origin) return true;
      const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "")
        .split(",")[0]
        .trim();
      try {
        return ALLOWED_ADMIN_ORIGINS.has(origin) || (Boolean(hostHeader) && new URL(origin).host === hostHeader);
      } catch {
        return false;
      }
    }
    const sourceOrigin = req.headers.origin || req.headers.referer;
    if (!sourceOrigin) {
      // Block cross-site cookie-carrying form posts that lack explicit Origin/Referer/custom header
      return !req.headers.cookie;
    }
    const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "")
      .split(",")[0]
      .trim();
    try {
      const parsed = new URL(sourceOrigin);
      return ALLOWED_ADMIN_ORIGINS.has(parsed.origin) || (Boolean(hostHeader) && parsed.host === hostHeader);
    } catch {
      return false;
    }
  }

  const ipRateBuckets = new Map<string, { count: number; resetAt: number }>();
  function checkIpRateLimit(
    scope: string,
    ip: string,
    maxRequests: number,
    windowMs: number,
  ): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    if (ipRateBuckets.size > 2000) {
      for (const [k, rec] of ipRateBuckets) {
        if (rec.resetAt <= now) ipRateBuckets.delete(k);
      }
    }
    const key = `${scope}:${ip}`;
    const existing = ipRateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      ipRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }
    existing.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  }

  // Zero-downtime readiness & version endpoints for CI/CD and load-balancer probes
  app.get("/api/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const ready = Boolean(warmupDone);
    res.status(ready ? 200 : 503).json({
      ok: ready,
      status: ready ? "healthy" : "warming_up",
      ready,
      engineVersion: "Stream-Core-Engine-v2",
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/version", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=60");
    let appVersion = process.env.APP_VERSION || "1.0.0";
    let engineCommit = "unknown";
    let engineSyncedAt: string | null = null;
    try {
      const pkgPath = path.resolve(process.cwd(), "package.json");
      if (!process.env.APP_VERSION && fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
        if (pkg?.version) appVersion = String(pkg.version);
      }
      const upPath = path.resolve(process.cwd(), "src/core/stream/UPSTREAM_VERSION.json");
      if (fs.existsSync(upPath)) {
        const up = JSON.parse(fs.readFileSync(upPath, "utf8"));
        if (up?.shortCommit) engineCommit = String(up.shortCommit);
        if (up?.syncedAt) engineSyncedAt = String(up.syncedAt);
      }
    } catch {
      // keep fallback version
    }
    res.json({
      ok: true,
      app: "TG TV Nexora",
      version: appVersion,
      engineVersion: "Stream-Core-Engine-v2",
      engineCommit,
      engineSyncedAt,
      commitSha: process.env.COMMIT_SHA || process.env.GITHUB_SHA || "local",
    });
  });

  // Public Lightweight Bootstrap API (active catalog only, honors customer subscription & gate mode)
  app.get("/api/db/bootstrap", async (req, res) => {
    const custToken = extractCustomerToken(req);
    const gateConfig = await getCustomerGateConfig().catch(() => ({
      gateEnabled: false,
      contactMessage: "",
    }));
    const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
    const custCheck = custToken ? await verifyCustomerToken(custToken) : null;

    if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({
        gateRequired: true,
        expired: Boolean(custCheck?.expired),
        user_streams: [],
        home_rows: [],
        home_row_items: [],
        layout_sections: [],
        tg_tv_schedule: [],
        app_settings: [],
      });
    }

    const now = Date.now();
    if (!bootstrapCache || now - bootstrapCache.builtAt > 15_000) {
      const store = loadStore();
      const activeStreams = (store.user_streams || []).filter((s: any) => s.is_active !== false && !s.deleted_at);
      const payload = {
        user_streams: activeStreams,
        home_rows: store.home_rows || [],
        home_row_items: store.home_row_items || [],
        layout_sections: store.layout_sections || [],
        tg_tv_schedule: store.tg_tv_schedule || [],
        app_settings: sanitizePublicSettings(store.app_settings),
      };
      const json = JSON.stringify(payload);
      bootstrapCache = {
        payload,
        gzipBuf: zlib.gzipSync(json),
        builtAt: now,
      };
    }

    // If a customer session is active, filter streams, home rows & TG TV schedule by their package entitlements
    if (custCheck?.valid && custCheck.customer) {
      const cust = custCheck.customer;
      const fullPayload = bootstrapCache.payload as any;
      const filteredStreams = (fullPayload.user_streams || []).filter((s: any) =>
        isStreamAllowedForCustomer(s, cust),
      );
      const allowedIds = new Set(filteredStreams.map((s: any) => s.id));
      const filteredRowItems = (fullPayload.home_row_items || []).filter((l: any) =>
        allowedIds.has(l.stream_id),
      );
      const filteredHomeRows = (fullPayload.home_rows || []).filter((r: any) => {
        if (r?.rule?.category && !isCategoryAllowedForCustomer(cust, r.rule.category)) {
          return false;
        }
        if (Array.isArray(r?.rule?.categories) && r.rule.categories.length > 0) {
          const anyAllowed = r.rule.categories.some((c: string) => isCategoryAllowedForCustomer(cust, c));
          if (!anyAllowed) return false;
        }
        if (r?.rule?.is_foreign === true && !isFeatureAllowedForCustomer(cust, "foreign-channels")) {
          return false;
        }
        if (r?.mode === "manual") {
          return filteredRowItems.some((l: any) => l.row_id === r.id);
        }
        return true;
      });
      const tgSchedule = isFeatureAllowedForCustomer(cust, "tgtv")
        ? fullPayload.tg_tv_schedule || []
        : [];
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Vary", "Accept-Encoding, Authorization, X-Customer-Token, Cookie");
      return sendJsonGzip(req, res, {
        ...fullPayload,
        user_streams: filteredStreams,
        home_rows: filteredHomeRows,
        home_row_items: filteredRowItems,
        tg_tv_schedule: tgSchedule,
        customer: sanitizeCustomerForClient(cust),
      });
    }

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=45");
    res.setHeader("Vary", "Accept-Encoding, Authorization, X-Customer-Token, Cookie");
    const enc = String(req.headers["accept-encoding"] || "");
    if (enc.includes("gzip")) {
      res.setHeader("Content-Encoding", "gzip");
      return res.send(bootstrapCache.gzipBuf);
    }
    return res.json(bootstrapCache.payload);
  });

  // Protected Full Database API (Admin only, secrets stripped)
  app.get("/api/db/data", requireAdminMiddleware, (req, res) => {
    const store = loadStore(true);
    const sanitized = {
      ...store,
      app_settings: sanitizePublicSettings(store.app_settings),
    };
    return sendJsonGzip(req, res, sanitized, "no-store");
  });

  // Admin Auth API
  app.get("/api/admin/auth/status", (_req, res) => {
    res.json(getAdminAuthStatus());
  });

  app.get("/api/admin/auth/captcha", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(createCaptchaChallenge());
  });

  app.post("/api/admin/auth/setup/preview", async (req, res) => {
    try {
      const { username } = req.body || {};
      const preview = await generateSetupPreview(String(username || "admin"));
      res.setHeader("Cache-Control", "no-store");
      res.json({ ok: true, ...preview });
    } catch (e: any) {
      res.status(403).json({ ok: false, error: e?.message || "Kurulum önizlemesi reddedildi." });
    }
  });

  app.post("/api/admin/auth/setup", async (req, res) => {
    try {
      const { username, password, totpSecret, totpCode } = req.body || {};
      const result = setupAdminCredentials({ username, password, totpSecret, totpCode });
      const { logAudit } = await import("./src/lib/audit.server.ts");
      await logAudit({
        action: "auth.setup",
        source: "security",
        level: "success",
        actorLabel: result.username,
        message: `İlk yönetici hesabı ve 2FA TOTP güvenlik anahtarı oluşturuldu (${result.username}).`,
      });
      res.json(result);
    } catch (e: any) {
      res.status(e?.status || 400).json({ ok: false, error: e?.message || "Kurulum tamamlanamadı." });
    }
  });

  app.post("/api/admin/auth/login", async (req, res) => {
    try {
      const ip = getClientIp(req);
      const { username, password, totpCode, captchaToken, captchaAnswer } = req.body || {};
      const result = await authenticateAdminLogin({
        ip,
        username: String(username || ""),
        password: String(password || ""),
        totpCode: totpCode ? String(totpCode) : "",
        captchaToken: String(captchaToken || ""),
        captchaAnswer: String(captchaAnswer || ""),
      });
      if (!result.ok) {
        if (result.retryAfterSec) {
          res.setHeader("Retry-After", String(result.retryAfterSec));
        }
        return res.status(result.status).json(result);
      }
      res.setHeader("Cache-Control", "no-store");
      return res.json(result);
    } catch (e: any) {
      return res.status(500).json({ ok: false, error: e?.message || "Giriş doğrulama hatası." });
    }
  });

  app.post("/api/admin/auth/logout", requireAdminMiddleware, async (req, res) => {
    const token = extractBearerToken(req);
    const revoked = revokeAdminToken(token);
    const { logAudit } = await import("./src/lib/audit.server.ts");
    await logAudit({
      action: "auth.logout",
      source: "security",
      level: "info",
      actorLabel: revoked?.username || "admin",
      message: `Yönetici oturumu kapatıldı (${revoked?.username || "admin"}).`,
    });
    res.json({ ok: true });
  });

  app.post("/api/admin/auth/change-password", requireAdminMiddleware, async (req, res) => {
    try {
      const { currentPassword, newUsername, newPassword } = req.body || {};
      const actor = (req as any).adminUser?.username || "admin";
      const result = await changeAdminCredentials({
        currentPassword: String(currentPassword || ""),
        newUsername: newUsername ? String(newUsername) : undefined,
        newPassword: String(newPassword || ""),
        actorUsername: actor,
      });
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || "Şifre güncellenemedi." });
    }
  });

  app.post("/api/admin/auth/recovery-reset", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const { username, recoveryCode, newPassword } = req.body || {};
      const result = await resetAdminPasswordWithRecovery({
        username: String(username || ""),
        recoveryCode: String(recoveryCode || ""),
        newPassword: String(newPassword || ""),
        ip: getClientIp(req),
      });
      res.json(result);
    } catch (e: any) {
      const msg = e?.message || "Kurtarma kodu ile şifre yenilenemedi.";
      const status = msg.includes("Çok fazla") ? 429 : 400;
      res.status(status).json({ ok: false, error: msg });
    }
  });

  app.post("/api/admin/auth/2fa/preview", requireAdminMiddleware, async (req, res) => {
    try {
      const actor = (req as any).adminUser?.username || "admin";
      const preview = await generateAuthorized2FAPreview(actor);
      res.setHeader("Cache-Control", "no-store");
      res.json({ ok: true, ...preview });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || "2FA QR oluşturulamadı." });
    }
  });

  app.post("/api/admin/auth/2fa/enable", requireAdminMiddleware, async (req, res) => {
    try {
      const actor = (req as any).adminUser?.username || "admin";
      const { totpSecret, totpCode } = req.body || {};
      const result = await enableAuthorized2FA({
        username: actor,
        totpSecret: String(totpSecret || ""),
        totpCode: String(totpCode || ""),
      });
      res.setHeader("Cache-Control", "no-store");
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || "2FA etkinleştirilemedi." });
    }
  });

  // Admin Overview, Logo Manager, Link Inspector & EPG Editor APIs
  const importM3uViaCoreEngine = async (opts: {
    content: string;
    autoActivate?: boolean;
    forceCategory?: string;
  }) => {
    const engine = await getCoreStreamEngine();
    const parsed = engine.parseM3u(opts.content);
    const store = loadStore(true);
    const list = Array.isArray(store.user_streams) ? store.user_streams : [];
    const byUrl = new Map<string, any>(list.map((s: any) => [String(s.source_url || "").trim(), s]));
    const now = new Date().toISOString();
    let added = 0;
    let updated = 0;
    let activated = 0;
    const touched: any[] = [];
    const errors: Array<{ reason: string }> = [];

    for (const entry of parsed.entries as M3uParsedEntry[]) {
      const urlKey = String(entry.url || "").trim();
      if (!urlKey) {
        errors.push({ reason: "Boş yayın URL'si atlandı." });
        continue;
      }
      try {
        validatePublicHttpUrl(urlKey);
      } catch (err: any) {
        errors.push({ reason: err?.message || "Geçersiz URL." });
        continue;
      }
      const existing = byUrl.get(urlKey);
      if (
        !existing &&
        isStreamPermanentlyDeleted({
          title: entry.title,
          source_url: urlKey,
          category: opts.forceCategory || entry.category,
        })
      ) {
        continue;
      }
      const classified = classify(entry.title, urlKey, entry.groupTitle);
      const cat =
        opts.forceCategory ||
        (entry.seriesMeta ? "Series" : entry.category || classified.category || "Live TV");
      const subCat =
        cat === "Movies" ? "Sinema" : cat === "Series" ? "Dizi" : classified.subCategory || null;
      const shouldActivate = opts.autoActivate !== false;

      if (!existing) {
        const rec: any = {
          id: `core-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: entry.title,
          normalized_title: entry.title.toLowerCase(),
          source_url: urlKey,
          category: cat,
          sub_category: subCat,
          channel_group: entry.groupTitle || (cat === "Movies" ? "Filmler" : cat === "Series" ? "Diziler" : "Ulusal"),
          country: entry.country || classified.country || "Türkiye",
          is_foreign: classified.isForeign ?? false,
          logo_url: entry.logoUrl || null,
          poster_url: entry.logoUrl || null,
          stream_type: urlKey.toLowerCase().includes(".mp4") ? "mp4" : "hls",
          is_active: shouldActivate,
          status: shouldActivate ? "active" : "unknown",
          failure_count: 0,
          series_title: entry.seriesMeta?.seriesTitle ?? null,
          season: entry.seriesMeta?.season ?? null,
          episode: entry.seriesMeta?.episode ?? null,
          created_at: now,
          updated_at: now,
        };
        list.unshift(rec);
        byUrl.set(urlKey, rec);
        touched.push(rec);
        added++;
        if (shouldActivate) activated++;
      } else {
        const wasInactive = existing.is_active === false || existing.status !== "active" || Boolean(existing.deleted_at);
        if (entry.logoUrl && !existing.logo_url) {
          existing.logo_url = entry.logoUrl;
          existing.poster_url = entry.logoUrl;
        }
        if (opts.forceCategory) existing.category = opts.forceCategory;
        if (shouldActivate && wasInactive) {
          existing.is_active = true;
          existing.status = "active";
          existing.deleted_at = null;
          existing.quarantine_reason = null;
          existing.failure_count = 0;
          activated++;
        }
        existing.updated_at = now;
        touched.push(existing);
        updated++;
      }
    }

    if (touched.length > 0) {
      store.user_streams = list;
      saveStore(store);
      await upsertStreamsBatchToSql(touched.slice(0, 500)).catch(() => 0);
    }

    const count = added + updated;
    return {
      ok: count > 0 || parsed.accepted === 0,
      count,
      added,
      updated,
      activated,
      rejected: parsed.rejected,
      failed: errors.length,
      errors,
      summary: `${count} adet medya içeriği aktarıldı (${added} yeni, ${updated} güncellendi, ${activated} aktifleştirildi).`,
    };
  };

  app.get("/api/admin/overview", requireAdminMiddleware, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const store = loadStore();
      const all = (store.user_streams || []).filter((s: any) => !s.deleted_at);
      const active = all.filter((s: any) => s.is_active !== false);
      const inactive = all.filter((s: any) => s.is_active === false);
      const byCategory: Record<string, number> = {};
      for (const s of active) {
        const k = s.category || "Live TV";
        byCategory[k] = (byCategory[k] || 0) + 1;
      }
      const engine = await getCoreStreamEngine();
      const engineStatus = await engine.getEngineStatus();
      const overview = {
        totalActive: active.length,
        totalQuarantined: inactive.length,
        totalStreams: all.length,
        byCategory,
        missingLogoCount: active.filter((s: any) => !s.logo_url && !s.poster_url).length,
        engineStatus,
      };
      const [custList, pkgList] = await Promise.all([
        listCustomers().catch(() => []),
        ensureDefaultPackages().catch(() => []),
      ]);
      const activeCustomers = custList.filter(
        (c) => c.status === "active" && (c.isUnlimited || !c.isExpiredNow),
      ).length;
      const expiredCustomers = custList.filter(
        (c) => !c.isUnlimited && (c.status === "expired" || c.isExpiredNow),
      ).length;
      const activePackages = pkgList.filter((p) => p.isActive !== false).length;
      res.json({
        ok: true,
        ...overview,
        customerStats: {
          totalCustomers: custList.length,
          activeCustomers,
          expiredCustomers,
          totalPackages: pkgList.length,
          activePackages,
        },
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Özet hesaplanamadı." });
    }
  });

  app.post("/api/admin/channels/logo-upload", requireAdminMiddleware, async (req, res) => {
    try {
      const { filename, dataBase64, streamId, slug } = req.body || {};
      if (!filename || !dataBase64) {
        return res.status(400).json({ ok: false, error: "filename ve dataBase64 zorunludur." });
      }
      const saved = saveVerifiedChannelLogo({
        filename: String(filename),
        dataBase64: String(dataBase64),
        slug: String(slug || streamId || "channel"),
      });

      if (streamId) {
        const store = loadStore(true);
        const row = (store.user_streams || []).find((s: any) => s.id === streamId);
        if (row) {
          row.logo_url = saved.publicPath;
          row.poster_url = saved.publicPath;
          row.updated_at = new Date().toISOString();
          saveStore(store);
          invalidateBootstrapCache();
        }
      }

      const { logAudit } = await import("./src/lib/audit.server.ts");
      await logAudit({
        action: "channels.logo_upload",
        source: "admin",
        level: "success",
        actorLabel: (req as any).adminUser?.username || "admin",
        entity: "user_streams",
        entityId: streamId || undefined,
        message: `Doğrulanmış kanal logosu yüklendi: ${saved.publicPath} (${saved.bytes} B)`,
      });

      res.json({ ok: true, ...saved });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || "Logo yüklenemedi." });
    }
  });

  app.post("/api/admin/channels/suggest-logos", requireAdminMiddleware, (req, res) => {
    try {
      const limit = Math.min(200, Math.max(10, Number(req.body?.limit) || 100));
      const store = loadStore();
      const suggestions = (store.user_streams || [])
        .filter((s: any) => !s.deleted_at && !s.logo_url && !s.poster_url)
        .slice(0, limit)
        .map((s: any) => ({ id: s.id, title: s.title, category: s.category, suggestedLogoUrl: null }));
      res.json({ ok: true, suggestions, total: suggestions.length });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Logo taraması başarısız." });
    }
  });

  app.post("/api/admin/channels/apply-logos", requireAdminMiddleware, async (req, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      if (items.length === 0) {
        return res.status(400).json({ ok: false, error: "Onaylanacak logo listesi boş." });
      }
      const store = loadStore(true);
      let applied = 0;
      const now = new Date().toISOString();
      for (const it of items) {
        if (!it?.id || !it?.logoUrl) continue;
        const row = (store.user_streams || []).find((s: any) => s.id === it.id);
        if (row) {
          row.logo_url = String(it.logoUrl);
          row.poster_url = String(it.logoUrl);
          row.updated_at = now;
          applied++;
        }
      }
      if (applied > 0) saveStore(store);
      invalidateBootstrapCache();
      res.json({ ok: true, applied });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Logolar uygulanamadı." });
    }
  });

  app.post("/api/admin/link-inspector/scan", requireAdminMiddleware, async (req, res) => {
    try {
      const limit = Math.min(120, Math.max(5, Number(req.body?.limit) || 40));
      const result = await runLinkHealthCheckCore({ limit, olderThanMinutes: 0 });
      invalidateBootstrapCache();
      res.json({ ok: true, ...result });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Link taraması hatası." });
    }
  });

  app.get("/api/admin/epg", requireAdminMiddleware, async (_req, res) => {
    try {
      const store = loadStore();
      const { TG_CHANNELS } = await import("./src/lib/tg-tv-channels.ts");
      const { getLiveEpgScheduleData } = await import("./src/lib/epg.server.ts");
      const liveEpg = await getLiveEpgScheduleData(false).catch(() => ({
        channels: [],
        syncedAt: new Date().toISOString(),
        timezone: "Europe/Istanbul",
      }));
      const liveTvChannels = (store.user_streams || [])
        .filter((s: any) => !s.deleted_at && s.is_active !== false && s.category === "Live TV")
        .slice(0, 200)
        .map((s: any) => ({
          id: s.id,
          title: s.title,
          subCategory: s.sub_category || "Ulusal",
          logoUrl: s.logo_url || s.poster_url || null,
          sourceUrl: s.source_url,
          description: s.description || "",
        }));

      res.json({
        ok: true,
        tgTvChannels: TG_CHANNELS,
        tgTvSchedule: store.tg_tv_schedule || [],
        liveTvChannels,
        epgChannels: liveEpg.channels,
        syncedAt: liveEpg.syncedAt,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "EPG verisi okunamadı." });
    }
  });

  app.post("/api/admin/epg/update", requireAdminMiddleware, async (req, res) => {
    try {
      const { kind, id, channelId, title, description, startTime, endTime } = req.body || {};
      const store = loadStore(true);
      const now = new Date().toISOString();

      if (kind === "tgtv") {
        if (!Array.isArray(store.tg_tv_schedule)) store.tg_tv_schedule = [];
        const cleanTitle = String(title || "").trim();
        if (!cleanTitle) return res.status(400).json({ ok: false, error: "Program başlığı boş olamaz." });

        const existingIdx = id
          ? store.tg_tv_schedule.findIndex((s: any) => s.id === id)
          : -1;
        if (existingIdx >= 0) {
          store.tg_tv_schedule[existingIdx] = {
            ...store.tg_tv_schedule[existingIdx],
            title: cleanTitle,
            description: description ? String(description).trim() : store.tg_tv_schedule[existingIdx].description,
            start_time: startTime || store.tg_tv_schedule[existingIdx].start_time,
            end_time: endTime || store.tg_tv_schedule[existingIdx].end_time,
            updated_at: now,
          };
        } else {
          store.tg_tv_schedule.unshift({
            id: `tgtv-slot-${Date.now()}`,
            channel_id: channelId || "tgtv-hd",
            title: cleanTitle,
            description: description ? String(description).trim() : "Özel Yayın Akışı",
            start_time: startTime || now,
            end_time: endTime || new Date(Date.now() + 3600_000).toISOString(),
            updated_at: now,
          });
        }
        saveStore(store);
        invalidateBootstrapCache();
        return res.json({ ok: true, kind: "tgtv" });
      }

      if (kind === "livetv") {
        const stream = (store.user_streams || []).find((s: any) => s.id === id);
        if (!stream) return res.status(404).json({ ok: false, error: "Kanal bulunamadı." });
        if (title) stream.title = String(title).trim();
        if (description !== undefined) stream.description = String(description).trim();
        stream.updated_at = now;
        saveStore(store);
        invalidateBootstrapCache();
        return res.json({ ok: true, kind: "livetv" });
      }

      return res.status(400).json({ ok: false, error: "Geçersiz EPG güncelleme türü." });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "EPG güncellenemedi." });
    }
  });

  app.post("/api/admin/agents/run", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runAgentCycle({ maxItems: 25 });
      invalidateBootstrapCache();
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Ajan çalıştırılamadı." });
    }
  });

  app.get("/api/admin/ai/routing", requireAdminMiddleware, async (_req, res) => {
    const status = getNvidiaNimRoutingStatus();
    if (status.nvidiaConfigured) {
      try {
        const liveModels = await fetchLiveNvidiaModels(false);
        return res.json({
          ...status,
          liveCatalogSynced: liveModels.length > 0,
          liveCatalogCount: liveModels.length,
        });
      } catch {
        // Return static catalog status if live lookup fails
      }
    }
    res.json(status);
  });

  app.get("/api/ai/status", (_req, res) => {
    const s = getNvidiaNimRoutingStatus();
    res.json({
      ok: true,
      provider: s.provider,
      activeGateway: s.activeGateway,
      nvidiaConfigured: s.nvidiaConfigured,
      keyCooldownActive: s.keyCooldownActive,
      catalogCount: s.catalogCount,
      taskCount: s.taskDistribution.length,
    });
  });

  app.post("/api/admin/ai/test", requireAdminMiddleware, async (req, res) => {
    const status = getNvidiaNimRoutingStatus();
    if (!status.nvidiaConfigured) {
      return res.json({
        ok: false,
        nvidiaConfigured: false,
        error: "NVIDIA_API_KEY sunucu ortamında tanımlı değil.",
        testedCount: 0,
        workingCount: 0,
        results: [],
        testedAt: new Date().toISOString(),
      });
    }

    const reqTask = typeof req.body?.task === "string" ? req.body.task : "";
    const allTasks = Object.keys(AI_TASK_ROUTING) as AiTaskDomain[];
    const tasksToTest: AiTaskDomain[] =
      reqTask && reqTask in AI_TASK_ROUTING ? [reqTask as AiTaskDomain] : allTasks;

    const settled = await Promise.all(
      tasksToTest.map(async (task) => {
        const route = AI_TASK_ROUTING[task];
        const started = Date.now();
        const result = await callNvidiaNimTask({
          task,
          prompt: "Sadece tek kelime yaz: OK",
          systemInstruction: "Yanıtın yalnızca OK olsun.",
          timeoutMs: 12_000,
          maxTokens: 24,
        });
        return {
          task,
          label: route.label,
          primaryModel: route.primaryModel,
          usedModel: result.model,
          provider: result.provider,
          ok: result.ok,
          latencyMs: Date.now() - started,
          sample: (result.text || "").slice(0, 60),
          error: result.error || null,
        };
      }),
    );

    const workingCount = settled.filter((r) => r.ok).length;
    res.json({
      ok: workingCount > 0,
      nvidiaConfigured: true,
      testedCount: settled.length,
      workingCount,
      results: settled,
      testedAt: new Date().toISOString(),
    });
  });

  app.post("/api/ai/semantic-search", async (req, res) => {
    const ip = getClientIp(req);
    const rl = checkIpRateLimit("semantic-search", ip, 30, 60_000);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({ ok: false, error: "Çok fazla arama isteği." });
    }

    const custToken = extractCustomerToken(req);
    const gateConfig = await getCustomerGateConfig().catch(() => ({ gateEnabled: false }));
    const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
    const custCheck = custToken ? await verifyCustomerToken(custToken) : null;

    if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
      return res.status(401).json({ ok: false, error: "Semantik aramayı kullanmak için giriş yapın." });
    }

    const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
    const limit = Math.max(1, Math.min(24, Number(req.body?.limit) || 12));
    if (!query) {
      return res.status(400).json({ ok: false, error: "query parametresi zorunludur." });
    }

    try {
      const store = loadStore();
      let activeStreams = (store.user_streams || []).filter((s: any) => s.is_active !== false && !s.deleted_at);
      if (!adminPayload && custCheck?.valid && custCheck.customer) {
        activeStreams = activeStreams.filter((s: any) => isStreamAllowedForCustomer(s, custCheck.customer!));
      }
      const { semanticSearchCatalog } = await import("./src/lib/nvidia-rag.server.ts");
      const out = await semanticSearchCatalog(query, activeStreams, limit);
      res.json(out);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Semantik arama başarısız." });
    }
  });

  app.post("/api/admin/ai/safety-check", requireAdminMiddleware, async (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    if (!text.trim()) {
      return res.status(400).json({ ok: false, error: "text parametresi zorunludur." });
    }
    try {
      const { checkContentSafety } = await import("./src/lib/nvidia-safety.server.ts");
      const out = await checkContentSafety(text);
      res.json(out);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Güvenlik denetimi başarısız." });
    }
  });

  app.get("/api/admin/ai/perfection-audit", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const status = await engine.getEngineStatus();
      const store = loadStore();
      const all = (store.user_streams || []).filter((s: any) => !s.deleted_at);
      res.json({
        ok: true,
        ranAt: new Date().toISOString(),
        totalFixes: 0,
        activeStreams: all.filter((s: any) => s.is_active !== false).length,
        quarantinedStreams: all.filter((s: any) => s.is_active === false).length,
        engineStatus: status,
        summary: `Core Stream Engine aktif (${status.engineVersion}).`,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Sistem denetimi alınamadı." });
    }
  });

  app.post("/api/admin/ai/perfection-audit", requireAdminMiddleware, async (req, res) => {
    try {
      const autoFix = Boolean(req.body?.autoFix);
      const engine = await getCoreStreamEngine();
      const heal = autoFix ? await engine.runSelfHeal() : null;
      if (heal && (heal.recovered > 0 || heal.deduped > 0)) {
        invalidateBootstrapCache();
      }
      res.json({
        ok: true,
        ranAt: new Date().toISOString(),
        totalFixes: heal ? heal.recovered + heal.deduped : 0,
        heal,
        summary: heal?.message || "Core Stream Engine denetimi tamamlandı.",
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Sistem denetimi çalıştırılamadı." });
    }
  });

  // Live XMLTV EPG Schedule & Sync API (enforces customer EPG & foreign-channel entitlements)
  app.get("/api/epg/schedule", async (req, res) => {
    try {
      res.setHeader("Cache-Control", "private, no-store");
      const custToken = extractCustomerToken(req);
      const gateConfig = await getCustomerGateConfig().catch(() => ({ gateEnabled: false }));
      const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
      const custCheck = custToken ? await verifyCustomerToken(custToken) : null;

      if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
        return res.status(401).json({ ok: false, gateRequired: true, channels: [] });
      }
      if (custCheck?.valid && custCheck.customer) {
        if (!isFeatureAllowedForCustomer(custCheck.customer, "epg")) {
          return res.status(403).json({
            ok: false,
            locked: true,
            reason: `Canlı EPG Yayın Rehberi "${custCheck.customer.packageName}" paketinizde yer almıyor.`,
            channels: [],
          });
        }
      }

      const { getLiveEpgScheduleData } = await import("./src/lib/epg.server.ts");
      const data = await getLiveEpgScheduleData(false);
      if (
        custCheck?.valid &&
        custCheck.customer &&
        !isFeatureAllowedForCustomer(custCheck.customer, "foreign-channels")
      ) {
        return res.json({
          ...data,
          channels: (data.channels || []).filter((ch: any) => ch.category !== "foreign"),
        });
      }
      res.json(data);
    } catch (e: any) {
      res.status(500).json({ error: e?.message || String(e), channels: [] });
    }
  });

  app.post("/api/epg/sync", requireAdminMiddleware, async (_req, res) => {
    try {
      const { getLiveEpgScheduleData } = await import("./src/lib/epg.server.ts");
      const data = await getLiveEpgScheduleData(true);
      res.json(data);
    } catch (e: any) {
      res.status(500).json({ error: e?.message || String(e), channels: [] });
    }
  });

  // Resilient image proxy with bounded LRU RAM cache (max 250 entries), disk cache & SSRF guard
  const imageCacheDir = path.resolve(__dirname, ".cache/image-proxy");
  try {
    fs.mkdirSync(imageCacheDir, { recursive: true });
  } catch {}
  const MAX_IMAGE_MEM_ENTRIES = 250;
  const imageMemCache = new Map<string, { contentType: string; data: Buffer }>();
  const putImageMemCache = (key: string, entry: { contentType: string; data: Buffer }) => {
    if (entry.data.length > 512 * 1024) return;
    if (imageMemCache.has(key)) imageMemCache.delete(key);
    while (imageMemCache.size >= MAX_IMAGE_MEM_ENTRIES) {
      const oldestKey = imageMemCache.keys().next().value;
      if (!oldestKey) break;
      imageMemCache.delete(oldestKey);
    }
    imageMemCache.set(key, entry);
  };
  const publicFallbackPoster = path.resolve(__dirname, "public/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png");
  const distFallbackPoster = path.resolve(__dirname, "dist/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png");
  const localFallbackPoster = fs.existsSync(publicFallbackPoster) ? publicFallbackPoster : distFallbackPoster;

  const sendFallbackImage = (res: express.Response) => {
    try {
      if (fs.existsSync(localFallbackPoster)) {
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.setHeader("X-Image-Fallback", "1");
        return res.sendFile(localFallbackPoster);
      }
    } catch {}
    return res.status(404).send("Image not available");
  };

  const ALLOWED_PROXY_IMAGE_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "image/gif",
    "image/avif",
    "image/apng",
  ]);
  const MAX_PROXY_IMAGE_BYTES = 4 * 1024 * 1024;

  app.get("/api/image-proxy", async (req, res) => {
    const rawUrl = req.query.url as string;
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return sendFallbackImage(res);
    try {
      validatePublicHttpUrl(rawUrl);
    } catch {
      return res.status(400).send("Blocked image target");
    }

    const cacheKey = crypto.createHash("sha256").update(rawUrl).digest("hex");
    const memHit = imageMemCache.get(cacheKey);
    if (memHit) {
      imageMemCache.delete(cacheKey);
      imageMemCache.set(cacheKey, memHit);
      res.setHeader("Content-Type", memHit.contentType);
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      return res.send(memHit.data);
    }

    const diskImgPath = path.join(imageCacheDir, `${cacheKey}.bin`);
    const diskMetaPath = path.join(imageCacheDir, `${cacheKey}.json`);
    try {
      if (fs.existsSync(diskImgPath) && fs.existsSync(diskMetaPath)) {
        const meta = JSON.parse(fs.readFileSync(diskMetaPath, "utf8"));
        const data = fs.readFileSync(diskImgPath);
        const diskType = String(meta.contentType || "image/jpeg").split(";")[0].trim().toLowerCase();
        if (data.length > 500 && data.length <= MAX_PROXY_IMAGE_BYTES && ALLOWED_PROXY_IMAGE_TYPES.has(diskType)) {
          putImageMemCache(cacheKey, { contentType: diskType, data });
          res.setHeader("Content-Type", diskType);
          res.setHeader("Cache-Control", "public, max-age=604800, immutable");
          return res.send(data);
        }
      }
    } catch {}

    try {
      const isWiki = rawUrl.includes("wikimedia.org") || rawUrl.includes("wikipedia.org");
      const headers: Record<string, string> = isWiki
        ? {
            "User-Agent": "TGNexoRATVPlatform/2.0 (https://tgnexora.tv; media@tgnexora.tv)",
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          }
        : {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            Referer: "https://www.google.com/",
          };

      const response = await safeFetchPublicUrl(rawUrl, {
        headers,
        maxRedirects: 5,
        timeoutMs: 10_000,
      });
      if (!response.ok) {
        return sendFallbackImage(res);
      }
      const rawType = (response.headers.get("content-type") || "image/jpeg").split(";")[0].trim().toLowerCase();
      if (!ALLOWED_PROXY_IMAGE_TYPES.has(rawType)) {
        await response.body?.cancel?.().catch(() => {});
        return sendFallbackImage(res);
      }
      const contentLen = Number(response.headers.get("content-length") || "0");
      if (contentLen > MAX_PROXY_IMAGE_BYTES) {
        await response.body?.cancel?.().catch(() => {});
        return sendFallbackImage(res);
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length < 500 || buffer.length > MAX_PROXY_IMAGE_BYTES) {
        return sendFallbackImage(res);
      }

      putImageMemCache(cacheKey, { contentType: rawType, data: buffer });
      try {
        fs.writeFileSync(diskImgPath, buffer);
        fs.writeFileSync(diskMetaPath, JSON.stringify({ contentType: rawType, url: rawUrl }));
      } catch {}

      res.setHeader("Content-Type", rawType);
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      return res.send(buffer);
    } catch {
      return sendFallbackImage(res);
    }
  });

  // Client state sync: user_favorites allowed for authenticated customers (or open preview); settings/admin state strictly requires admin bearer token
  app.post("/api/db/sync", async (req, res) => {
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      if (!req.body || typeof req.body !== "object") {
        return res.status(400).json({ error: "Invalid payload" });
      }
      const token = extractBearerToken(req);
      const { verifyAdminToken } = requireAdminTokenCheck();
      const adminPayload = verifyAdminToken(token);
      const incoming = req.body;
      const current = loadStore(true);

      if (Array.isArray(incoming.user_favorites)) {
        if (!adminPayload) {
          const gateConfig = await getCustomerGateConfig().catch(() => ({ gateEnabled: false }));
          if (gateConfig.gateEnabled) {
            const custToken = extractCustomerToken(req);
            const custCheck = custToken ? await verifyCustomerToken(custToken) : null;
            if (!custCheck || !custCheck.valid) {
              return res.status(401).json({ ok: false, error: "Favori kaydı için giriş gerekli." });
            }
          }
        }
        current.user_favorites = incoming.user_favorites
          .slice(0, 200)
          .filter((item: any) => item && typeof item === "object")
          .map((item: any) => ({
            id: String(item.id || "").slice(0, 128),
            title: String(item.title || "").slice(0, 160),
          }))
          .filter((item: { id: string }) => Boolean(item.id));
      }

      if (adminPayload) {
        if (Array.isArray(incoming.notifications)) {
          current.notifications = incoming.notifications;
        }
        if (Array.isArray(incoming.app_settings)) {
          // Preserve server-owned secret settings untouched
          const protectedRows = (current.app_settings || []).filter((s: any) =>
            SENSITIVE_SETTING_KEYS.has(String(s.key || ""))
          );
          const safeIncoming = sanitizePublicSettings(incoming.app_settings);
          current.app_settings = [...protectedRows, ...safeIncoming];
        }
        invalidateBootstrapCache();
      } else if (incoming.app_settings || incoming.notifications || incoming.user_streams) {
        return res.status(401).json({ ok: false, error: "Yönetici yetkisi gerekli." });
      }

      saveStore(current);
      res.json({ ok: true, mergedClientState: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  function requireAdminTokenCheck() {
    // Re-export helper inline without circular ref
    return {
      verifyAdminToken: (t: string | null) => {
        if (!t) return null;
        // Delegate to synchronous check in admin-security.server via top-level dynamic bind not needed since imported below
        return verifyAdminTokenSync(t);
      },
    };
  }

  // Helper for M3U playlist segment rewriting
  function absolutizeUrl(ref: string, base: URL): string {
    try {
      return new URL(ref, base).toString();
    } catch {
      return ref;
    }
  }

  function rewriteM3UPlaylist(text: string, base: URL, referer?: string): string {
    const proxyBase = "/api/public/stream-proxy";
    const refQ = referer ? `&referer=${encodeURIComponent(referer)}` : "";
    return text
      .split(/\r?\n/)
      .map((line) => {
        const t = line.trim();
        if (!t || t.startsWith("#")) {
          return line.replace(/URI="([^"]+)"/gi, (_m, u) => {
            const abs = absolutizeUrl(u, base);
            return `URI="${proxyBase}?url=${encodeURIComponent(abs)}${refQ}"`;
          });
        }
        const abs = absolutizeUrl(t, base);
        return `${proxyBase}?url=${encodeURIComponent(abs)}${refQ}`;
      })
      .join("\n");
  }

  type CachedPlaylist = {
    body: string;
    gzipBody: Buffer;
    status: number;
    expiresAt: number;
    isLiveMedia: boolean;
  };
  const playlistCache = new Map<string, CachedPlaylist>();
  const playlistInFlight = new Map<string, Promise<CachedPlaylist | null>>();
  const PLAYLIST_VOD_CACHE_TTL_MS = 3_500;
  const PLAYLIST_MASTER_CACHE_TTL_MS = 12_000;

  async function prewarmNationalPlaylists() {
    try {
      const store = loadStore();
      const topRe = /^(trt\s*1|atv|kanal\s*d|star(\s*tv)?|show(\s*tv)?|tv\s*8|now|trt\s*haber|ntv|bloomberg\s*ht)\b/i;
      const targets = (store.user_streams || [])
        .filter((s: any) => !s.deleted_at && s.is_active !== false && s.category === "Live TV" && !s.is_foreign && topRe.test(String(s.title || "")))
        .slice(0, 12);
      await Promise.allSettled(
        targets.map(async (s: any) => {
          const urlStr = String(s.source_url || "");
          if (!urlStr || !/\.m3u8(\?|$)/i.test(urlStr)) return;
          const u = validatePublicHttpUrl(urlStr);
          const up = await fetchUpstreamWithTlsFallback(urlStr, {
            method: "GET",
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
              Accept: "*/*",
              Referer: `${u.protocol}//${u.host}/`,
              Origin: `${u.protocol}//${u.host}`,
            },
            timeoutMs: 5_000,
          });
          if (!up.ok) return;
          const txt = await up.text();
          if (!txt.includes("#EXT")) return;
          const finalUrlStr = (up as any).__finalUrl || up.url || urlStr;
          let finalUrl = u;
          try {
            finalUrl = validatePublicHttpUrl(finalUrlStr);
          } catch {}
          const rewritten = rewriteM3UPlaylist(txt, finalUrl);
          const isMaster = txt.includes("#EXT-X-STREAM-INF") && !txt.includes("#EXTINF");
          const isLiveMedia = !isMaster && !txt.includes("#EXT-X-ENDLIST");
          if (isMaster || !isLiveMedia) {
            playlistCache.set(`${urlStr}::`, {
              body: rewritten,
              gzipBody: zlib.gzipSync(rewritten),
              status: up.status,
              expiresAt: Date.now() + (isMaster ? PLAYLIST_MASTER_CACHE_TTL_MS : PLAYLIST_VOD_CACHE_TTL_MS),
              isLiveMedia: false,
            });
          }
        }),
      );
    } catch {}
  }

  // HLS Stream Proxy (with SSRF guard, zero-stale live playlist headers, and coalescing)
  app.options("/api/public/stream-proxy", (_req, res) => {
    res.set(CORS_HEADERS).status(204).end();
  });

  app.all("/api/public/stream-proxy", async (req, res) => {
    res.set(CORS_HEADERS);
    const rl = checkIpRateLimit("stream_proxy", getClientIp(req), 300, 10_000);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).send("Rate limit exceeded");
    }
    const target = req.query.url as string;
    if (!target || !/^https?:\/\//i.test(target)) {
      return res.status(400).send("Missing or invalid url param");
    }

    let upstreamUrl: URL;
    try {
      upstreamUrl = validatePublicHttpUrl(target);
    } catch (err: any) {
      return res.status(403).send(err?.message || "Blocked target URL");
    }

    const referer = sanitizeHttpHeaderUrl(req.query.referer, false);
    const origin = sanitizeHttpHeaderUrl(req.query.origin, true);
    const isLikelyPlaylistReq = req.method === "GET" && /\.m3u8(\?|$)/i.test(upstreamUrl.pathname);
    const bypassCache = req.query.nocache === "1" || String(req.headers["cache-control"] || "").includes("no-cache");
    const cacheKey = `${target}::${referer || ""}`;

    if (isLikelyPlaylistReq && !bypassCache) {
      const cached = playlistCache.get(cacheKey);
      if (cached && !cached.isLiveMedia && cached.expiresAt > Date.now()) {
        proxyRequestsCount++;
        res.status(cached.status);
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=3");
        const enc = String(req.headers["accept-encoding"] || "");
        if (enc.includes("gzip") && cached.gzipBody.length < cached.body.length) {
          res.setHeader("Content-Encoding", "gzip");
          res.setHeader("Vary", "Accept-Encoding");
          return res.send(cached.gzipBody);
        }
        return res.send(cached.body);
      }

      const pending = playlistInFlight.get(cacheKey);
      if (pending) {
        const result = await pending.catch(() => null);
        if (result) {
          proxyRequestsCount++;
          res.status(result.status);
          res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
          if (result.isLiveMedia) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
            res.setHeader("Pragma", "no-cache");
          } else {
            res.setHeader("Cache-Control", "public, max-age=3");
          }
          const enc = String(req.headers["accept-encoding"] || "");
          if (enc.includes("gzip") && result.gzipBody.length < result.body.length) {
            res.setHeader("Content-Encoding", "gzip");
            res.setHeader("Vary", "Accept-Encoding");
            return res.send(result.gzipBody);
          }
          return res.send(result.body);
        }
      }
    }

    const abortController = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    const abortStream = () => {
      abortController.abort();
      if (reader) {
        reader.cancel().catch(() => {});
      }
    };
    res.on("close", abortStream);

    let resolveInFlight: (val: CachedPlaylist | null) => void = () => {};
    if (isLikelyPlaylistReq) {
      const p = new Promise<CachedPlaylist | null>((resolve) => {
        resolveInFlight = resolve;
      });
      playlistInFlight.set(cacheKey, p);
    }

    try {
      const headers: Record<string, string> = {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "*/*",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.7",
      };

      const isGoogleStorage = target.includes("googleapis.com");
      if (!isGoogleStorage) {
        headers["Referer"] = referer || `${upstreamUrl.protocol}//${upstreamUrl.host}/`;
        headers["Origin"] = origin || `${upstreamUrl.protocol}//${upstreamUrl.host}`;
      } else if (referer) {
        headers["Referer"] = referer;
      }

      if (req.headers.range) {
        headers["Range"] = req.headers.range as string;
      }

      const upstream = await fetchUpstreamWithTlsFallback(target, {
        method: req.method === "HEAD" ? "HEAD" : "GET",
        headers,
        signal: abortController.signal,
        timeoutMs: isLikelyPlaylistReq ? 8_000 : 45_000,
      });

      res.status(upstream.status);

      const omitHeaders = new Set([
        "content-encoding",
        "content-length",
        "transfer-encoding",
        "connection",
        "cache-control",
        "pragma",
        "expires",
        "etag",
        "last-modified",
        "age",
        "access-control-allow-origin",
        "access-control-allow-methods",
        "access-control-allow-headers",
        "access-control-expose-headers",
        "access-control-max-age",
      ]);

      upstream.headers.forEach((v, k) => {
        const lower = k.toLowerCase();
        if (!omitHeaders.has(lower) && !lower.startsWith("access-control-")) {
          res.setHeader(k, v);
        }
      });

      if (req.method === "HEAD") {
        resolveInFlight?.(null);
        return res.end();
      }

      let finalUrl = upstreamUrl;
      const finalUrlStr = (upstream as any).__finalUrl || upstream.url;
      if (finalUrlStr) {
        try {
          finalUrl = validatePublicHttpUrl(finalUrlStr);
        } catch {
          finalUrl = upstreamUrl;
        }
      }

      const ct = (upstream.headers.get("content-type") || "").toLowerCase();
      const isPlaylistCandidate =
        upstream.status >= 200 &&
        upstream.status < 300 &&
        (ct.includes("mpegurl") ||
          ct.includes("vnd.apple.mpegurl") ||
          /\.m3u8(\?|$)/i.test(finalUrl.pathname));

      proxyRequestsCount++;

      if (upstream.status >= 400) {
        resolveInFlight?.(null);
        const errBody = await upstream.text().catch(() => `Upstream HTTP ${upstream.status}`);
        res.setHeader("Content-Type", ct && !ct.includes("mpegurl") ? ct : "text/plain; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        return res.send(errBody.slice(0, 2048));
      }

      if (isPlaylistCandidate) {
        const text = await upstream.text();
        if (!text.includes("#EXT")) {
          resolveInFlight?.(null);
          res.setHeader("Cache-Control", "no-store");
          return res.status(502).type("text/plain").send("Invalid HLS playlist payload");
        }
        const rewritten = rewriteM3UPlaylist(text, finalUrl, referer);
        const rawBytes = Buffer.byteLength(rewritten, "utf8");
        proxyBytesCount += rawBytes;
        const gzipBody = zlib.gzipSync(rewritten);
        const isMaster = text.includes("#EXT-X-STREAM-INF") && !text.includes("#EXTINF");
        const isLiveMedia = !isMaster && !text.includes("#EXT-X-ENDLIST");
        const ttlMs = isMaster ? PLAYLIST_MASTER_CACHE_TTL_MS : isLiveMedia ? 0 : PLAYLIST_VOD_CACHE_TTL_MS;
        const entry: CachedPlaylist = {
          body: rewritten,
          gzipBody,
          status: upstream.status,
          expiresAt: Date.now() + ttlMs,
          isLiveMedia,
        };
        if (ttlMs > 0) {
          playlistCache.set(cacheKey, entry);
          if (playlistCache.size > 300) {
            const oldestKey = playlistCache.keys().next().value;
            if (oldestKey) playlistCache.delete(oldestKey);
          }
        } else {
          playlistCache.delete(cacheKey);
        }
        resolveInFlight?.(entry);
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
        if (isLiveMedia) {
          res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
          res.setHeader("Pragma", "no-cache");
        } else {
          res.setHeader("Cache-Control", "public, max-age=3");
        }
        const enc = String(req.headers["accept-encoding"] || "");
        if (enc.includes("gzip") && gzipBody.length < rawBytes) {
          res.setHeader("Content-Encoding", "gzip");
          res.setHeader("Vary", "Accept-Encoding");
          return res.send(gzipBody);
        }
        return res.send(rewritten);
      }

      resolveInFlight?.(null);

      if (/\.(ts|m4s|aac|mp3)(\?|$)/i.test(finalUrl.pathname)) {
        res.setHeader("Cache-Control", "private, no-cache, max-age=2");
      } else if (/\.mp4(\?|$)/i.test(finalUrl.pathname)) {
        res.setHeader("Cache-Control", "private, max-age=15");
      } else {
        res.setHeader("Cache-Control", "no-store");
      }

      if (upstream.body) {
        reader = upstream.body.getReader();
        while (!res.destroyed && !abortController.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) {
            if (!res.writableEnded) res.end();
            break;
          }
          if (value) {
            proxyBytesCount += value.byteLength || value.length || 0;
            if (!res.write(value) && !res.destroyed) {
              await Promise.race([
                once(res, "drain"),
                once(res, "close"),
              ]);
            }
          }
        }
      } else {
        res.end();
      }
    } catch (e: any) {
      resolveInFlight?.(null);
      if (!res.headersSent && !res.destroyed && !abortController.signal.aborted) {
        res.status(502).send("Upstream fetch failed: " + (e?.message || "stream error"));
      }
    } finally {
      if (isLikelyPlaylistReq) {
        playlistInFlight.delete(cacheKey);
      }
      res.off("close", abortStream);
    }
  });

  // NVIDIA NIM Multi-Model Text Generation Proxy (gated & rate-limited; /api/gemini kept as alias)
  const handleNvidiaProxy: express.RequestHandler = async (req, res) => {
    const ip = getClientIp(req);
    const rl = checkIpRateLimit("nvidia-nim", ip, 30, 60_000);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({ error: "Çok fazla istek. Lütfen biraz bekleyin.", text: null });
    }

    const custToken = extractCustomerToken(req);
    const gateConfig = await getCustomerGateConfig().catch(() => ({ gateEnabled: false }));
    const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
    const custCheck = custToken ? await verifyCustomerToken(custToken) : null;

    if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
      return res.status(401).json({ error: "Yapay Zeka servisini kullanmak için giriş yapın.", text: null });
    }
    if (!adminPayload && custCheck?.valid && custCheck.customer && !isFeatureAllowedForCustomer(custCheck.customer, "ai-assistant")) {
      return res.status(403).json({ error: "Yapay Zeka özelliği paketinizde yer almıyor.", text: null });
    }

    const { prompt, systemInstruction, task } = req.body || {};
    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ error: "prompt is required", text: null });
    }

    const allowedTasks = new Set<string>(Object.keys(AI_TASK_ROUTING));
    const resolvedTask: AiTaskDomain =
      typeof task === "string" && allowedTasks.has(task) ? (task as AiTaskDomain) : "assistant_ops";

    try {
      const result = await callNvidiaNimTask({
        task: resolvedTask,
        prompt: prompt.slice(0, 6000),
        systemInstruction: typeof systemInstruction === "string" ? systemInstruction.slice(0, 2000) : undefined,
      });
      return res.json({
        text: result.text ?? null,
        provider: result.provider,
        model: result.model,
        task: result.task,
        ...(result.error ? { note: result.error } : {}),
      });
    } catch (err: any) {
      console.error("[Server NVIDIA NIM Proxy] Error:", err?.message || err);
      return res.json({ text: null, error: err?.message || "NVIDIA NIM gateway error" });
    }
  };
  app.post("/api/ai/nvidia", handleNvidiaProxy);
  app.post("/api/gemini", handleNvidiaProxy);

  // Google Gemini Real-Time Turkish Dubbing & Scene Analysis Endpoint (gated & rate-limited)
  app.post("/api/ai/live-dubbing", async (req, res) => {
    try {
      const ip = getClientIp(req);
      const rl = checkIpRateLimit("dubbing", ip, 30, 60_000);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSec));
        return res.status(429).json({ ok: false, error: "Çok fazla dublaj isteği. Lütfen bekleyin." });
      }

      const custToken = extractCustomerToken(req);
      const gateConfig = await getCustomerGateConfig().catch(() => ({ gateEnabled: false }));
      const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
      const custCheck = custToken ? await verifyCustomerToken(custToken) : null;

      if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
        return res.status(401).json({ ok: false, error: "Canlı dublaj özelliğini kullanmak için giriş yapın." });
      }
      if (!adminPayload && custCheck?.valid && custCheck.customer && !isFeatureAllowedForCustomer(custCheck.customer, "ai-assistant")) {
        return res.status(403).json({ ok: false, error: "Canlı dublaj özelliği paketinizde yer almıyor." });
      }

      const { title, category, genre, description, currentTime, history } = req.body || {};
      if (!title) {
        return res.status(400).json({ ok: false, error: "title parametresi zorunludur" });
      }
      const { generateLiveDubbingDialogue } = await import("./src/lib/gemini-dubbing.server.ts");
      const result = await generateLiveDubbingDialogue({
        title: String(title).slice(0, 160),
        category: category ? String(category).slice(0, 80) : undefined,
        genre: genre ? String(genre).slice(0, 80) : undefined,
        description: description ? String(description).slice(0, 1200) : undefined,
        currentTime: Number(currentTime) || 0,
        history: Array.isArray(history) ? history.slice(-12) : [],
      });
      res.json(result);
    } catch (e: any) {
      console.error("[Live Dubbing API Error]", e);
      res.status(500).json({ ok: false, error: e.message || String(e) });
    }
  });

  // AI Assistant Chat API using Live Catalog + NVIDIA NIM (honors customer AI entitlement & safety guard)
  app.post("/api/chat", async (req, res) => {
    const ip = getClientIp(req);
    const rl = checkIpRateLimit("chat", ip, 40, 60_000);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({ ok: false, error: "Çok fazla sohbet isteği. Lütfen biraz bekleyin." });
    }
    const custToken = extractCustomerToken(req);
    const gateConfig = await getCustomerGateConfig().catch(() => ({ gateEnabled: false }));
    const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
    const custCheck = custToken ? await verifyCustomerToken(custToken) : null;

    if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
      return res.status(401).json({ ok: false, error: "Yapay Zeka Asistanını kullanmak için giriş yapın." });
    }
    if (custCheck?.valid && custCheck.customer && !isFeatureAllowedForCustomer(custCheck.customer, "ai-assistant")) {
      return res.status(403).json({
        ok: false,
        error: `Yapay Zeka Asistanı "${custCheck.customer.packageName}" paketinizde yer almıyor.`,
      });
    }

    const { messages, contextView } = req.body || {};
    const msgs = Array.isArray(messages) ? messages : [];
    const lastMsg = msgs[msgs.length - 1];
    const userPrompt = String(
      typeof lastMsg === "string"
        ? lastMsg
        : lastMsg?.text || lastMsg?.content || (Array.isArray(lastMsg?.parts) ? lastMsg?.parts[0]?.text : "") || "",
    ).slice(0, 1200);

    if (/<script\b|javascript:|onerror\s*=|drop\s+table|union\s+select/i.test(userPrompt)) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("x-vercel-ai-data-stream", "v1");
      return res.send(`0:${JSON.stringify("Güvenlik politikası gereği bu mesaj işlenemedi. Lütfen kanal, film veya dizi araması yazın.")}\n`);
    }

    const store = loadStore();
    let activeStreams = (store.user_streams || []).filter((s: any) => s.is_active !== false && !s.deleted_at);
    if (custCheck?.valid && custCheck.customer) {
      activeStreams = activeStreams.filter((s: any) => isStreamAllowedForCustomer(s, custCheck.customer!));
    }
    const q = userPrompt.toLowerCase().trim();
    const tokens = q.split(/\s+/).filter((w: string) => w.length >= 2);
    const matchedChannels = activeStreams
      .filter((s: any) => {
        if (!tokens.length) return false;
        const hay = `${s.title} ${s.sub_category || ""} ${s.category || ""}`.toLowerCase();
        return hay.includes(q) || tokens.some((tok: string) => hay.includes(tok));
      })
      .slice(0, 6)
      .map((s: any) => `${s.title} (${s.sub_category || s.category})`);
    const trSports = activeStreams.filter((s: any) => !s.is_foreign && s.sub_category === "Spor").slice(0, 6).map((s: any) => s.title);
    const trDocs = activeStreams.filter((s: any) => !s.is_foreign && s.sub_category === "Belgesel").slice(0, 6).map((s: any) => s.title);
    const trEba = activeStreams
      .filter((s: any) => !s.is_foreign && (`${s.title} ${s.sub_category || ""}`.toLowerCase().includes("eba")))
      .slice(0, 5)
      .map((s: any) => s.title);

    const SYSTEM_PROMPT = `Sen TG NexoRA TV platformunun resmi yapay zeka asistanısın.
Kullanıcı şu an ${contextView === "live" ? "Canlı TV" : "Ana Sayfa"} ekranında.
Türkçe konuşan kullanıcıya kısa, net ve doğrudan uygulamayla uyumlu cevaplar ver.
Katalogda şu an ${activeStreams.length} aktif yayın var.
Örnek eşleşen kanallar: ${matchedChannels.join(", ") || "TRT 1, ATV, Kanal D, Show TV, NOW TV"}.
Türk Spor kanalları: ${trSports.join(", ") || "TRT Spor, A Spor, HT Spor, Sports TV, TV8.5"}.
Türk Belgesel kanalları: ${trDocs.join(", ") || "TRT Belgesel, Tarih TV, TLC, DMAX"}.
EBA TV & Eğitim: ${trEba.join(", ") || "TRT EBA TV İlkokul, Ortaokul, Lise"}.
Canlı TV kategorileri: Ulusal, Haber, Spor, Belgesel, Sinema, Çocuk, Eğitim / EBA TV, Müzik, Digitürk Altyapı, D-Smart Altyapı ve Yabancı Kanallar.
Diğer bölümler: Filmler, Diziler, Radyo, TV Programları, Belgesel, Eğitim, TG NexoRA TV (7/24 16 kanal), Yayın Akışı.
En fazla 5 öneri ver, markdown formatında yaz.`;

    let reply = "";
    try {
      const aiRes = await callNvidiaNimTask({
        task: "assistant_ops",
        prompt: userPrompt || "Merhaba",
        systemInstruction: SYSTEM_PROMPT,
        timeoutMs: 8000,
      });
      if (aiRes.ok && aiRes.text) {
        reply = aiRes.text;
      }
    } catch (e) {
      console.error("[Chat] NVIDIA NIM error:", e);
    }

    if (!reply) {
      if (q.includes("eba") || q.includes("okul") || q.includes("eğitim") || q.includes("çocuk")) {
        reply = `📚 **TG NexoRA TV Eğitim / EBA TV & Çocuk Kanalları:**\n${(trEba.length ? trEba : ["TRT EBA İlkokul", "TRT EBA Ortaokul", "TRT EBA Lise", "TRT Çocuk"]).map((c: string) => `* **${c}**`).join("\n")}\n\nCanlı TV > **Eğitim / EBA TV** veya **Çocuk** sekmesinden anında açabilirsiniz.`;
      } else if (q.includes("spor") || q.includes("maç") || q.includes("futbol") || q.includes("bein")) {
        reply = `⚽ **TG NexoRA TV Türk Spor Kanalları:**\n${(trSports.length ? trSports : ["TRT Spor", "TRT Spor Yıldız", "A Spor", "HT Spor", "Sports TV", "TV8.5"]).map((c: string) => `* **${c}**`).join("\n")}\n\nCanlı TV > Türk Kanalları > **Spor** sekmesinden tüm spor kanallarını görebilirsiniz.`;
      } else if (q.includes("belgesel") || q.includes("doğa")) {
        reply = `🌍 **TG NexoRA TV Türk Belgesel Kuşağı:**\n${(trDocs.length ? trDocs : ["TRT Belgesel", "Tarih TV", "TLC", "DMAX"]).map((c: string) => `* **${c}**`).join("\n")}\n\nCanlı TV > **Belgesel** filtresinden izleyebilirsiniz.`;
      } else if (matchedChannels.length > 0) {
        reply = `🔎 **TG NexoRA TV Katalog Eşleşmeleri:**\n${matchedChannels.map((c: string) => `* **${c}**`).join("\n")}\n\nİzlemek için Canlı TV veya Arama bölümünden doğrudan açabilirsiniz.`;
      } else if (q.includes("canlı") || q.includes("kanal") || q.includes("tv") || q.includes("akış")) {
        reply = `📺 **TG NexoRA TV Canlı Yayın & Yayın Akışı:**\n* **TG NexoRA TV:** 16 özel tematik 7/24 kanal\n* **Türk Kanalları:** Ulusal, Haber, **Spor**, **Belgesel**, Sinema, Çocuk ve **Eğitim / EBA TV**\n* **Yabancı Kanallar:** ${activeStreams.filter((s: any) => s.is_foreign).length.toLocaleString("tr-TR")} uluslararası kanal eksiksiz yayında.`;
      } else if (q.includes("film") || q.includes("sinema") || q.includes("dizi")) {
        reply = `🎬 **TG NexoRA TV Film & Dizi Önerileri:**\n* Sol menüdeki **Filmler** ve **Diziler** sekmelerinden platforma ve türe göre anında filtreleyebilirsiniz.\n* 7/24 kesintisiz Yeşilçam ve Sinema kuşağı için **TG NexoRA TV** sekmesine geçebilirsiniz.`;
      } else {
        reply = `✨ **TG NexoRA TV Yapay Zeka Asistanı:**\nPlatformumuzda şu an **${activeStreams.length.toLocaleString("tr-TR")} aktif yayın** hazır durumda.\n* 📺 **Canlı TV:** Türk Kanalları + Yabancı Kanallar + EBA TV + Spor/Belgesel\n* 🎬 **Filmler & Diziler:** Geniş arşiv & bölüm takibi\n* ⚡ **TG NexoRA TV:** 7/24 otonom yayın akışı\nAradığınız kanal, film veya kategoriyi yazabilirsiniz.`;
      }
    }

    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("x-vercel-ai-data-stream", "v1");
    res.send(`0:${JSON.stringify(reply)}\n`);
  });

  // Real Autonomous Scan Cron Endpoint (Admin or CRON_SECRET protected)
  app.all("/api/public/cron/autonomous-scan", async (req, res) => {
    const token = extractBearerToken(req);
    const isAdmin = Boolean(verifyAdminTokenSync(token));
    const cronSecret = process.env.CRON_SECRET;
    const hasCronSecret = Boolean(cronSecret && (req.headers.authorization === cronSecret || req.headers.apikey === cronSecret));
    if (!isAdmin && !hasCronSecret) {
      return res.status(401).json({ ok: false, error: "Yetkisiz cron erişimi." });
    }
    try {
      const engine = await getCoreStreamEngine();
      const maxItems = Math.min(50, Math.max(5, Number(req.query.batch) || 10));
      const result = await engine.runAgentCycle({ maxItems });
      invalidateBootstrapCache();
      res.json({ ...result, executedAt: new Date().toISOString() });
    } catch (err: any) {
      console.error("[Autonomous Scan Endpoint] Error:", err?.message || err);
      res.status(500).json({ ok: false, error: err?.message || String(err) });
    }
  });

  // Core Stream Engine Configuration & Sync Endpoints (Admin protected)
  app.get("/api/core-engine/config", requireAdminMiddleware, async (_req, res) => {
    try {
      const store = loadStore();
      const saved = (store as any).core_engine_config || {};
      const engine = await getCoreStreamEngine();
      const status = await engine.getEngineStatus();
      res.json({
        apiUrl: saved.apiUrl || "",
        apiKey: saved.apiKey ? `${String(saved.apiKey).slice(0, 4)}••••` : "",
        autoSync: saved.autoSync !== false,
        status,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/core-engine/config", requireAdminMiddleware, async (req, res) => {
    try {
      const { apiUrl, apiKey, autoSync } = req.body || {};
      if (apiUrl) validatePublicHttpUrl(String(apiUrl));
      const store = loadStore(true);
      const prev = (store as any).core_engine_config || {};
      const next = {
        apiUrl: typeof apiUrl === "string" ? apiUrl.trim() : prev.apiUrl || "",
        apiKey: typeof apiKey === "string" && !apiKey.includes("••••") ? apiKey.trim() : prev.apiKey || "",
        autoSync: autoSync !== false,
        updatedAt: new Date().toISOString(),
      };
      (store as any).core_engine_config = next;
      saveStore(store);
      await setKvSetting("core_engine_config", next).catch(() => {});
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/core-engine/sync", requireAdminMiddleware, async (req, res) => {
    try {
      const { apiUrl } = req.body || {};
      if (apiUrl) validatePublicHttpUrl(String(apiUrl));
      const engine = await getCoreStreamEngine();
      const cycle = await engine.runAgentCycle({ maxItems: 25 });
      const heal = await engine.runSelfHeal();
      invalidateBootstrapCache();
      res.json({
        ok: cycle.ok,
        newOrUpdated: cycle.discoveredCount + heal.recovered,
        stats: {
          remoteActive: cycle.validatedCount,
          synced: cycle.healedCount + heal.recovered,
        },
        message: cycle.message,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post("/api/core-engine/verify-cdn", requireAdminMiddleware, async (req, res) => {
    try {
      const { url, referer } = req.body || {};
      if (!url || typeof url !== "string") {
        return res.status(400).json({ ok: false, error: "CDN doğrulama URL'si gerekli." });
      }
      validatePublicHttpUrl(url);
      const engine = await getCoreStreamEngine();
      const result = await engine.probeCdn(url, typeof referer === "string" ? referer : undefined);
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || "CDN doğrulaması başarısız." });
    }
  });

  app.get("/api/core-engine/proxies", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const proxies = await engine.listVerifiedProxies();
      res.json({ ok: true, count: proxies.length, proxies });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Proxy listesi alınamadı." });
    }
  });

  app.post("/api/core-engine/proxies/verify", requireAdminMiddleware, async (req, res) => {
    try {
      const { template } = req.body || {};
      if (!template || typeof template !== "string") {
        return res.status(400).json({ ok: false, error: "Proxy şablonu gerekli." });
      }
      const engine = await getCoreStreamEngine();
      const result = await engine.verifyProxy(template);
      res.json({ ok: result.safe && result.reachable, ...result });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || "Proxy doğrulaması başarısız." });
    }
  });

  app.post("/api/core-engine/consortium-audit", requireAdminMiddleware, async (req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runConsortiumAudit({ repair: Boolean(req.body?.repair) });
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Konsorsiyum denetimi başarısız." });
    }
  });

  app.post("/api/core-engine/master/run", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runMasterCycle();
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Master motor döngüsü başarısız." });
    }
  });

  app.post("/api/core-engine/vod-upgrade", requireAdminMiddleware, async (req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const limit = Math.min(100, Math.max(1, Number(req.body?.limit) || 20));
      const result = await engine.runVodQualityUpgrade(limit);
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "VOD kalite yükseltme başarısız." });
    }
  });

  app.post("/api/core-engine/epg-sync", requireAdminMiddleware, async (req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const limit = Math.min(10000, Math.max(100, Number(req.body?.limitPerSource) || 4000));
      const result = await engine.syncEngineEpg(limit);
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "EPG senkronizasyonu başarısız." });
    }
  });

  app.post("/api/core-engine/sanitize-categories", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runCategorySanitization();
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Kategori temizliği başarısız." });
    }
  });

  app.get("/api/core-engine/scheduler/status", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      res.json({ ok: true, ...engine.getSchedulerStatus() });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Zamanlayıcı durumu alınamadı." });
    }
  });

  app.post("/api/core-engine/posters/backfill", requireAdminMiddleware, async (req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const limit = Math.min(200, Math.max(1, Number(req.body?.limit) || 50));
      res.json(await engine.backfillMissingPosters(limit));
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Afiş doldurma başarısız." });
    }
  });

  app.post("/api/core-engine/turkish-vod/run", requireAdminMiddleware, async (req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const batchSize = Math.min(50, Math.max(1, Number(req.body?.batchSize) || 10));
      res.json(await engine.runTurkishVodWorker(batchSize));
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Yerli VOD tarayıcısı başarısız." });
    }
  });

  app.get("/api/core-engine/tvbro/status", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      res.json({ ok: true, ...engine.getTvBroStatus() });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "TV-Bro durumu alınamadı." });
    }
  });

  app.post("/api/core-engine/forum/crawl", requireAdminMiddleware, async (req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const maxSites = Math.min(10, Math.max(1, Number(req.body?.maxSites) || 2));
      res.json(await engine.runForumCrawl({ maxSites }));
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Forum taraması başarısız." });
    }
  });

  app.post("/api/core-engine/youtube/search", requireAdminMiddleware, async (req, res) => {
    try {
      const q = String(req.body?.query || "").trim();
      if (!q) return res.status(400).json({ ok: false, error: "Arama sorgusu gerekli." });
      const engine = await getCoreStreamEngine();
      const items = await engine.searchEngineYouTube(q);
      res.json({ ok: true, count: items.length, items });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "YouTube motor araması başarısız." });
    }
  });

  app.post("/api/core-engine/nomos/evaluate", requireAdminMiddleware, async (req, res) => {
    try {
      const action = String(req.body?.action || "").trim();
      const engine = await getCoreStreamEngine();
      res.json({ ok: true, ...engine.evaluateNomosPolicy(action) });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "NOMOS kontrolü başarısız." });
    }
  });

  app.post("/api/core-engine/detect-format", requireAdminMiddleware, async (req, res) => {
    try {
      const url = String(req.body?.url || "").trim();
      const contentType = typeof req.body?.contentType === "string" ? req.body.contentType : "";
      if (!url) return res.status(400).json({ ok: false, error: "URL gerekli." });
      const engine = await getCoreStreamEngine();
      res.json({ ok: true, ...engine.detectStreamFormat(url, contentType) });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Format tespiti başarısız." });
    }
  });

  // Master Protocol v2.0.0 ("Kurallar") Endpoints (Admin protected)
  const buildProtectedResourcesList = () => {
    const store = loadStore(false);
    const streams = Array.isArray(store.user_streams) ? store.user_streams : [];
    return streams
      .filter((s: any) => !s.deleted_at && (s.protected === true || s.manual_lock === true))
      .slice(0, 120)
      .map((s: any) => ({
        id: String(s.id),
        title: String(s.title || s.id),
        category: String(s.category || "Live TV"),
        updatedAt: s.updated_at || s.promoted_at || undefined,
      }));
  };

  app.get("/api/protocol/status", requireAdminMiddleware, (_req, res) => {
    try {
      res.json(getProtocolStatus(buildProtectedResourcesList()));
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Protokol durumu okunamadı." });
    }
  });

  app.post("/api/protocol/envelope", requireAdminMiddleware, (req, res) => {
    try {
      const result = validateAndRecordEnvelope(req.body);
      res.status(result.statusCode).json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Zarf doğrulama hatası." });
    }
  });

  app.post("/api/protocol/evaluate", requireAdminMiddleware, (req, res) => {
    try {
      const entry = evaluateQuarantineDecision(req.body || {});
      res.json({ ok: true, auditLog: entry, status: getProtocolStatus(buildProtectedResourcesList()) });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || "Geçersiz değerlendirme parametresi." });
    }
  });

  app.post("/api/protocol/grace-period/start", requireAdminMiddleware, (req, res) => {
    try {
      const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "Yönetici bakım / dağıtım penceresi";
      const duration = Number(req.body?.durationSeconds) || 180;
      const status = startGracePeriod(reason, duration);
      res.json({ ...status, protectedResources: buildProtectedResourcesList() });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Grace Period başlatılamadı." });
    }
  });

  app.post("/api/protocol/deploy-gate", requireAdminMiddleware, (req, res) => {
    try {
      const action = req.body?.action;
      if (!["ADVANCE", "ROLLBACK", "SET_STRATEGY", "UNFREEZE"].includes(action)) {
        return res.status(400).json({ ok: false, error: "Geçersiz dağıtım kapısı eylemi." });
      }
      const strategy =
        req.body?.strategy === "BLUE_GREEN" || req.body?.strategy === "CANARY" ? req.body.strategy : undefined;
      const healthCheckOk = typeof req.body?.healthCheckOk === "boolean" ? req.body.healthCheckOk : true;
      const status = updateDeployGate({ action, strategy, healthCheckOk });
      res.json({ ...status, protectedResources: buildProtectedResourcesList() });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Dağıtım kapısı güncellenemedi." });
    }
  });

  app.post("/api/protocol/protected/toggle", requireAdminMiddleware, async (req, res) => {
    try {
      const id = typeof req.body?.id === "string" ? req.body.id.trim() : "";
      const nextProtected = Boolean(req.body?.protected);
      if (!id) return res.status(400).json({ ok: false, error: "Geçerli bir kaynak ID gerekli." });
      const store = loadStore(true);
      const streams = store.user_streams || [];
      const idx = streams.findIndex((s: any) => s.id === id);
      if (idx === -1) return res.status(404).json({ ok: false, error: "Kaynak bulunamadı." });
      streams[idx].protected = nextProtected;
      streams[idx].manual_lock = nextProtected;
      streams[idx].updated_at = new Date().toISOString();
      store.user_streams = streams;
      saveStore(store);
      invalidateBootstrapCache();
      await upsertStreamToSql(streams[idx]).catch(() => {});
      recordQuarantineGuardBlock(
        id,
        RedLineId.RULE_4_PROTECTED_RESOURCE_LOCK,
        nextProtected
          ? `Kaynak protected: true olarak kilitlendi (${streams[idx].title}).`
          : `Kaynak koruması yönetici tarafından kaldırıldı (${streams[idx].title}).`,
      );
      res.json({ ok: true, id, protected: nextProtected, protectedResources: buildProtectedResourcesList() });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Koruma durumu güncellenemedi." });
    }
  });

  app.post("/api/protocol/dlq/clear", requireAdminMiddleware, (_req, res) => {
    try {
      const result = clearDlq();
      res.json({ ok: true, ...result, status: getProtocolStatus(buildProtectedResourcesList()) });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "DLQ temizlenemedi." });
    }
  });

  // Media Crawler Endpoint (Admin protected + SSRF guard -> CoreStreamEngineAdapter)
  app.post("/api/media-crawler/crawl", requireAdminMiddleware, async (req, res) => {
    try {
      const { url, importToStreams, category } = req.body || {};
      if (!url || typeof url !== "string") {
        return res.status(400).json({ ok: false, error: "Hedef URL parametresi gerekli." });
      }
      const urls = url.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean);
      for (const u of urls) {
        validatePublicHttpUrl(u);
      }
      const engine = await getCoreStreamEngine();
      const crawlRes = await engine.runCrawl({
        seedUrl: urls[0],
        category: category || "Movies",
        maxPages: 2,
        maxItems: 50,
      });
      let importedCount = 0;
      if (importToStreams !== false && crawlRes.items.length > 0) {
        const lines = ["#EXTM3U"];
        for (const item of crawlRes.items) {
          lines.push(`#EXTINF:-1 group-title="${item.subCategory || item.category}",${item.title}`);
          lines.push(item.url);
        }
        const imp = await importM3uViaCoreEngine({
          content: lines.join("\n"),
          autoActivate: true,
          forceCategory: category || undefined,
        });
        importedCount = imp.added + imp.updated;
      }
      invalidateBootstrapCache();
      res.json({
        ok: crawlRes.ok,
        media: crawlRes.items,
        importedCount,
        errors: crawlRes.errors.map((reason) => ({ reason })),
      });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e.message || String(e) });
    }
  });

  // Quarantine Action Endpoint (Admin protected, explicit approve / quarantine / delete)
  app.post("/api/quarantine/action", requireAdminMiddleware, async (req, res) => {
    try {
      const { id, action, reason } = req.body || {};
      if (!id || !action) return res.status(400).json({ ok: false, error: "id ve action parametreleri zorunludur." });
      const store = loadStore(true);
      const streams = store.user_streams || [];
      const idx = streams.findIndex((s) => s.id === id);
      if (idx === -1) return res.status(404).json({ ok: false, error: "İçerik bulunamadı." });

      if (action === "delete") {
        const removed = streams.splice(idx, 1)[0];
        if (store.home_row_items) {
          store.home_row_items = store.home_row_items.filter((item: any) => item.stream_id !== id);
        }
        store.user_streams = streams;
        saveStore(store);
        invalidateBootstrapCache();
        await recordDeletedStreams([removed]);
        await deleteStreamsFromSql([id]);
        const { logAudit } = await import("./src/lib/audit.server.ts");
        await logAudit({
          action: "quarantine.delete",
          source: "admin",
          level: "warn",
          entity: "user_streams",
          entityId: id,
          actorLabel: (req as any).adminUser?.username || "admin",
          message: `Karantinadaki içerik kalıcı silindi ve kara listeye alındı: ${removed.title}`,
        });
        return res.json({ ok: true, action: "deleted" });
      }

      if (action === "quarantine") {
        const isProtected = streams[idx].protected === true || streams[idx].manual_lock === true;
        if (isProtected && req.body?.humanApproved !== true) {
          const auditEntry = recordQuarantineGuardBlock(
            id,
            RedLineId.RULE_4_PROTECTED_RESOURCE_LOCK,
            `Kural 4 gereği korumalı kaynak (${streams[idx].title}) insan onayı olmadan karantinaya alınamadı.`,
          );
          return res.status(409).json({
            ok: false,
            error: "Kural 4: protected: true etiketli kaynak insan onayı (humanApproved: true) olmadan karantinaya alınamaz.",
            rule_triggered: RedLineId.RULE_4_PROTECTED_RESOURCE_LOCK,
            auditLog: auditEntry,
          });
        }
        streams[idx].is_active = false;
        streams[idx].status = "quarantined";
        streams[idx].manual_lock = false;
        streams[idx].protected = false;
        streams[idx].quarantine_reason = reason ? String(reason) : "manual";
        streams[idx].updated_at = new Date().toISOString();
        store.user_streams = streams;
        saveStore(store);
        invalidateBootstrapCache();
        await upsertStreamToSql(streams[idx]);
        const { logAudit } = await import("./src/lib/audit.server.ts");
        await logAudit({
          action: "quarantine.move",
          source: "admin",
          level: "warn",
          entity: "user_streams",
          entityId: id,
          actorLabel: (req as any).adminUser?.username || "admin",
          message: `Yayın karantinaya alındı: ${streams[idx].title}`,
        });
        return res.json({ ok: true, action: "quarantined", item: streams[idx] });
      }

      streams[idx].is_active = true;
      streams[idx].status = "active";
      streams[idx].quarantine_reason = null;
      streams[idx].failure_count = 0;
      streams[idx].manual_lock = true;
      streams[idx].promoted_at = new Date().toISOString();
      store.user_streams = streams;
      saveStore(store);
      invalidateBootstrapCache();
      await upsertStreamToSql(streams[idx]);

      const { logAudit } = await import("./src/lib/audit.server.ts");
      await logAudit({
        action: "quarantine.approve",
        source: "admin",
        level: "success",
        entity: "user_streams",
        entityId: id,
        actorLabel: (req as any).adminUser?.username || "admin",
        message: `Karantinadaki içerik onaylandı ve yayına alındı: ${streams[idx].title}`,
      });
      res.json({ ok: true, action: "approved", item: streams[idx] });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e.message || String(e) });
    }
  });

  // Quarantine Bulk Action Endpoint (Admin protected, safe guard against empty-id wipe)
  app.post("/api/quarantine/bulk", requireAdminMiddleware, async (req, res) => {
    try {
      const { action, ids, confirmAll } = req.body || {};
      const store = loadStore(true);
      let streams = store.user_streams || [];
      const hasIds = Array.isArray(ids) && ids.length > 0;
      if (!hasIds && confirmAll !== true) {
        return res.status(400).json({
          ok: false,
          error: "Toplu işlem için en az bir ID seçilmeli veya confirmAll=true gönderilmelidir.",
        });
      }
      const targetIds = new Set(
        hasIds
          ? ids
          : streams.filter((s: any) => !s.deleted_at && (!s.is_active || s.quarantine_reason)).map((s: any) => s.id),
      );

      if (action === "delete_all") {
        const removedRows = streams.filter((s: any) => targetIds.has(s.id));
        const beforeCount = streams.length;
        streams = streams.filter((s: any) => !targetIds.has(s.id));
        const deletedCount = beforeCount - streams.length;
        if (store.home_row_items) {
          store.home_row_items = store.home_row_items.filter((item: any) => !targetIds.has(item.stream_id));
        }
        store.user_streams = streams;
        saveStore(store);
        invalidateBootstrapCache();
        await recordDeletedStreams(removedRows);
        await deleteStreamsFromSql(Array.from(targetIds).map(String));
        return res.json({ ok: true, count: deletedCount });
      }

      if (action === "quarantine") {
        let count = 0;
        const touched: any[] = [];
        for (const s of streams) {
          if (targetIds.has(s.id)) {
            s.is_active = false;
            s.status = "quarantined";
            s.quarantine_reason = s.quarantine_reason || "manual";
            s.updated_at = new Date().toISOString();
            touched.push(s);
            count++;
          }
        }
        store.user_streams = streams;
        saveStore(store);
        invalidateBootstrapCache();
        if (touched.length > 0) {
          await upsertStreamsBatchToSql(touched).catch(() => 0);
        }
        return res.json({ ok: true, count });
      }

      let approvedCount = 0;
      const approvedRows: any[] = [];
      const nowIso = new Date().toISOString();
      for (const s of streams) {
        if (targetIds.has(s.id)) {
          s.is_active = true;
          s.status = "active";
          s.quarantine_reason = null;
          s.failure_count = 0;
          s.last_error = null;
          s.deleted_at = null;
          s.deleted_by = null;
          s.manual_lock = true;
          s.promoted_at = nowIso;
          s.updated_at = nowIso;
          approvedRows.push(s);
          approvedCount++;
        }
      }
      store.user_streams = streams;
      saveStore(store);
      invalidateBootstrapCache();
      if (approvedRows.length > 0) {
        await upsertStreamsBatchToSql(approvedRows).catch(() => 0);
      }
      const { logAudit } = await import("./src/lib/audit.server.ts");
      await logAudit({
        action: "quarantine.bulk_approve",
        source: "admin",
        level: "success",
        actorLabel: (req as any).adminUser?.username || "admin",
        message: `Karantinadan ${approvedCount} yayın toplu onaylanıp kilitlendi (tekrar karantinaya alınmaz).`,
      });
      res.json({ ok: true, count: approvedCount });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e.message || String(e) });
    }
  });

  // Autonomous Multi-Agent Network Execution (Admin protected -> CoreStreamEngineAdapter)
  app.post("/api/autonomous/run-agents", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runAgentCycle({ maxItems: 30 });
      invalidateBootstrapCache();
      res.json({
        ...result,
        totalIssuesFixed: result.healedCount + result.validatedCount,
        summaryMessage: result.message,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e.message || String(e) });
    }
  });

  // Stream Speed Test & Autonomous Server Failover Endpoint (with SSRF guard, gate & rate limit)
  app.post("/api/diagnostics/speed-test", async (req, res) => {
    try {
      const ip = getClientIp(req);
      const rl = checkIpRateLimit("speedtest", ip, 30, 60_000);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSec));
        return res.status(429).json({ ok: false, error: "Çok fazla hız testi isteği." });
      }
      const gateConfig = await getCustomerGateConfig().catch(() => ({ gateEnabled: false }));
      const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
      const custToken = extractCustomerToken(req);
      const custCheck = custToken ? await verifyCustomerToken(custToken) : null;
      if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
        return res.status(401).json({ ok: false, error: "Hız testi için giriş yapın." });
      }

      const { streamUrl, streamId, title, forceFailover, excludedUrls, category } = req.body || {};
      if (!streamUrl) {
        return res.status(400).json({ ok: false, error: "streamUrl zorunludur." });
      }
      validatePublicHttpUrl(String(streamUrl));
      const { runStreamSpeedTest } = await import("./src/lib/diagnostics.server.ts");
      const result = await runStreamSpeedTest({
        streamUrl: String(streamUrl),
        streamId: streamId ? String(streamId) : undefined,
        title: title ? String(title) : undefined,
        forceFailover: Boolean(forceFailover),
        excludedUrls: Array.isArray(excludedUrls) ? excludedUrls.map(String) : [],
        category: category ? String(category) : undefined,
      });
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e.message || String(e) });
    }
  });

  // =========================================================================
  // GOOGLE COLAB NVIDIA GPU HARDWARE ACCELERATION CENTER (ADMIN PROTECTED)
  // =========================================================================
  app.get("/api/admin/gpu/status", requireAdminMiddleware, async (_req, res) => {
    try {
      await ensureGpuBridgeToken();
      res.json({
        ...getPublicGpuCenterState(),
        errorCodesCatalog: GPU_ERROR_MESSAGES,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/gpu/config", requireAdminMiddleware, async (req, res) => {
    try {
      const next = await saveGpuConfigServer(req.body || {});
      res.json({ ok: true, config: next });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/gpu/token/rotate", requireAdminMiddleware, async (_req, res) => {
    try {
      const issued = await rotateGpuBridgeToken();
      res.json({ ok: true, ...issued });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/gpu/token/revoke", requireAdminMiddleware, async (_req, res) => {
    try {
      await revokeGpuBridgeToken();
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/gpu/test", requireAdminMiddleware, async (req, res) => {
    try {
      const workerUrl = typeof req.body?.workerUrl === "string" ? req.body.workerUrl.trim() : undefined;
      const smokeTest = req.body?.smokeTest !== false;
      const conn = await checkColabConnection(workerUrl);
      const report = await detectColabGpuAndNvenc(workerUrl, smokeTest);
      res.json({ ok: true, connection: conn, report });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/gpu/jobs", requireAdminMiddleware, async (req, res) => {
    try {
      const body = req.body || {};
      if (!body.sourceUrl || typeof body.sourceUrl !== "string") {
        return res.status(400).json({ ok: false, error: "sourceUrl parametresi zorunludur." });
      }
      const record = await dispatchGpuBatchJob({
        jobId: body.jobId ? String(body.jobId) : undefined,
        sourceUrl: body.sourceUrl,
        title: body.title ? String(body.title) : undefined,
        codec: body.codec === "hevc_nvenc" ? "hevc_nvenc" : "h264_nvenc",
        useNvdec: body.useNvdec !== false,
        preserveSourceResolution: body.preserveSourceResolution !== false,
        allowSoftwareFallback: Boolean(body.allowSoftwareFallback === true),
      });
      res.json({ ok: record.status === "completed", job: record });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/admin/gpu/script", requireAdminMiddleware, (_req, res) => {
    res.json({ ok: true, filename: "colab_gpu_worker.py", script: getColabWorkerScriptSource() });
  });

  app.get("/api/admin/gpu/colab-cell", requireAdminMiddleware, async (req, res) => {
    try {
      const fwdProto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
      const fwdHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
      const origin = fwdHost ? `${fwdProto}://${fwdHost}` : "";
      const payload = await buildReadyColabCellSnippet(origin);
      res.json({ ok: true, ...payload });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/admin/gpu/logs", requireAdminMiddleware, async (req, res) => {
    try {
      const limit = Math.min(350, Math.max(20, Number(req.query?.limit) || 120));
      const store = loadStore();
      const serverLogs = (store.audit_logs || [])
        .filter((l: any) => l?.source === "gpu_center" || String(l?.action || "").startsWith("gpu."))
        .slice(0, 30)
        .reverse()
        .map((l: any) => ({
          ts: l.created_at || new Date().toISOString(),
          time: String(l.created_at || "").slice(11, 19) || new Date().toISOString().slice(11, 19),
          level: l.level === "error" ? "ERR" : l.level === "warn" ? "WARN" : "CLOUD",
          message: l.message || l.action || "",
        }));

      const state = getPublicGpuCenterState();
      if (!state.config.workerUrl) {
        return res.json({
          ok: true,
          reachable: false,
          tunnelUrl: null,
          tunnelStatus: "waiting",
          logs: serverLogs,
          error: "Colab işçi URL adresi henüz bağlı değil.",
        });
      }

      const remote = await fetchColabWorkerLogs(state.config.workerUrl, limit);
      const merged = remote.ok && remote.logs.length > 0 ? remote.logs : [...serverLogs, ...(remote.logs || [])];
      return res.json({
        ...remote,
        logs: merged,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, reachable: false, logs: [], error: e?.message || String(e) });
    }
  });

  // Bearer-authenticated auto-handshake endpoint called by colab_gpu_worker.py when quick tunnel starts
  app.post("/api/public/gpu/colab-register", async (req, res) => {
    try {
      const rl = checkIpRateLimit("colab_register", getClientIp(req), 15, 60_000);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSec));
        return res.status(429).json({ ok: false, error: "Çok fazla Colab kayıt denemesi. Lütfen bekleyin." });
      }
      const token = extractBearerToken(req);
      const workerUrl = typeof req.body?.workerUrl === "string" ? req.body.workerUrl : "";
      const result = await registerColabWorkerFromHandshake(token || "", workerUrl);
      if (!result.ok) {
        return res.status(result.status).json({ ok: false, error: result.error });
      }
      res.json({ ok: true, config: result.config, report: result.report });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  // Smart Tools Runner Endpoint (Admin protected)
  app.post("/api/smart-tools/run", requireAdminMiddleware, async (req, res) => {
    try {
      const { action, minHeight, limit } = req.body || {};
      const { logAudit } = await import("./src/lib/audit.server.ts");

      if (action === "ai-categorize") {
        const { detectOriginAndSubCategory } = await import("./src/lib/media-classifier.ts");
        const store = loadStore();
        const streams = store.user_streams || [];
        let updatedCount = 0;
        let trCount = 0;
        let foreignCount = 0;
        let newsCount = 0;

        for (const s of streams) {
          if (s.deleted_at) continue;
          if (s.manual_lock === true) {
            if (!s.is_foreign) trCount++;
            else foreignCount++;
            continue;
          }
          const srcUrl = String(s.source_url || "");
          const isLinearHls = /\.m3u8(\?|$)/i.test(srcUrl) && !/youtube\.com|youtu\.be|\.mp4(\?|$)/i.test(srcUrl);
          const isCuratedVod = typeof s.id === "string" && (s.id.startsWith("tr-dizi-") || s.id.startsWith("series-"));
          if ((s.category === "Movies" || s.category === "Series" || s.category === "TV Programs") && (!isLinearHls || isCuratedVod || s.category === "TV Programs")) {
            continue;
          }
          const safeGroup = /^(ulusal|dizi kanalları|yabancı tv)$/i.test(s.channel_group || "") ? "" : s.channel_group;
          const resCls = detectOriginAndSubCategory(s.title, s.source_url, safeGroup);
          const nextCat = isLinearHls && (s.category === "Movies" || s.category === "Series") ? "Live TV" : s.category;
          const nextSub =
            nextCat === "Radio"
              ? resCls.isForeign
                ? "Yabancı Radyo"
                : "Ulusal Radyo"
              : resCls.subCategory;
          const nextCountry =
            resCls.country ||
            (resCls.isForeign && s.country && s.country !== "Türkiye" ? s.country : null);
          const nextGroup =
            resCls.isForeign && /^(ulusal|dizi kanalları)$/i.test(s.channel_group || "")
              ? "Genel"
              : s.channel_group;

          const changed =
            s.category !== nextCat ||
            s.is_foreign !== resCls.isForeign ||
            s.country !== nextCountry ||
            s.sub_category !== nextSub ||
            s.channel_group !== nextGroup;
          if (changed) {
            s.category = nextCat;
            if (nextCat === "Live TV") s.stream_type = "HLS";
            s.is_foreign = resCls.isForeign;
            s.country = nextCountry;
            s.sub_category = nextSub;
            s.channel_group = nextGroup;
            s.updated_at = new Date().toISOString();
            updatedCount++;
          }
          if (!resCls.isForeign) trCount++;
          else foreignCount++;
          if (nextSub === "Haber" || nextSub === "Yabancı Haber") newsCount++;
        }
        store.user_streams = streams;
        saveStore(store);
        invalidateBootstrapCache();

        const aiReview = await callNvidiaNimTask({
          task: "categorize",
          prompt: `TG NexoRA TV katalog sınıflandırması tamamlandı: ${updatedCount} kayıt güncellendi, toplam ${trCount} Türk/Ulusal, ${foreignCount} Yabancı, ${newsCount} Haber kanalı. Tek kısa Türkçe doğrulama notu yaz.`,
          systemInstruction: "Sen katalog & kategori doğrulama ajanısın. Yalnızca 1 kısa Türkçe özet cümlesi yaz.",
          timeoutMs: 5500,
          maxTokens: 120,
        }).catch(() => null);

        await logAudit({
          action: "smart.categorize",
          source: "smart_tools",
          level: "success",
          message: `AI kanal sınıflandırması tamamlandı: ${updatedCount} kanal güncellendi (${trCount} Türk, ${foreignCount} Yabancı)${aiReview?.ok ? ` · ${aiReview.model}` : ""}.`,
        });

        return res.json({
          ok: true,
          summary: `AI Kanal Sınıflandırması Tamamlandı · ${updatedCount} kayıt yeniden düzenlendi · Toplam ${trCount} Türk/Ulusal, ${foreignCount} Yabancı, ${newsCount} Haber kanalı net olarak ayrıştırıldı.`,
          updated: updatedCount,
          trCount,
          foreignCount,
          ...(aiReview?.ok && aiReview.text ? { aiModel: aiReview.model, aiSummary: aiReview.text } : {}),
        });
      }

      if (action === "quarantine-sweep") {
        const engine = await getCoreStreamEngine();
        const heal = await engine.runSelfHeal();
        const store = loadStore();
        const streams = store.user_streams || [];
        let quarantined = 0;
        for (const s of streams) {
          if (s.deleted_at || s.manual_lock === true) continue;
          const fails = Number(s.failure_count || 0);
          if ((s.status === "dead" && fails >= 3) || fails >= 3) {
            if (s.is_active !== false) {
              s.is_active = false;
              s.quarantine_reason = "link_health_failed";
              s.updated_at = new Date().toISOString();
              quarantined++;
            }
          }
        }
        store.user_streams = streams;
        saveStore(store);
        invalidateBootstrapCache();

        await logAudit({
          action: "smart.quarantine_sweep",
          source: "smart_tools",
          level: "info",
          message: `Karantina taraması: ${heal.recovered} çalışan yayın kurtarıldı, ${quarantined} kesin bozuk link karantinaya alındı.`,
        });

        return res.json({
          ok: true,
          quarantined,
          restored: heal.recovered,
          summary: `Core Stream Engine taraması tamamlandı: ${heal.recovered} çalışan yayın kurtarıldı, ${quarantined} bozuk link karantinaya alındı.`,
        });
      }

      if (action === "normalize") {
        const { runNormalizer } = await import("./src/lib/normalizer.server.ts");
        const r = await runNormalizer(limit || 40);
        invalidateBootstrapCache();
        return res.json({
          ok: true,
          summary: `İsim temizleme bitti · ${r.updated}/${r.scanned} kayıt düzeltildi · ${r.logosMatched} logo eşlendi`,
          samples: r.samples?.map((s) => `${s.from} → ${s.to}`) || [],
        });
      }

      if (action === "heal") {
        const engine = await getCoreStreamEngine();
        const r = await engine.runSelfHeal();
        invalidateBootstrapCache();
        return res.json({
          ok: r.ok,
          summary: `Onarma bitti · ${r.checked} kontrol · ${r.recovered} onarıldı · ${r.quarantined} karantina`,
          samples: [],
        });
      }

      if (action === "dedupe") {
        const engine = await getCoreStreamEngine();
        const r = await engine.runSelfHeal();
        invalidateBootstrapCache();
        return res.json({
          ok: r.ok,
          summary: `Bakım bitti · ${r.checked} kayıt · ${r.deduped} birleştirildi`,
          samples: [],
        });
      }

      if (action === "quality") {
        const { runQualitySweep } = await import("./src/lib/quality.server.ts");
        const r = await runQualitySweep(limit || 40, minHeight || 1080);
        invalidateBootstrapCache();
        return res.json({
          ok: true,
          summary: `Kalite taraması · ${r.checked} yayın · ${r.measured} ölçüldü · ${r.hd1080Count} adet 1080p+ önceliklendirildi`,
          samples: [],
        });
      }

      if (action === "meta") {
        const { runMetaEnrichment } = await import("./src/lib/metadata.server.ts");
        const r = await runMetaEnrichment(20);
        invalidateBootstrapCache();
        return res.json({
          ok: true,
          summary: `Meta-veri zenginleştirme · ${r.updated}/${r.scanned} içerik zenginleştirildi (${r.source})`,
          samples: [],
        });
      }

      if (action === "import-raw-m3u") {
        const { content, category: chosenCategory, enableAiVision } = req.body || {};
        if (!content || typeof content !== "string") {
          return res.status(400).json({ ok: false, error: "Metin içeriği gerekli." });
        }
        const secScan = scanUploadedContent(content, { checkUrls: false });
        if (!secScan.safe) {
          return res.status(400).json({ ok: false, error: secScan.reason || "Güvenlik taraması başarısız." });
        }

        const result = await importM3uViaCoreEngine({
          content,
          autoActivate: true,
          forceCategory: chosenCategory || undefined,
        });
        invalidateBootstrapCache();

        await logAudit({
          action: "smart.import_raw",
          source: "smart_tools",
          level: result.failed > 0 ? "warn" : "success",
          message: result.summary,
        });

        return res.json(result);
      }

      res.status(400).json({ ok: false, error: "Bilinmeyen akıllı araç eylemi" });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e.message || String(e) });
    }
  });

  // M3U / M3U8 Direct Import Endpoint (Admin protected + Malware Scan + Visual AI Channel Recognition + Atomic Sync)
  app.post("/api/import-m3u", requireAdminMiddleware, async (req, res) => {
    try {
      const { text, url, filename, autoActivate, forceCategory, enableAiVision, analyzeAllWithVision } = req.body || {};
      let content = text;
      if (!content && url) {
        validatePublicHttpUrl(String(url));
        const uaCandidates = ["VLC/3.0.18 LibVLC/3.0.18", "Mozilla/5.0 TG-NexoRA-TV"];
        let lastErr: Error | null = null;
        for (const ua of uaCandidates) {
          try {
            const upstream = await fetchUpstreamWithTlsFallback(String(url), {
              headers: { "User-Agent": ua },
              timeoutMs: 25_000,
              maxRedirects: 8,
            });
            if (!upstream.ok) {
              lastErr = new Error(`URL indirilemedi: HTTP ${upstream.status}`);
              continue;
            }
            const body = await upstream.text();
            if (body && body.trim().length > 0) {
              content = body;
              break;
            }
          } catch (err: any) {
            lastErr = err instanceof Error ? err : new Error(String(err));
          }
        }
        if (!content) {
          throw lastErr || new Error("URL indirilemedi");
        }
      }
      if (!content || typeof content !== "string") {
        return res.status(400).json({ ok: false, error: "Geçerli bir M3U8/M3U içeriği veya URL sağlanmadı." });
      }

      const secScan = scanUploadedContent(content, { filename, checkUrls: false });
      if (!secScan.safe) {
        return res.status(400).json({ ok: false, error: secScan.reason || "Güvenlik taraması dosyayı reddetti." });
      }

      const result = await importM3uViaCoreEngine({
        content,
        autoActivate: autoActivate !== false,
        forceCategory: forceCategory || undefined,
      });

      if (result.count === 0 && result.failed > 0) {
        return res.status(400).json({
          ...result,
          ok: false,
          error: result.errors[0]?.reason || "İçerikte geçerli bir #EXTINF veya akış linki bulunamadı.",
        });
      }

      invalidateBootstrapCache();

      const { logAudit } = await import("./src/lib/audit.server.ts");
      await logAudit({
        action: "m3u.import",
        source: "admin",
        level: result.failed > 0 ? "warn" : "success",
        actorLabel: (req as any).adminUser?.username || "admin",
        message: `M3U8 içeriği içe aktarıldı: ${result.summary}`,
      });

      return res.json(result);
    } catch (e: any) {
      return res.status(400).json({ ok: false, error: e.message || String(e) });
    }
  });

  // Visual AI Channel Recognition Endpoint (Live frame capture + Gemini Vision + logo matching)
  app.post("/api/admin/m3u/analyze-vision", requireAdminMiddleware, async (req, res) => {
    try {
      const { streamIds, onlyUnnamed = true, limit = 20 } = req.body || {};
      const store = loadStore(true);
      const list = Array.isArray(store.user_streams) ? store.user_streams : [];
      const idSet = Array.isArray(streamIds) && streamIds.length > 0 ? new Set(streamIds.map(String)) : null;

      const targets = list
        .filter((s: any) => !s.deleted_at && s.source_url)
        .filter((s: any) => {
          if (idSet) return idSet.has(s.id);
          if (!onlyUnnamed) return s.category === "Live TV";
          return /^(yayın|yayin|kanal|channel|port|stream|live)\s*(port\s*)?\d+/i.test(String(s.title || "").trim());
        })
        .slice(0, Math.min(50, Math.max(1, Number(limit) || 20)));

      let analyzed = 0;
      let identified = 0;
      let captured = 0;
      const results: any[] = [];
      const now = new Date().toISOString();

      const engine = await getCoreStreamEngine();
      for (const item of targets) {
        const resolved = engine.resolveChannel(item.source_url, item.title);
        analyzed++;
        if (resolved && resolved.confidence >= 0.6) {
          identified++;
          item.title = resolved.title;
          item.normalized_title = resolved.title.toLowerCase();
          item.category = resolved.category || item.category;
          if (resolved.country) item.country = resolved.country;
          item.ai_confidence = resolved.confidence;
        }
        item.updated_at = now;
        results.push({
          id: item.id,
          title: item.title,
          subCategory: item.sub_category,
          logoUrl: item.logo_url,
          aiUsed: Boolean(resolved && resolved.confidence >= 0.6),
          captured: false,
        });
      }

      if (analyzed > 0) {
        saveStore(store);
        await upsertStreamsBatchToSql(targets).catch(() => 0);
        invalidateBootstrapCache();
      }

      return res.json({
        ok: true,
        analyzed,
        identified,
        captured,
        results,
        summary: `${analyzed} yayın tarandı (${captured} canlı kare, ${identified} AI kanal tanıma).`,
      });
    } catch (e: any) {
      return res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  // Audit Logs API Endpoint (Admin protected)
  app.get("/api/audit-logs", requireAdminMiddleware, (_req, res) => {
    try {
      const store = loadStore();
      const logs = (store.audit_logs || []).slice(-200).reverse();
      res.json(logs);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/audit-logs", requireAdminMiddleware, async (req, res) => {
    try {
      const { action, message, level, source, entity, entityId } = req.body || {};
      const { logAudit } = await import("./src/lib/audit.server.ts");
      await logAudit({
        action: action || "system.log",
        message: message || "Log kaydı",
        level: level || "info",
        source: source || "admin",
        entity: entity || undefined,
        entityId: entityId || undefined,
        actorLabel: (req as any).adminUser?.username || "admin",
      });
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/audit-logs/clear", requireAdminMiddleware, (_req, res) => {
    try {
      const store = loadStore();
      store.audit_logs = [];
      saveStore(store);
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // =========================================================================
  // CUSTOMER SUBSCRIPTION & REAL-TIME EXPIRATION CUTOFF ENDPOINTS
  // =========================================================================
  app.get("/api/customer/me", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const gateConfig = await getCustomerGateConfig();
      const token = extractCustomerToken(req);
      if (!token) {
        return res.json({
          gateEnabled: gateConfig.gateEnabled,
          authenticated: false,
          expired: false,
          suspended: false,
          contactMessage: gateConfig.contactMessage,
          renewalUrl: gateConfig.renewalUrl,
          renewalPhone: gateConfig.renewalPhone,
          customer: null,
        });
      }
      const checked = await verifyCustomerToken(token);
      return res.json({
        gateEnabled: gateConfig.gateEnabled,
        authenticated: checked.valid,
        expired: checked.expired,
        suspended: checked.suspended,
        reason: checked.reason,
        contactMessage: gateConfig.contactMessage,
        renewalUrl: gateConfig.renewalUrl,
        renewalPhone: gateConfig.renewalPhone,
        customer: checked.customer ? sanitizeCustomerForClient(checked.customer) : null,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/customer/login", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      const ip = getClientIp(req);
      const lock = checkCustomerLoginLockout(ip);
      if (lock.locked) {
        res.setHeader("Retry-After", String(lock.retryAfterSec));
        return res.status(429).json({
          ok: false,
          error: `Çok fazla başarısız giriş denemesi. ${Math.ceil(lock.retryAfterSec / 60)} dakika sonra tekrar deneyin.`,
        });
      }

      const { code, username, password, firebaseIdToken, deviceLabel } = req.body || {};
      const hasCode = typeof code === "string" && code.trim().length > 0;
      const hasCreds = typeof username === "string" && username.trim().length > 0 && typeof password === "string" && password.length > 0;
      const hasFirebase = typeof firebaseIdToken === "string" && firebaseIdToken.trim().length > 0;
      if (!hasCode && !hasCreds && !hasFirebase) {
        return res.status(400).json({ ok: false, error: "Giriş kodu, kullanıcı adı/şifre veya Google doğrulaması gereklidir." });
      }

      let verifiedUid: string | undefined;
      let verifiedEmail: string | undefined;

      if (hasFirebase) {
        const { adminAuth } = await import("./src/lib/firebase-admin.ts");
        const { getOrCreateUser } = await import("./src/db/users.ts");
        const decoded = await adminAuth.verifyIdToken(String(firebaseIdToken).trim());
        if (!decoded.email_verified || !decoded.email) {
          recordFailedCustomerLogin(ip);
          return res.status(401).json({
            ok: false,
            error: "Google hesabınızın e-posta adresi doğrulanmış olmalıdır.",
          });
        }
        verifiedUid = decoded.uid;
        verifiedEmail = decoded.email;
        await getOrCreateUser(verifiedUid, verifiedEmail, decoded.name).catch(() => {});
      }

      const result = await loginCustomer({
        code,
        username,
        password,
        firebaseUid: verifiedUid,
        firebaseEmail: verifiedEmail,
        deviceLabel: typeof deviceLabel === "string" ? deviceLabel.slice(0, 80) : undefined,
        ipAddress: ip,
      });
      if (!result.ok) {
        const fail = recordFailedCustomerLogin(ip);
        if (fail.locked) {
          res.setHeader("Retry-After", String(fail.retryAfterSec));
          return res.status(429).json({
            ok: false,
            error: `Çok fazla başarısız giriş denemesi. ${Math.ceil(fail.retryAfterSec / 60)} dakika sonra tekrar deneyin.`,
          });
        }
        return res.status(result.status).json(result);
      }

      clearCustomerLoginFailures(ip);
      setCustomerSessionCookie(req, res, result.token, result.customer.expiresAt);
      res.json({ ok: true, customer: sanitizeCustomerForClient(result.customer) });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Müşteri girişi başarısız." });
    }
  });

  app.post("/api/customer/logout", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!verifySameOriginMutation(req)) {
      return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
    }
    const token = extractCustomerToken(req);
    await logoutCustomerToken(token);
    clearCustomerSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post("/api/customer/authorize-play", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const gateConfig = await getCustomerGateConfig();
      const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
      if (adminPayload) return res.json({ allowed: true });

      const token = extractCustomerToken(req);
      if (!token) {
        if (!gateConfig.gateEnabled) return res.json({ allowed: true });
        return res.status(401).json({
          allowed: false,
          expired: false,
          reason: "İzlemek için müşteri üyelik kodu ile giriş yapın.",
        });
      }
      const checked = await verifyCustomerToken(token);
      if (!checked.valid || !checked.customer) {
        return res.status(403).json({
          allowed: false,
          expired: checked.expired,
          suspended: checked.suspended,
          reason: checked.reason || "Üyelik süreniz doldu. Yeni üyelik alın.",
        });
      }
      const streamId = req.body?.streamId;
      const requestedCategory = typeof req.body?.category === "string" ? req.body.category.trim() : "";
      const requestedSubCategory = typeof req.body?.subCategory === "string" ? req.body.subCategory.trim() : "";
      const channelId = typeof req.body?.channelId === "string" ? req.body.channelId.trim() : "";

      if ((channelId && !streamId) || /tg\s*tv/i.test(requestedCategory)) {
        if (!isFeatureAllowedForCustomer(checked.customer, "tgtv")) {
          return res.status(403).json({
            allowed: false,
            expired: false,
            reason: `TG NexoRA TV 7/24 kanalları mevcut "${checked.customer.packageName}" paketinizde yer almıyor.`,
          });
        }
      } else if (streamId) {
        const store = loadStore();
        const found = (store.user_streams || []).find((s: any) => s.id === streamId);
        if (found) {
          if (!isStreamAllowedForCustomer(found, checked.customer)) {
            return res.status(403).json({
              allowed: false,
              expired: false,
              reason: `Bu kanal (${found.sub_category || found.category}) mevcut "${checked.customer.packageName}" paketinizde yer almıyor.`,
            });
          }
        } else if (requestedCategory) {
          const normalizedCat =
            requestedCategory === "Dizi"
              ? "Series"
              : requestedCategory === "Film"
                ? "Movies"
                : requestedCategory === "Radyo"
                  ? "Radio"
                  : requestedCategory === "TV Programı"
                    ? "TV Programs"
                    : "Live TV";
          if (
            !isStreamAllowedForCustomer(
              { category: normalizedCat, sub_category: requestedSubCategory || undefined },
              checked.customer,
            )
          ) {
            return res.status(403).json({
              allowed: false,
              expired: false,
              reason: `Bu içerik (${requestedSubCategory || requestedCategory}) mevcut "${checked.customer.packageName}" paketinizde yer almıyor.`,
            });
          }
        }
      } else if (requestedCategory) {
        const normalizedCat =
          requestedCategory === "Dizi"
            ? "Series"
            : requestedCategory === "Film"
              ? "Movies"
              : requestedCategory === "Radyo"
                ? "Radio"
                : requestedCategory === "TV Programı"
                  ? "TV Programs"
                  : "Live TV";
        if (
          !isStreamAllowedForCustomer(
            { category: normalizedCat, sub_category: requestedSubCategory || undefined },
            checked.customer,
          )
        ) {
          return res.status(403).json({
            allowed: false,
            expired: false,
            reason: `Bu kategori (${requestedSubCategory || requestedCategory}) mevcut "${checked.customer.packageName}" paketinizde yer almıyor.`,
          });
        }
      }
      return res.json({ allowed: true, customer: sanitizeCustomerForClient(checked.customer) });
    } catch (e: any) {
      res.status(500).json({ allowed: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/admin/customers", requireAdminMiddleware, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const [custs, pkgs, gateConfig] = await Promise.all([
        listCustomers(),
        ensureDefaultPackages(),
        getCustomerGateConfig(),
      ]);
      res.json({
        ok: true,
        customers: custs,
        packages: pkgs,
        gateConfig,
        sqlConfigured: isSqlConfigured(),
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/customers", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const body = req.body || {};
      if (!body.fullName || String(body.fullName).trim().length < 2) {
        return res.status(400).json({ ok: false, error: "Müşteri adı zorunludur." });
      }
      const created = await createCustomer({
        fullName: String(body.fullName),
        username: body.username,
        password: body.password,
        email: body.email,
        phone: body.phone,
        uid: body.uid,
        packageName: String(body.packageName || "Standart"),
        durationDays: Number(body.durationDays || 30),
        unlimited: Boolean(body.unlimited),
        expiresAt: body.expiresAt,
        allowedCategories: Array.isArray(body.allowedCategories) ? body.allowedCategories : ["Live TV", "Movies", "Series", "Radio"],
        allowedSubCategories: Array.isArray(body.allowedSubCategories) ? body.allowedSubCategories : [],
        allowedFeatures: Array.isArray(body.allowedFeatures) ? body.allowedFeatures : [],
        maxDevices: Number(body.maxDevices || 2),
        notes: body.notes,
      });
      res.json({ ok: true, customer: created });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.patch("/api/admin/customers/:id", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ ok: false, error: "Geçersiz müşteri kimliği." });
      }
      const body = req.body || {};
      const patch: Record<string, unknown> = {};
      if (body.fullName !== undefined) patch.fullName = body.fullName;
      if (body.username !== undefined) patch.username = body.username;
      if (body.password !== undefined) patch.password = body.password;
      if (body.email !== undefined) patch.email = body.email;
      if (body.phone !== undefined) patch.phone = body.phone;
      if (body.packageName !== undefined) patch.packageName = body.packageName;
      if (body.status !== undefined) patch.status = body.status;
      if (body.unlimited !== undefined) patch.unlimited = Boolean(body.unlimited);
      if (body.expiresAt !== undefined) patch.expiresAt = body.expiresAt;
      if (body.allowedCategories !== undefined) patch.allowedCategories = body.allowedCategories;
      if (body.allowedSubCategories !== undefined) patch.allowedSubCategories = body.allowedSubCategories;
      if (body.allowedFeatures !== undefined) patch.allowedFeatures = body.allowedFeatures;
      if (body.maxDevices !== undefined) patch.maxDevices = body.maxDevices;
      if (body.notes !== undefined) patch.notes = body.notes;
      const updated = await updateCustomer(id, patch as any);
      if (!updated) return res.status(404).json({ ok: false, error: "Müşteri bulunamadı." });
      res.json({ ok: true, customer: updated });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/customers/:id/extend", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ ok: false, error: "Geçersiz müşteri kimliği." });
      }
      const days = Math.min(36500, Math.max(1, Number(req.body?.days || 30)));
      const updated = await extendCustomerSubscription(id, days);
      if (!updated) return res.status(404).json({ ok: false, error: "Müşteri bulunamadı." });
      res.json({ ok: true, customer: updated });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/customers/:id/expire-now", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ ok: false, error: "Geçersiz müşteri kimliği." });
      }
      const updated = await expireCustomerNow(id);
      if (!updated) return res.status(404).json({ ok: false, error: "Müşteri bulunamadı." });
      res.json({ ok: true, customer: updated });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.delete("/api/admin/customers/:id", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ ok: false, error: "Geçersiz müşteri kimliği." });
      }
      const ok = await deleteCustomer(id);
      res.json({ ok });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/customers/:id/impersonate", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ ok: false, error: "Geçersiz müşteri kimliği." });
      }
      const issued = await issueCustomerSessionById(id, "Yönetici Test Oturumu", getClientIp(req));
      if (!issued.ok) {
        return res.status(issued.status).json({ ok: false, error: issued.error });
      }
      setCustomerSessionCookie(req, res, issued.token, issued.customer.expiresAt);
      res.json({ ok: true, customer: sanitizeCustomerForClient(issued.customer) });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/packages", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      const pkg = await savePackage(req.body || {});
      invalidateBootstrapCache();
      res.json({ ok: true, package: pkg });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.delete("/api/admin/packages/:id", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ ok: false, error: "Geçersiz paket kimliği." });
      }
      const ok = await deletePackage(id);
      invalidateBootstrapCache();
      res.json({ ok });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/packages/:id/sync-customers", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ ok: false, error: "Geçersiz paket kimliği." });
      }
      const previousName = typeof req.body?.previousName === "string" ? req.body.previousName : undefined;
      const updatedCount = await applyPackageUpdatesToCustomers(id, previousName);
      invalidateBootstrapCache();
      res.json({ ok: true, updatedCount });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/customer-gate-config", requireAdminMiddleware, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const config = await setCustomerGateConfig(req.body || {});
      invalidateBootstrapCache();
      res.json({ ok: true, gateConfig: config });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  // =========================================================================
  // FULL ADMIN CONSOLE REST APIS (REPLACES ALL BROKEN useServerFn CALLS)
  // =========================================================================
  app.post("/api/admin/streams/search", requireAdminMiddleware, (req, res) => {
    const store = loadStore();
    const { q, category, country, subCategory, origin, status, offset = 0, limit = 60 } = req.body || {};
    let list = (store.user_streams || []).filter((s: any) => !s.deleted_at);
    if (q) {
      const ql = String(q).toLowerCase();
      list = list.filter((s: any) => String(s.title || "").toLowerCase().includes(ql));
    }
    if (category) list = list.filter((s: any) => s.category === category);
    if (country === "__none") list = list.filter((s: any) => !s.country);
    else if (country) list = list.filter((s: any) => s.country === country);
    if (subCategory === "__none") list = list.filter((s: any) => !s.sub_category);
    else if (subCategory) list = list.filter((s: any) => s.sub_category === subCategory);
    if (origin === "local") list = list.filter((s: any) => !s.is_foreign);
    if (origin === "foreign") list = list.filter((s: any) => Boolean(s.is_foreign));
    if (status === "active") list = list.filter((s: any) => s.is_active !== false);
    if (status === "quarantine") list = list.filter((s: any) => s.is_active === false);

    list.sort((a: any, b: any) => {
      const fa = a.is_foreign ? 1 : 0;
      const fb = b.is_foreign ? 1 : 0;
      if (fa !== fb) return fa - fb;
      return String(a.title || "").localeCompare(String(b.title || ""), "tr");
    });

    const total = list.length;
    const off = Math.max(0, Number(offset) || 0);
    const lim = Math.min(250, Math.max(1, Number(limit) || 60));
    const slice = list.slice(off, off + lim).map((r: any) => ({
      id: r.id,
      title: r.title,
      sourceUrl: r.source_url,
      category: r.category,
      subCategory: r.sub_category || undefined,
      streamType: r.stream_type || "HLS",
      posterUrl: r.poster_url || r.logo_url || r.thumbnail_url || undefined,
      logoUrl: r.logo_url || undefined,
      thumbnailUrl: r.thumbnail_url || undefined,
      backdropUrl: r.backdrop_url || undefined,
      description: r.description || undefined,
      channelGroup: r.channel_group || undefined,
      sortOrder: r.sort_order ?? 0,
      tags: Array.isArray(r.tags) ? r.tags : [],
      status: r.status || "unknown",
      failureCount: r.failure_count ?? 0,
      lastCheckedAt: r.last_checked_at || undefined,
      lastError: r.last_error || undefined,
      referer: r.referer || undefined,
      origin: r.origin || undefined,
      seriesTitle: r.series_title || undefined,
      season: r.season ?? undefined,
      episode: r.episode ?? undefined,
      publishedAt: r.published_at || undefined,
      country: r.country || undefined,
      isForeign: Boolean(r.is_foreign),
      isActive: r.is_active !== false,
      backupUrls: Array.isArray(r.backup_urls) ? r.backup_urls : undefined,
      quarantineReason: r.quarantine_reason || undefined,
      manualLock: Boolean(r.manual_lock),
    }));
    res.json({ items: slice, total });
  });

  app.get("/api/admin/streams/facets", requireAdminMiddleware, (_req, res) => {
    const store = loadStore();
    const list = (store.user_streams || []).filter((s: any) => !s.deleted_at);
    const cMap = new Map<string, number>();
    const sMap = new Map<string, number>();
    for (const s of list) {
      if (s.country) cMap.set(s.country, (cMap.get(s.country) || 0) + 1);
      if (s.sub_category) sMap.set(s.sub_category, (sMap.get(s.sub_category) || 0) + 1);
    }
    const toSorted = (m: Map<string, number>) =>
      Array.from(m.entries())
        .map(([value, n]) => ({ value, n }))
        .sort((a, b) => b.n - a.n);
    res.json({ countries: toSorted(cMap), subCategories: toSorted(sMap) });
  });

  app.post("/api/admin/streams/save", requireAdminMiddleware, async (req, res) => {
    try {
      const b = req.body || {};
      const title = String(b.title || "").trim();
      const sourceUrl = String(b.sourceUrl || "").trim();
      if (!title || !sourceUrl) return res.status(400).json({ ok: false, error: "Başlık ve akış URL zorunludur." });
      validatePublicHttpUrl(sourceUrl);
      const cls = classify(title, sourceUrl, b.channelGroup || undefined);
      const store = loadStore(true);
      const existing = store.user_streams || [];
      const now = new Date().toISOString();
      const idx = existing.findIndex((s: any) => s.source_url === sourceUrl);
      const row = {
        id: idx >= 0 ? existing[idx].id : `strm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        normalized_title: title.toLowerCase(),
        source_url: sourceUrl,
        category: b.category || cls.category,
        sub_category: b.subCategory || cls.subCategory || null,
        stream_type: cls.streamType,
        poster_url: b.posterUrl || null,
        logo_url: b.posterUrl || null,
        backdrop_url: b.backdropUrl || null,
        description: b.description || null,
        channel_group: b.channelGroup || null,
        country: cls.country,
        is_foreign: cls.isForeign,
        referer: b.referer || null,
        tags: cls.tags,
        published_at: now,
        is_active: true,
        status: "active",
        manual_lock: true,
        quarantine_reason: null,
        failure_count: 0,
        sort_order: idx >= 0 ? existing[idx].sort_order ?? 0 : 0,
        deleted_at: null,
        created_at: idx >= 0 ? existing[idx].created_at : now,
        updated_at: now,
      };
      if (idx >= 0) existing[idx] = { ...existing[idx], ...row };
      else existing.unshift(row);
      store.user_streams = existing;
      saveStore(store);
      invalidateBootstrapCache();
      await upsertStreamToSql(row);
      res.json({ ok: true, stream: row });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/streams/edit-full", requireAdminMiddleware, async (req, res) => {
    try {
      const b = req.body || {};
      const store = loadStore(true);
      const idx = (store.user_streams || []).findIndex((s: any) => s.id === b.id);
      if (idx === -1) return res.status(404).json({ ok: false, error: "Yayın bulunamadı." });
      if (b.sourceUrl) validatePublicHttpUrl(String(b.sourceUrl));
      const cur = store.user_streams[idx];
      const next = {
        ...cur,
        title: b.title !== undefined ? String(b.title).trim() : cur.title,
        category: b.category !== undefined ? b.category : cur.category,
        sub_category: b.subCategory !== undefined ? b.subCategory || null : cur.sub_category,
        country: b.country !== undefined ? b.country || null : cur.country,
        is_foreign: b.isForeign !== undefined ? Boolean(b.isForeign) : cur.is_foreign,
        is_active: b.isActive !== undefined ? Boolean(b.isActive) : cur.is_active,
        quarantine_reason: b.isActive ? null : cur.quarantine_reason,
        poster_url: b.posterUrl !== undefined ? b.posterUrl || null : cur.poster_url,
        logo_url: b.posterUrl !== undefined ? b.posterUrl || null : cur.logo_url,
        source_url: b.sourceUrl !== undefined ? String(b.sourceUrl).trim() : cur.source_url,
        series_title: b.seriesTitle !== undefined ? b.seriesTitle || null : cur.series_title,
        season: b.season !== undefined ? b.season : cur.season,
        episode: b.episode !== undefined ? b.episode : cur.episode,
        description: b.description !== undefined ? b.description || null : cur.description,
        manual_lock: b.manualLock ?? true,
        updated_at: new Date().toISOString(),
      };
      store.user_streams[idx] = next;
      saveStore(store);
      invalidateBootstrapCache();
      await upsertStreamToSql(next);
      res.json({ ok: true });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/streams/hot-swap", requireAdminMiddleware, async (req, res) => {
    try {
      const { id, sourceUrl } = req.body || {};
      validatePublicHttpUrl(String(sourceUrl || ""));
      const store = loadStore(true);
      const idx = (store.user_streams || []).findIndex((s: any) => s.id === id);
      if (idx === -1) return res.status(404).json({ ok: false, error: "Yayın bulunamadı." });
      const cur = store.user_streams[idx];
      const prev = cur.source_url;
      const backups: string[] = Array.isArray(cur.backup_urls) ? cur.backup_urls : [];
      const nextBackups = prev && prev !== sourceUrl ? [prev, ...backups.filter((u) => u !== prev && u !== sourceUrl)].slice(0, 8) : backups;
      cur.source_url = sourceUrl;
      cur.backup_urls = nextBackups;
      cur.status = "active";
      cur.failure_count = 0;
      cur.last_error = null;
      cur.quarantine_reason = null;
      cur.is_active = true;
      cur.updated_at = new Date().toISOString();
      saveStore(store);
      invalidateBootstrapCache();
      await upsertStreamToSql(cur);
      res.json({ ok: true, previous: prev });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/streams/bulk-update", requireAdminMiddleware, async (req, res) => {
    try {
      const { ids, patch } = req.body || {};
      if (!Array.isArray(ids) || ids.length === 0 || !patch) {
        return res.status(400).json({ ok: false, error: "ids ve patch zorunludur." });
      }
      const idSet = new Set(ids);
      const store = loadStore(true);
      let updated = 0;
      const touched: any[] = [];
      for (const s of store.user_streams || []) {
        if (!idSet.has(s.id)) continue;
        if (patch.category !== undefined) s.category = patch.category;
        if (patch.subCategory !== undefined) s.sub_category = patch.subCategory || null;
        if (patch.channelGroup !== undefined) s.channel_group = patch.channelGroup || null;
        if (patch.country !== undefined) {
          s.country = patch.country || null;
          s.is_foreign = Boolean(patch.country) && patch.country !== "Türkiye";
        }
        if (patch.isForeign !== undefined) s.is_foreign = Boolean(patch.isForeign);
        if (patch.isActive !== undefined) {
          const nextActive = Boolean(patch.isActive);
          s.is_active = nextActive;
          if (nextActive) {
            s.status = "active";
            s.quarantine_reason = null;
            s.deleted_at = null;
            s.deleted_by = null;
          } else {
            s.status = "dead";
            if (!s.quarantine_reason) s.quarantine_reason = "manual";
          }
        }
        s.manual_lock = true;
        s.updated_at = new Date().toISOString();
        updated++;
        touched.push(s);
      }
      saveStore(store);
      invalidateBootstrapCache();
      await upsertStreamsBatchToSql(touched);
      res.json({ ok: true, updated });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/streams/soft-delete", requireAdminMiddleware, async (req, res) => {
    try {
      const ids: string[] = Array.isArray(req.body?.ids)
        ? req.body.ids
        : req.body?.id
          ? [String(req.body.id)]
          : [];
      if (ids.length === 0) return res.status(400).json({ ok: false, error: "id veya ids zorunludur." });
      const idSet = new Set(ids);
      const store = loadStore(true);
      const now = new Date().toISOString();
      let deleted = 0;
      for (const s of store.user_streams || []) {
        if (idSet.has(s.id)) {
          s.is_active = false;
          s.deleted_at = now;
          s.deleted_by = (req as any).adminUser?.username || "admin";
          deleted++;
        }
      }
      saveStore(store);
      invalidateBootstrapCache();
      res.json({ ok: true, deleted });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/streams/hard-delete", requireAdminMiddleware, async (req, res) => {
    try {
      const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (ids.length === 0) return res.status(400).json({ ok: false, error: "ids zorunludur." });
      const idSet = new Set(ids);
      const store = loadStore(true);
      const removedRows = (store.user_streams || []).filter((s: any) => idSet.has(s.id));
      const before = (store.user_streams || []).length;
      store.user_streams = (store.user_streams || []).filter((s: any) => !idSet.has(s.id));
      if (store.home_row_items) {
        store.home_row_items = store.home_row_items.filter((i: any) => !idSet.has(i.stream_id));
      }
      saveStore(store);
      invalidateBootstrapCache();
      await recordDeletedStreams(removedRows);
      await deleteStreamsFromSql(ids);
      res.json({ ok: true, deleted: before - store.user_streams.length });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/streams/wipe", requireAdminMiddleware, (req, res) => {
    if (req.body?.confirm !== "TUMUNU-SIL") {
      return res.status(400).json({ ok: false, error: "Onay kodu TUMUNU-SIL olmalıdır." });
    }
    const store = loadStore(true);
    const deleted = (store.user_streams || []).length;
    store.user_streams = [];
    store.home_row_items = [];
    saveStore(store);
    invalidateBootstrapCache();
    res.json({ ok: true, deleted });
  });

  // Home Rows & Settings & Layout REST APIs
  app.get("/api/admin/home-rows", requireAdminMiddleware, (_req, res) => {
    const store = loadStore();
    const rows = [...(store.home_rows || [])].sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0));
    const links = store.home_row_items || [];
    const byId = new Map((store.user_streams || []).filter((s: any) => !s.deleted_at).map((s: any) => [s.id, s]));
    const mapped = rows.map((r: any) => {
      let items: any[] = [];
      if (r.mode === "manual") {
        items = links
          .filter((l: any) => l.row_id === r.id)
          .sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0))
          .map((l: any) => byId.get(l.stream_id))
          .filter(Boolean);
      } else {
        const rule = r.rule || {};
        items = (store.user_streams || [])
          .filter((s: any) => !s.deleted_at && s.is_active !== false)
          .filter((s: any) => (!rule.category || s.category === rule.category) && (!rule.sub_category || s.sub_category === rule.sub_category))
          .slice(0, r.max_items || 20);
      }
      return {
        id: r.id,
        title: r.title,
        kind: r.kind === "hero" ? "hero" : "row",
        mode: r.mode === "manual" ? "manual" : "rule",
        display: r.display === "channel" ? "channel" : "poster",
        rule: r.rule || {},
        maxItems: r.max_items || 20,
        position: r.position ?? 0,
        enabled: r.enabled !== false,
        items: items.map((s: any) => ({
          id: s.id,
          title: s.title,
          sourceUrl: s.source_url,
          category: s.category,
          subCategory: s.sub_category,
          streamType: s.stream_type || "HLS",
          posterUrl: s.poster_url || s.logo_url,
          logoUrl: s.logo_url,
          sortOrder: s.sort_order ?? 0,
          tags: s.tags || [],
          status: s.status || "active",
          failureCount: s.failure_count || 0,
        })),
      };
    });
    res.json({ ok: true, rows: mapped });
  });

  app.post("/api/admin/home-rows/save", requireAdminMiddleware, async (req, res) => {
    const b = req.body || {};
    const store = loadStore(true);
    if (!Array.isArray(store.home_rows)) store.home_rows = [];
    const rule: Record<string, unknown> = {};
    Object.entries(b.rule || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== "") rule[k] = v;
    });
    if (b.id) {
      const idx = store.home_rows.findIndex((r: any) => r.id === b.id);
      if (idx >= 0) {
        store.home_rows[idx] = {
          ...store.home_rows[idx],
          title: b.title,
          kind: b.kind || "row",
          mode: b.mode || "rule",
          display: b.display || "poster",
          rule,
          max_items: Number(b.maxItems || 20),
          enabled: b.enabled !== false,
        };
      }
      saveStore(store);
      invalidateBootstrapCache();
      await setKvSetting("home_rows_snapshot", store.home_rows);
      return res.json({ ok: true, id: b.id });
    }
    const maxPos = store.home_rows.reduce((m: number, r: any) => Math.max(m, r.position ?? -1), -1);
    const id = `row-${Date.now()}`;
    store.home_rows.push({
      id,
      title: b.title,
      kind: b.kind || "row",
      mode: b.mode || "rule",
      display: b.display || "poster",
      rule,
      max_items: Number(b.maxItems || 20),
      position: maxPos + 1,
      enabled: b.enabled !== false,
    });
    saveStore(store);
    invalidateBootstrapCache();
    await setKvSetting("home_rows_snapshot", store.home_rows);
    res.json({ ok: true, id });
  });

  app.post("/api/admin/home-rows/delete", requireAdminMiddleware, async (req, res) => {
    const id = req.body?.id;
    const store = loadStore(true);
    store.home_rows = (store.home_rows || []).filter((r: any) => r.id !== id);
    store.home_row_items = (store.home_row_items || []).filter((l: any) => l.row_id !== id);
    saveStore(store);
    invalidateBootstrapCache();
    await setKvSetting("home_rows_snapshot", store.home_rows);
    res.json({ ok: true });
  });

  app.post("/api/admin/home-rows/reorder", requireAdminMiddleware, async (req, res) => {
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const store = loadStore(true);
    for (let i = 0; i < ids.length; i++) {
      const r = (store.home_rows || []).find((row: any) => row.id === ids[i]);
      if (r) r.position = i;
    }
    saveStore(store);
    invalidateBootstrapCache();
    await setKvSetting("home_rows_snapshot", store.home_rows);
    res.json({ ok: true });
  });

  app.post("/api/admin/home-rows/items", requireAdminMiddleware, (req, res) => {
    const { rowId, streamIds } = req.body || {};
    const store = loadStore(true);
    const rest = (store.home_row_items || []).filter((i: any) => i.row_id !== rowId);
    const unique = Array.from(new Set(Array.isArray(streamIds) ? streamIds : []));
    const additions = unique.map((stream_id, position) => ({ row_id: rowId, stream_id, position }));
    store.home_row_items = [...rest, ...additions];
    saveStore(store);
    invalidateBootstrapCache();
    res.json({ ok: true, count: unique.length });
  });

  app.get("/api/admin/settings", requireAdminMiddleware, (_req, res) => {
    const store = loadStore();
    const s = store.app_settings || [];
    const getBool = (k: string, def: boolean) => {
      const hit = s.find((x: any) => x.key === k);
      return hit !== undefined ? Boolean(hit.value) : def;
    };
    res.json({
      scraperEnabled: getBool("scraper_enabled", true),
      autoPublish: getBool("auto_publish", true),
    });
  });

  app.post("/api/admin/settings", requireAdminMiddleware, async (req, res) => {
    const { scraperEnabled, autoPublish } = req.body || {};
    if (scraperEnabled !== undefined) await setKvSetting("scraper_enabled", Boolean(scraperEnabled));
    if (autoPublish !== undefined) await setKvSetting("auto_publish", Boolean(autoPublish));
    invalidateBootstrapCache();
    res.json({ ok: true });
  });

  app.get("/api/admin/layout", requireAdminMiddleware, (_req, res) => {
    const store = loadStore();
    const list = [...(store.layout_sections || [])].sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0));
    res.json({ ok: true, sections: list });
  });

  app.post("/api/admin/layout", requireAdminMiddleware, async (req, res) => {
    const sections = Array.isArray(req.body?.sections) ? req.body.sections : [];
    const store = loadStore(true);
    store.layout_sections = sections.map((s: any, idx: number) => ({ ...s, position: idx }));
    saveStore(store);
    invalidateBootstrapCache();
    await setKvSetting("layout_sections_snapshot", store.layout_sections);
    res.json({ ok: true });
  });

  // Episodes, Rules, Trash, Seeds, Roles, Monitor, Backup REST APIs
  app.get("/api/admin/episodes", requireAdminMiddleware, (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, items: store.archive_episodes || [] });
  });

  app.post("/api/admin/episodes/add", requireAdminMiddleware, (req, res) => {
    try {
      const b = req.body || {};
      validatePublicHttpUrl(String(b.sourceUrl || ""));
      const store = loadStore(true);
      if (!Array.isArray(store.archive_episodes)) store.archive_episodes = [];
      const row = {
        id: `ep-${Date.now()}`,
        series_id: b.seriesId,
        series_title: b.seriesTitle,
        season: Number(b.season || 1),
        episode_num: Number(b.episodeNum || 1),
        title: b.title,
        duration: b.duration || "45 dk",
        source_url: b.sourceUrl,
        thumbnail_url: b.thumbnailUrl || null,
        summary: b.summary || null,
        created_at: new Date().toISOString(),
      };
      store.archive_episodes.unshift(row);
      saveStore(store);
      invalidateBootstrapCache();
      res.json({ ok: true, item: row });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/episodes/delete", requireAdminMiddleware, (req, res) => {
    const id = req.body?.id;
    const store = loadStore(true);
    store.archive_episodes = (store.archive_episodes || []).filter((e: any) => e.id !== id);
    saveStore(store);
    invalidateBootstrapCache();
    res.json({ ok: true });
  });

  app.get("/api/admin/rules", requireAdminMiddleware, (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, rules: store.automation_rules || [] });
  });

  app.post("/api/admin/rules/save", requireAdminMiddleware, async (req, res) => {
    const b = req.body || {};
    const store = loadStore(true);
    if (!Array.isArray(store.automation_rules)) store.automation_rules = [];
    const payload = {
      id: b.id || `rule-${Date.now()}`,
      name: String(b.name || "").trim(),
      match_field: b.matchField || "any",
      match_operator: b.matchOperator || "contains",
      match_value: String(b.matchValue || ""),
      set_category: b.setCategory || null,
      set_sub_category: b.setSubCategory || null,
      set_country: b.setCountry || null,
      set_is_foreign: b.setIsForeign ?? null,
      set_is_active: b.setIsActive ?? null,
      priority: Number(b.priority ?? 100),
      enabled: b.enabled !== false,
      hit_count: 0,
      created_at: new Date().toISOString(),
    };
    const idx = b.id ? store.automation_rules.findIndex((r: any) => r.id === b.id) : -1;
    if (idx >= 0) store.automation_rules[idx] = { ...store.automation_rules[idx], ...payload };
    else store.automation_rules.unshift(payload);
    saveStore(store);
    await setKvSetting("automation_rules_snapshot", store.automation_rules);
    res.json({ ok: true, rule: payload });
  });

  app.post("/api/admin/rules/delete", requireAdminMiddleware, async (req, res) => {
    const id = req.body?.id;
    const store = loadStore(true);
    store.automation_rules = (store.automation_rules || []).filter((r: any) => r.id !== id);
    saveStore(store);
    await setKvSetting("automation_rules_snapshot", store.automation_rules);
    res.json({ ok: true });
  });

  app.post("/api/admin/rules/apply", requireAdminMiddleware, async (_req, res) => {
    const engine = await getCoreStreamEngine();
    const resRun = await engine.runSelfHeal();
    invalidateBootstrapCache();
    res.json({ ok: resRun.ok, updated: resRun.recovered, scanned: resRun.checked });
  });

  app.get("/api/admin/trash", requireAdminMiddleware, (_req, res) => {
    const store = loadStore();
    const daysLeft = (iso: string) =>
      Math.max(0, 30 - Math.floor((Date.now() - new Date(iso).getTime()) / 86400_000));
    const items = [
      ...(store.user_streams || [])
        .filter((s: any) => Boolean(s.deleted_at))
        .map((s: any) => ({
          id: s.id,
          kind: "stream" as const,
          title: s.title || "(başlıksız)",
          detail: `${s.category || ""} · ${String(s.source_url || "").slice(0, 70)}`,
          deletedAt: s.deleted_at,
          daysLeft: daysLeft(s.deleted_at),
        })),
      ...(store.scraper_seeds || [])
        .filter((s: any) => Boolean(s.deleted_at))
        .map((s: any) => ({
          id: s.id,
          kind: "seed" as const,
          title: s.url || "",
          detail: s.hint || "Tohum kaynak",
          deletedAt: s.deleted_at,
          daysLeft: daysLeft(s.deleted_at),
        })),
    ].sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
    res.json({ ok: true, items });
  });

  app.post("/api/admin/trash/restore", requireAdminMiddleware, async (req, res) => {
    const { id, kind } = req.body || {};
    const store = loadStore(true);
    const list = kind === "seed" ? store.scraper_seeds || [] : store.user_streams || [];
    const hit = list.find((x: any) => x.id === id);
    if (hit) {
      hit.deleted_at = null;
      hit.deleted_by = null;
      if (kind !== "seed") {
        hit.is_active = true;
        hit.status = "active";
        hit.quarantine_reason = null;
      }
      saveStore(store);
      invalidateBootstrapCache();
      if (kind !== "seed") {
        await unblockRestoredStream(hit).catch(() => {});
        await upsertStreamToSql(hit).catch(() => {});
      }
    }
    res.json({ ok: true });
  });

  app.post("/api/admin/trash/purge", requireAdminMiddleware, async (req, res) => {
    const { id, kind } = req.body || {};
    const store = loadStore(true);
    if (kind === "seed") {
      store.scraper_seeds = (store.scraper_seeds || []).filter((x: any) => x.id !== id);
      saveStore(store);
    } else {
      const removedRows = (store.user_streams || []).filter((x: any) => x.id === id);
      store.user_streams = (store.user_streams || []).filter((x: any) => x.id !== id);
      if (store.home_row_items) {
        store.home_row_items = store.home_row_items.filter((item: any) => item.stream_id !== id);
      }
      saveStore(store);
      invalidateBootstrapCache();
      if (removedRows.length > 0) {
        await recordDeletedStreams(removedRows);
      }
      await deleteStreamsFromSql([String(id)]).catch(() => 0);
    }
    res.json({ ok: true });
  });

  app.post("/api/admin/trash/empty-expired", requireAdminMiddleware, async (_req, res) => {
    const engine = await getCoreStreamEngine();
    const r = await engine.runSelfHeal();
    invalidateBootstrapCache();
    res.json({ ok: r.ok, purged: r.deduped });
  });

  app.get("/api/admin/seeds", requireAdminMiddleware, (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, seeds: (store.scraper_seeds || []).filter((s: any) => !s.deleted_at) });
  });

  app.post("/api/admin/seeds/add", requireAdminMiddleware, (req, res) => {
    try {
      const { url, hint, forceCategory } = req.body || {};
      validatePublicHttpUrl(String(url || ""));
      const store = loadStore(true);
      if (!Array.isArray(store.scraper_seeds)) store.scraper_seeds = [];
      const row = {
        id: `seed-${Date.now()}`,
        url: String(url).trim(),
        hint: hint || null,
        force_category: forceCategory || null,
        priority: 75,
        disabled: false,
        failure_count: 0,
        created_at: new Date().toISOString(),
      };
      store.scraper_seeds.unshift(row);
      saveStore(store);
      res.json({ ok: true, seed: row });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/seeds/delete", requireAdminMiddleware, (req, res) => {
    const id = req.body?.id;
    const store = loadStore(true);
    const hit = (store.scraper_seeds || []).find((s: any) => s.id === id);
    if (hit) hit.deleted_at = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true });
  });

  app.post("/api/admin/seeds/toggle", requireAdminMiddleware, (req, res) => {
    const { id, disabled } = req.body || {};
    const store = loadStore(true);
    const hit = (store.scraper_seeds || []).find((s: any) => s.id === id);
    if (hit) hit.disabled = Boolean(disabled);
    saveStore(store);
    res.json({ ok: true });
  });

  app.post("/api/admin/autonomous/run", requireAdminMiddleware, async (req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runAgentCycle({ maxItems: Number(req.body?.batchSize) || 10 });
      invalidateBootstrapCache();
      res.json({
        ...result,
        processedSeeds: result.validatedCount,
        savedItems: result.discoveredCount,
        failed: result.ok ? 0 : 1,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/autonomous/bootstrap", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runCrawl({ category: "Live TV", maxPages: 2, maxItems: 50 });
      invalidateBootstrapCache();
      res.json({
        ok: result.ok,
        bootstrapped: result.pagesVisited,
        processedSeeds: result.pagesVisited,
        savedItems: result.discovered,
        failed: result.errors.length,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/admin/roles", requireAdminMiddleware, async (_req, res) => {
    try {
      const members = await listSqlUsersAndRoles();
      res.json({ ok: true, members });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/roles/set", requireAdminMiddleware, async (req, res) => {
    try {
      const { userId, role, grant } = req.body || {};
      const roles = await setSqlMemberRole(String(userId), String(role), Boolean(grant));
      res.json({ ok: true, roles });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/admin/monitor", requireAdminMiddleware, (_req, res) => {
    const t0 = Date.now();
    const store = loadStore();
    const streams = store.user_streams || [];
    const active = streams.filter((s: any) => s.is_active && !s.deleted_at).length;
    const quarantine = streams.filter((s: any) => (!s.is_active || s.quarantine_reason) && !s.deleted_at).length;
    const trashed = streams.filter((s: any) => Boolean(s.deleted_at)).length;
    const seeds = store.scraper_seeds || [];
    const logs = store.audit_logs || [];
    const latestSeed = seeds.find((s: any) => s.last_scanned_at);
    res.json({
      streams: { active, quarantine, trashed, total: streams.length },
      seeds: {
        total: seeds.length,
        disabled: seeds.filter((s: any) => s.disabled).length,
        failing: seeds.filter((s: any) => (s.failure_count || 0) > 0).length,
      },
      logs24h: {
        total: logs.length,
        errors: logs.filter((l: any) => l.level === "error").length,
        warns: logs.filter((l: any) => l.level === "warn").length,
      },
      proxy24h: { requests: proxyRequestsCount, bytes: proxyBytesCount },
      latestScanAt: latestSeed?.last_scanned_at || null,
      dbLatencyMs: Math.max(1, Date.now() - t0),
      sqlConfigured: isSqlConfigured(),
      gpu: gpuStatus,
    });
  });

  app.post("/api/admin/backup/export", requireAdminMiddleware, (req, res) => {
    const format = req.body?.format === "m3u" ? "m3u" : "json";
    const store = loadStore();
    const rows = (store.user_streams || []).filter((s: any) => !s.deleted_at);
    if (format === "m3u") {
      const lines = ["#EXTM3U"];
      for (const r of rows) {
        const title = String(r.title ?? "");
        const group = String(r.sub_category ?? r.category ?? "");
        const logo = String(r.logo_url ?? r.poster_url ?? "");
        lines.push(`#EXTINF:-1 tvg-name="${title}" tvg-logo="${logo}" group-title="${group}",${title}`);
        lines.push(String(r.source_url ?? ""));
      }
      return res.json({ format: "m3u", content: lines.join("\n"), count: rows.length });
    }
    const bundle = {
      version: 2,
      brand: "TG NexoRA TV",
      exportedAt: new Date().toISOString(),
      streams: rows,
      seeds: (store.scraper_seeds || []).filter((s: any) => !s.deleted_at),
      rules: store.automation_rules || [],
      layout: store.layout_sections || [],
    };
    res.json({ format: "json", content: JSON.stringify(bundle, null, 2), count: rows.length });
  });

  app.post("/api/admin/backup/import", requireAdminMiddleware, async (req, res) => {
    try {
      const { content, activateStreams, enableAiVision } = req.body || {};
      if (!content || typeof content !== "string") {
        return res.status(400).json({ ok: false, error: "Yedek içeriği boş." });
      }
      const sec = scanUploadedContent(content, { checkUrls: false });
      if (!sec.safe) return res.status(400).json({ ok: false, error: sec.reason || "Güvenlik engeli." });

      if (content.includes("#EXTM3U") || content.includes("#EXTINF")) {
        const result = await importM3uViaCoreEngine({
          content,
          autoActivate: activateStreams !== false,
        });
        invalidateBootstrapCache();
        return res.json({
          ...result,
          streams: result.count,
          seeds: 0,
          layout: 0,
        });
      }

      const store = loadStore(true);
      const existing = store.user_streams || [];
      const byUrl = new Map<string, any>(existing.map((s: any) => [String(s.source_url || "").trim(), s]));
      const bundle = JSON.parse(content);
      const incoming = Array.isArray(bundle.streams) ? bundle.streams : [];
      let addedStreams = 0;
      let updatedStreams = 0;
      let activatedStreams = 0;
      const touched: any[] = [];
      const now = new Date().toISOString();

      for (const s of incoming) {
        if (!s?.title || !s?.source_url) continue;
        const urlKey = String(s.source_url).trim();
        try { validatePublicHttpUrl(urlKey); } catch { continue; }
        const existingItem = byUrl.get(urlKey);
        if (!existingItem && isStreamPermanentlyDeleted({ id: s.id, title: s.title, source_url: urlKey, category: s.category })) {
          continue;
        }
        const shouldActivate = activateStreams ? true : s.is_active !== false;
        const wasInactive = existingItem
          ? existingItem.is_active === false || existingItem.status !== "active" || Boolean(existingItem.deleted_at)
          : false;
        const rec = {
          ...s,
          source_url: urlKey,
          id: existingItem?.id || s.id || `bkp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          is_active: shouldActivate,
          status: shouldActivate ? "active" : s.status || "unknown",
          quarantine_reason: shouldActivate ? null : s.quarantine_reason ?? null,
          deleted_at: shouldActivate ? null : s.deleted_at ?? null,
          failure_count: shouldActivate ? 0 : s.failure_count || 0,
          updated_at: now,
        };
        if (!existingItem) {
          existing.unshift(rec);
          byUrl.set(urlKey, rec);
          addedStreams++;
          if (shouldActivate) activatedStreams++;
        } else {
          Object.assign(existingItem, rec);
          updatedStreams++;
          if (shouldActivate && wasInactive) activatedStreams++;
        }
        touched.push(rec);
      }

      store.user_streams = existing;
      saveStore(store);
      if (touched.length > 0) {
        await upsertStreamsBatchToSql(touched).catch(() => 0);
      }
      invalidateBootstrapCache();
      res.json({
        ok: true,
        streams: addedStreams + updatedStreams,
        added: addedStreams,
        updated: updatedStreams,
        activated: activatedStreams,
        seeds: 0,
        layout: 0,
      });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || "Yedek geri yüklenemedi." });
    }
  });

  // Core Stream Engine agent status & maintenance endpoints (Admin)
  app.get("/api/admin/agents/24-7", requireAdminMiddleware, async (req, res) => {
    try {
      const tabScope = req.query.tab ? String(req.query.tab) : undefined;
      const store = loadStore();
      const savedToggles = (store as any).agent_tab_toggles || {};
      const runs = await listRecentAgentRuns(40, tabScope).catch(() => []);
      res.json({ ok: true, toggles: savedToggles, runs });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/agents/24-7/toggle", requireAdminMiddleware, async (req, res) => {
    try {
      const { tabScope, enabled } = req.body || {};
      const store = loadStore(true);
      const toggles = { ...((store as any).agent_tab_toggles || {}) };
      toggles[String(tabScope || "overview")] = Boolean(enabled);
      (store as any).agent_tab_toggles = toggles;
      saveStore(store);
      await setKvSetting("agent_tab_toggles", toggles).catch(() => {});
      res.json({ ok: true, toggles });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/agents/24-7/run", requireAdminMiddleware, async (_req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runAgentCycle({ maxItems: 25 });
      invalidateBootstrapCache();
      res.json({
        ...result,
        scannedCount: result.validatedCount,
        fixedCount: result.healedCount,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/turksat/expand", requireAdminMiddleware, async (req, res) => {
    try {
      const engine = await getCoreStreamEngine();
      const result = await engine.runCrawl({
        category: "Live TV",
        maxPages: 2,
        maxItems: Math.min(100, Number(req.body?.maxNew) || 40),
      });
      invalidateBootstrapCache();
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/youtube/audit", requireAdminMiddleware, async (req, res) => {
    try {
      const limit = Math.min(100, Math.max(10, Number(req.body?.limit) || 40));
      const engine = await getCoreStreamEngine();
      const store = loadStore();
      const ytRows = (store.user_streams || [])
        .filter((s: any) => !s.deleted_at && s.is_active !== false && /youtube\.com|youtu\.be/i.test(String(s.source_url || "")))
        .slice(0, limit);
      let checked = 0;
      let okCount = 0;
      let brokenCount = 0;
      for (const row of ytRows) {
        const v = await engine.validateSource(row.source_url).catch(() => null);
        checked++;
        if (v?.valid) okCount++;
        else brokenCount++;
      }
      res.json({ ok: true, checked, okCount, brokenCount });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  // Release Distribution & Multi-Platform Packaging Config (Admin) + Safe Public Showcase
  app.get("/api/admin/releases/config", requireAdminMiddleware, async (_req, res) => {
    try {
      const [config, showcase] = await Promise.all([
        getReleaseDistributionConfig(),
        getPublicShowcasePayload(false),
      ]);
      res.json({ ok: true, config, showcase });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/releases/config", requireAdminMiddleware, async (req, res) => {
    try {
      const saved = await saveReleaseDistributionConfig(req.body || {});
      if (saved.githubRepo) {
        await saveGithubAutomationSettings({ repo: saved.githubRepo }).catch(() => {});
      }
      const showcase = await getPublicShowcasePayload(true);
      const { logAudit } = await import("./src/lib/audit.server.ts");
      await logAudit({
        action: "releases.config_updated",
        source: "admin",
        level: "success",
        actorLabel: (req as any).adminUser?.username || "admin",
        message: `Çoklu platform indirme & GitHub sürüm ayarları güncellendi (${saved.githubRepo || "yerel"}).`,
      });
      queueAutoGithubSync("releases-config");
      res.json({ ok: true, config: saved, showcase });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/releases/sync", requireAdminMiddleware, async (_req, res) => {
    try {
      const showcase = await getPublicShowcasePayload(true);
      res.json(showcase);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/admin/github/status", requireAdminMiddleware, async (_req, res) => {
    try {
      const status = await getGithubAutomationStatus(true);
      res.json(status);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/github/config", requireAdminMiddleware, async (req, res) => {
    try {
      const body = req.body || {};
      const status = await saveGithubAutomationSettings({
        repo: typeof body.repo === "string" ? body.repo : undefined,
        branch: typeof body.branch === "string" ? body.branch : undefined,
        autoSync: body.autoSync !== undefined ? Boolean(body.autoSync) : undefined,
        githubToken: typeof body.githubToken === "string" ? body.githubToken : undefined,
        clearToken: Boolean(body.clearToken),
      });
      if (status.repo) {
        await saveReleaseDistributionConfig({ githubRepo: status.repo }).catch(() => {});
      }
      res.json(status);
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.post("/api/admin/github/push", requireAdminMiddleware, async (req, res) => {
    try {
      const body = req.body || {};
      const pushPromise = pushWorkspaceToGithub({
        commitMessage: typeof body.commitMessage === "string" ? body.commitMessage : undefined,
        repo: typeof body.repo === "string" ? body.repo : undefined,
        branch: typeof body.branch === "string" ? body.branch : undefined,
        dispatchWorkflow: body.dispatchWorkflow !== false,
      });

      const finished = await Promise.race([
        pushPromise.then((r) => ({ done: true as const, r })),
        new Promise<{ done: false }>((resolve) => setTimeout(() => resolve({ done: false }), 3500)),
      ]);

      const status = await getGithubAutomationStatus(true);
      if (finished.done) {
        return res.json({ ...finished.r, inProgress: false, githubStatus: status });
      }
      return res.json({
        ok: true,
        inProgress: true,
        changedFiles: 0,
        summary: status.lastSyncSummary || "GitHub senkronizasyonu arka planda çalışıyor...",
        githubStatus: status,
      });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/admin/github/runs", requireAdminMiddleware, async (_req, res) => {
    try {
      const result = await fetchGithubWorkflowRuns(undefined, 8);
      res.json({ ok: true, ...result });
    } catch (e: any) {
      res.status(500).json({ ok: false, runs: [], error: e?.message || String(e) });
    }
  });

  app.get("/api/admin/github/workflow-yaml", requireAdminMiddleware, (_req, res) => {
    try {
      const yaml = readBuildWorkflowYaml();
      if (!yaml) {
        return res.status(404).json({ ok: false, error: "Workflow dosyası bulunamadı." });
      }
      res.json({ ok: true, yaml });
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/public/showcase", async (_req, res) => {
    try {
      const payload = await getPublicShowcasePayload(false);
      res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
      res.json(payload);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || "Tanıtım verisi yüklenemedi." });
    }
  });

  app.get("/api/public/download/github-asset/:assetId", async (req, res) => {
    const rawId = String(req.params.assetId || "").trim();
    if (!/^\d+$/.test(rawId)) {
      return res.status(400).json({ ok: false, error: "Geçersiz sürüm dosya kimliği." });
    }
    const assetId = Number(rawId);
    try {
      const resolved = await resolveVerifiedGithubAsset(assetId);
      if (!resolved) {
        return res.status(404).json({ ok: false, error: "Sürüm dosyası bulunamadı." });
      }
      const upstream = await fetch(
        `https://api.github.com/repos/${resolved.repo}/releases/assets/${resolved.asset.id}`,
        {
          headers: {
            Accept: "application/octet-stream",
            "User-Agent": "TG-NexoRA-TV-Asset-Download/2.0",
            "X-GitHub-Api-Version": "2022-11-28",
            ...(resolved.token ? { Authorization: `Bearer ${resolved.token}` } : {}),
          },
          redirect: "follow",
          signal: AbortSignal.timeout(45_000),
        },
      );
      if (!upstream.ok || !upstream.body) {
        return res.status(502).json({ ok: false, error: `Sürüm dosyası indirilemedi (HTTP ${upstream.status}).` });
      }
      const safeName = resolved.asset.name.replace(/[^\w.-]/g, "_") || `tg-nexora-asset-${assetId}`;
      res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
      const contentLen = upstream.headers.get("content-length") || (resolved.asset.size > 0 ? String(resolved.asset.size) : "");
      if (contentLen) res.setHeader("Content-Length", contentLen);
      res.setHeader("Cache-Control", "public, max-age=300");
      Readable.fromWeb(upstream.body as any).pipe(res);
    } catch (e: any) {
      console.error("[GitHub Asset Download Error]", e?.message || e);
      if (!res.headersSent) {
        return res.status(502).json({ ok: false, error: "GitHub Release dosyası aktarılırken hata oluştu." });
      }
    }
  });

  app.get("/api/public/download/:platform", async (req, res) => {
    const allowed = new Set<DownloadablePlatformId>([
      "windows",
      "macos",
      "linux",
      "android",
      "android-tv",
      "tizen",
      "webos",
    ]);
    const platform = String(req.params.platform || "").toLowerCase() as DownloadablePlatformId;
    if (!allowed.has(platform)) {
      return res.status(400).json({ ok: false, error: "Desteklenmeyen indirme platformu." });
    }
    try {
      const showcase = await getPublicShowcasePayload(false).catch(() => null);
      const matched = showcase?.platforms?.find((p) => p.id === platform);
      if (matched && matched.downloadUrl && (matched.sourceKind === "github" || matched.sourceKind === "override")) {
        const safeRedirect = validateSafeExternalHttpsUrl(matched.downloadUrl);
        if (safeRedirect) return res.redirect(302, safeRedirect);
      }

      const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
      const originUrl = host ? `${proto}://${host}` : "https://tgnexora.tv";
      const bundle = buildPlatformDownloadBundle(platform, originUrl);
      res.setHeader("Content-Type", bundle.mimeType);
      res.setHeader("Content-Disposition", `attachment; filename="${bundle.fileName}"`);
      res.setHeader("Content-Length", String(bundle.data.length));
      res.setHeader("Cache-Control", "no-store");
      return res.send(bundle.data);
    } catch (e: any) {
      console.error("[Platform Download Error]", e);
      return res.status(500).json({ ok: false, error: "Kurulum paketi hazırlanamadı." });
    }
  });

  // Always serve valid Web App Manifest even in dev mode when VitePWA devOptions are disabled
  app.get("/manifest.webmanifest", (_req, res) => {
    const distManifest = path.resolve(__dirname, "dist/manifest.webmanifest");
    if (fs.existsSync(distManifest)) {
      res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
      return res.sendFile(distManifest);
    }
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    return res.json({
      id: "/",
      name: "TG NexoRA TV — Otonom Yayın Platformu",
      short_name: "TG NexoRA TV",
      description: "Canlı TV, Radyo, Diziler, Filmler ve 7/24 yayınlar tek çatı altında.",
      theme_color: "#050508",
      background_color: "#050508",
      display: "standalone",
      start_url: "/",
      scope: "/",
      icons: [
        { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      ],
    });
  });

  // =========================================================================
  // PUBLIC REST ROUTES (REPLACES BROKEN CLIENT useServerFn CALLS)
  // =========================================================================
  app.get("/api/public/system-status", (_req, res) => {
    const store = loadStore();
    const list = (store.user_streams || []).filter((s: any) => !s.deleted_at);
    const activeCount = list.filter((s: any) => s.is_active !== false).length;
    const quarantineCount = list.filter((s: any) => s.is_active === false).length;
    const latest = list.reduce((m: string | null, s: any) => {
      if (!s.last_checked_at) return m;
      return !m || s.last_checked_at > m ? s.last_checked_at : m;
    }, null);
    res.json({ activeCount, quarantineCount, lastCheckAt: latest });
  });

  app.post("/api/public/engagement/category-click", (req, res) => {
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      const rl = checkIpRateLimit("engagement", getClientIp(req), 60, 60_000);
      if (!rl.allowed) return res.status(429).json({ ok: false });
      const category = typeof req.body?.category === "string" ? req.body.category.trim().slice(0, 80) : "Genel";
      const rowTitle = typeof req.body?.rowTitle === "string" ? req.body.rowTitle.trim().slice(0, 120) : "";
      const store = loadStore(true);
      if (!Array.isArray(store.watch_events)) store.watch_events = [];
      store.watch_events.unshift({
        id: `evt-${Date.now()}`,
        kind: "category_click",
        category: category || "Genel",
        row_title: rowTitle,
        created_at: new Date().toISOString(),
      });
      if (store.watch_events.length > 400) store.watch_events = store.watch_events.slice(0, 400);
      saveStore(store);
      res.json({ ok: true });
    } catch {
      res.json({ ok: false });
    }
  });

  app.post("/api/public/engagement/view", (req, res) => {
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      const rl = checkIpRateLimit("engagement", getClientIp(req), 60, 60_000);
      if (!rl.allowed) return res.status(429).json({ ok: false });
      const streamId = typeof req.body?.streamId === "string" ? req.body.streamId.trim().slice(0, 100) : null;
      const category = typeof req.body?.category === "string" ? req.body.category.trim().slice(0, 80) : null;
      const store = loadStore(true);
      if (!Array.isArray(store.watch_events)) store.watch_events = [];
      store.watch_events.unshift({
        id: `evt-${Date.now()}`,
        kind: "view",
        stream_id: streamId,
        category,
        created_at: new Date().toISOString(),
      });
      if (store.watch_events.length > 400) store.watch_events = store.watch_events.slice(0, 400);
      saveStore(store);
      res.json({ ok: true });
    } catch {
      res.json({ ok: false });
    }
  });

  app.get("/api/public/home-layout", async (req, res) => {
    const custToken = extractCustomerToken(req);
    const gateConfig = await getCustomerGateConfig().catch(() => ({
      gateEnabled: true,
      contactMessage: "",
    }));
    const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
    const custCheck = custToken ? await verifyCustomerToken(custToken) : null;

    if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ gateRequired: true, rows: [] });
    }

    const store = loadStore();
    const rows = [...(store.home_rows || [])]
      .filter((r: any) => r.enabled !== false)
      .sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0));
    const links = store.home_row_items || [];
    let active = (store.user_streams || []).filter((s: any) => !s.deleted_at && s.is_active !== false);
    if (custCheck?.valid && custCheck.customer) {
      active = active.filter((s: any) => isStreamAllowedForCustomer(s, custCheck.customer!));
    }
    const byId = new Map(active.map((s: any) => [s.id, s]));
    const snippetRe = /fragman|trailer|teaser|\bkesit\b|\bklip\b/i;

    const resolved = rows
      .map((r: any) => {
        const isRecentRow =
          r.id === "row-recent-m3u" ||
          String(r.title || "").toLowerCase().includes("yeni eklenen");
        const rRule = r.rule || {};
        const allowedCategories: string[] | undefined =
          Array.isArray(rRule.categories) && rRule.categories.length > 0
            ? rRule.categories
            : isRecentRow && !rRule.category
              ? ["Series", "Movies"]
              : undefined;

        if (custCheck?.valid && custCheck.customer) {
          if (rRule.category && !isCategoryAllowedForCustomer(custCheck.customer, rRule.category)) {
            return null;
          }
          if (allowedCategories && !allowedCategories.some((c) => isCategoryAllowedForCustomer(custCheck.customer!, c))) {
            return null;
          }
          if (rRule.is_foreign === true && !isFeatureAllowedForCustomer(custCheck.customer, "foreign-channels")) {
            return null;
          }
        }
        let items: any[] = [];
        if (r.mode === "manual") {
          items = links
            .filter((l: any) => l.row_id === r.id)
            .sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0))
            .map((l: any) => byId.get(l.stream_id))
            .filter((s: any) => {
              if (!s) return false;
              if (allowedCategories && !allowedCategories.includes(s.category)) return false;
              return true;
            });
        } else {
          const rule = rRule;
          const nationalPriority = (titleRaw: string): number => {
            const t = titleRaw.toLowerCase();
            if (/^trt\s*1\b/.test(t)) return 1;
            if (/^atv(\s|$|\(|\[)/.test(t)) return 2;
            if (/^kanal\s*d\b/.test(t)) return 3;
            if (/^star(\s*tv|\s|$|\(|\[)/.test(t)) return 4;
            if (/^show(\s*tv|\s|$|\(|\[)/.test(t)) return 5;
            if (/^now(\s*tv|\s|$|\(|\[)/.test(t)) return 6;
            if (/^tv\s*8(\s|$|\(|\[)/.test(t)) return 7;
            if (/^beyaz(\s*tv)?\b/.test(t)) return 8;
            if (/^kanal\s*7\b/.test(t)) return 9;
            if (/^trt\s*haber\b/.test(t)) return 10;
            if (/^ntv\b/.test(t)) return 11;
            if (/^cnn\s*t/.test(t)) return 12;
            return 999;
          };
          const maxItems = Math.min(Math.max(r.max_items || 20, 1), 100);
          items = active.filter((s: any) => {
            if (rule.category && s.category !== rule.category) return false;
            if (allowedCategories && !allowedCategories.includes(s.category)) return false;
            if ((s.source_url || "").includes("ais-dev-huuxdzemgo7ekmtcd74fbq")) return false;
            if ((rule.category === "Movies" || s.category === "Movies") && /\.m3u8(\?|$)/i.test(String(s.source_url || ""))) return false;
            if (rule.sub_category && s.sub_category !== rule.sub_category) return false;
            if (rule.country && s.country !== rule.country) return false;
            if (typeof rule.is_foreign === "boolean" && Boolean(s.is_foreign) !== rule.is_foreign) return false;
            if (rule.search && !String(s.title || "").toLowerCase().includes(String(rule.search).toLowerCase())) return false;
            return !snippetRe.test(String(s.title || ""));
          });
          if (rule.sort === "newest") {
            const getTs = (x: any) =>
              new Date(x.created_at || x.published_at || 0).getTime() || 0;
            if (allowedCategories && allowedCategories.length > 1) {
              const perCat = allowedCategories
                .map((cat) =>
                  items
                    .filter((s: any) => s.category === cat)
                    .sort((a: any, b: any) => getTs(b) - getTs(a)),
                )
                .filter((arr) => arr.length > 0);
              const chronological = [...items]
                .sort((a: any, b: any) => getTs(b) - getTs(a))
                .slice(0, maxItems);
              const presentCats = new Set(chronological.map((x: any) => x.category));
              if (perCat.length > 1 && presentCats.size < perCat.length) {
                const blended: any[] = [];
                const seen = new Set<string>();
                const maxLen = Math.max(...perCat.map((arr) => arr.length));
                for (let i = 0; i < maxLen && blended.length < maxItems; i++) {
                  for (const list of perCat) {
                    const candidate = list[i];
                    if (candidate && !seen.has(candidate.id) && blended.length < maxItems) {
                      seen.add(candidate.id);
                      blended.push(candidate);
                    }
                  }
                }
                items = blended;
              } else {
                items = chronological;
              }
            } else {
              items = [...items].sort((a: any, b: any) => getTs(b) - getTs(a)).slice(0, maxItems);
            }
          } else if (r.kind === "hero" || rule.sub_category === "Ulusal") {
            items = [...items]
              .sort((a: any, b: any) => {
                const pa = nationalPriority(String(a.title || ""));
                const pb = nationalPriority(String(b.title || ""));
                if (pa !== pb) return pa - pb;
                return (a.sort_order ?? 0) - (b.sort_order ?? 0);
              })
              .slice(0, maxItems);
          } else {
            items = items.slice(0, maxItems);
          }
        }
        if (custCheck?.valid && custCheck.customer && items.length === 0) {
          return null;
        }
        return {
          id: r.id,
          title: r.title,
          kind: r.kind === "hero" ? "hero" : "row",
          mode: r.mode === "manual" ? "manual" : "rule",
          display: r.display === "channel" ? "channel" : "poster",
          rule: r.rule || {},
          maxItems: r.max_items || 20,
          position: r.position ?? 0,
          enabled: true,
          items: items.map((s: any) => ({
            id: s.id,
            title: s.title,
            sourceUrl: s.source_url,
            category: s.category,
            subCategory: s.sub_category || undefined,
            streamType: s.stream_type || "HLS",
            posterUrl: s.poster_url || s.logo_url || undefined,
            logoUrl: s.logo_url || undefined,
            backdropUrl: s.backdrop_url || undefined,
            description: s.description || undefined,
            channelGroup: s.channel_group || undefined,
            sortOrder: s.sort_order ?? 0,
            tags: s.tags || [],
            status: s.status || "active",
            failureCount: s.failure_count || 0,
            country: s.country || undefined,
            isForeign: Boolean(s.is_foreign),
            referer: s.referer || undefined,
          })),
        };
      })
      .filter(Boolean);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Authorization, X-Customer-Token, Cookie");
    res.json({ ok: true, rows: resolved });
  });

  const enforceTgtvEntitlement = async (req: express.Request, res: express.Response): Promise<boolean> => {
    const custToken = extractCustomerToken(req);
    const gateConfig = await getCustomerGateConfig().catch(() => ({ gateEnabled: false }));
    const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
    const custCheck = custToken ? await verifyCustomerToken(custToken) : null;
    if (gateConfig.gateEnabled && !adminPayload && (!custCheck || !custCheck.valid)) {
      res.status(401).json({ ok: false, gateRequired: true, error: "Giriş gerekli." });
      return false;
    }
    if (custCheck?.valid && custCheck.customer && !isFeatureAllowedForCustomer(custCheck.customer, "tgtv")) {
      res.status(403).json({
        ok: false,
        blocked: true,
        error: `TG NexoRA TV 7/24 "${custCheck.customer.packageName}" paketinizde yer almıyor.`,
      });
      return false;
    }
    return true;
  };

  app.get("/api/public/tgtv/overview", async (req, res) => {
    try {
      if (!(await enforceTgtvEntitlement(req, res))) return;
      const { getAllTGTVCurrentData } = await import("./src/lib/tgtv-schedule.server.ts");
      res.json(getAllTGTVCurrentData());
    } catch (e: any) {
      res.status(500).json({ error: e?.message || String(e), items: {} });
    }
  });

  app.get("/api/public/tgtv/current", async (req, res) => {
    try {
      if (!(await enforceTgtvEntitlement(req, res))) return;
      const { getTGTVCurrentData } = await import("./src/lib/tgtv-schedule.server.ts");
      const channelId = typeof req.query.channelId === "string" ? req.query.channelId : undefined;
      res.json(getTGTVCurrentData(channelId));
    } catch (e: any) {
      res.status(500).json({ error: e?.message || String(e) });
    }
  });

  app.get("/api/public/tgtv/schedule", async (req, res) => {
    try {
      if (!(await enforceTgtvEntitlement(req, res))) return;
      const { getTGTVScheduleData } = await import("./src/lib/tgtv-schedule.server.ts");
      const channelId = typeof req.query.channelId === "string" ? req.query.channelId : undefined;
      res.json(getTGTVScheduleData(channelId));
    } catch (e: any) {
      res.status(500).json([]);
    }
  });

  app.post("/api/public/tgtv/regenerate", async (req, res) => {
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      const rl = checkIpRateLimit("tgtv_regen", getClientIp(req), 12, 60_000);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSec));
        return res.status(429).json({ ok: false, error: "Çok fazla yenileme isteği. Lütfen bekleyin." });
      }
      if (!(await enforceTgtvEntitlement(req, res))) return;
      const { regenerateTGTVScheduleData } = await import("./src/lib/tgtv-schedule.server.ts");
      const channelId = typeof req.body?.channelId === "string" ? req.body.channelId.slice(0, 64) : undefined;
      res.json(regenerateTGTVScheduleData(channelId));
    } catch (e: any) {
      res.status(500).json({ ok: false, error: e?.message || String(e) });
    }
  });

  app.get("/api/public/youtube/resolve", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const rl = checkIpRateLimit("yt_resolve", getClientIp(req), 45, 60_000);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSec));
        return res.status(429).json({ ok: false, error: "Çok fazla çözümleme isteği." });
      }
      const rawV = String(req.query.v || req.query.url || "").trim();
      const videoId = extractStrictYouTubeId(rawV);
      if (!videoId) {
        return res.status(400).json({ ok: false, error: "Geçerli YouTube kimliği belirtilmedi." });
      }
      const title = typeof req.query.title === "string" ? req.query.title.slice(0, 160) : undefined;
      const streamId = typeof req.query.streamId === "string" ? req.query.streamId.slice(0, 100) : undefined;
      const forceBypassEmbed = req.query.bypass === "1" || req.query.bypass === "true";
      const resolved = await resolveYouTubePlayback({
        videoIdOrUrl: videoId,
        title,
        streamId,
        forceBypassEmbed,
      });
      return res.json(resolved);
    } catch (e: any) {
      return res.status(500).json({ ok: false, error: e?.message || "YouTube akışı çözümlenemedi." });
    }
  });

  app.post("/api/public/report-broken-yt", async (req, res) => {
    try {
      if (!verifySameOriginMutation(req)) {
        return res.status(403).json({ ok: false, error: "Geçersiz istek kaynağı." });
      }
      const adminPayload = verifyAdminTokenSync(extractBearerToken(req));
      const custToken = extractCustomerToken(req);
      const custCheck = custToken ? await verifyCustomerToken(custToken) : null;
      if (!adminPayload && (!custCheck || !custCheck.valid)) {
        return res.status(401).json({ ok: false, error: "Yetkisiz bildirim." });
      }
      const rl = checkIpRateLimit("yt-report", getClientIp(req), 12, 60_000);
      if (!rl.allowed) {
        return res.status(429).json({ ok: false, error: "Çok fazla bildirim." });
      }

      const { streamId, url, code } = req.body || {};
      if (!streamId && !url) return res.status(400).json({ ok: false });
      const store = loadStore(true);
      const list = Array.isArray(store.user_streams) ? store.user_streams : [];
      const row = list.find(
        (s: any) => !s.deleted_at && (s.id === streamId || (url && s.source_url === url)),
      );
      if (!row || row.manual_lock || row.is_active === false) {
        return res.json({ ok: true, skipped: true });
      }

      // First try direct stream bypass or embeddable mirror recovery before ever quarantining
      const resolved = await resolveYouTubePlayback({
        videoIdOrUrl: row.source_url || url,
        title: row.title,
        streamId: row.id,
        forceBypassEmbed: true,
      }).catch(() => null);

      if (resolved?.ok && (resolved.mode === "direct" || resolved.mode === "alternative")) {
        if (resolved.alternativeUrl) {
          const backups = Array.isArray(row.backup_urls) ? [...row.backup_urls] : [];
          if (!backups.includes(resolved.alternativeUrl)) {
            row.backup_urls = [resolved.alternativeUrl, ...backups].slice(0, 5);
            row.updated_at = new Date().toISOString();
            saveStore(store);
            invalidateBootstrapCache();
            await upsertStreamToSql(row).catch(() => {});
          }
        }
        return res.json({ ...resolved, ok: true, recovered: true });
      }

      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(row.source_url)}&format=json`,
        { signal: AbortSignal.timeout(6000) },
      ).catch(() => null);
      const probe = {
        ok: Boolean(oembedRes && oembedRes.ok),
        reason: oembedRes ? `HTTP ${oembedRes.status}` : "oembed_unreachable",
      };
      if (probe.ok) {
        return res.json({ ok: true, verifiedHealthy: true });
      }
      row.is_active = false;
      row.status = "dead";
      row.quarantine_reason = "youtube_embed_blocked";
      row.last_error = probe.reason || `YouTube Player Error ${code || 150}`;
      row.updated_at = new Date().toISOString();
      saveStore(store);
      invalidateBootstrapCache();
      await upsertStreamToSql(row).catch(() => {});
      return res.json({ ok: true, quarantined: true, id: row.id });
    } catch {
      return res.status(500).json({ ok: false });
    }
  });

  app.get("/api/public/trending", (_req, res) => {
    const store = loadStore();
    const events = Array.isArray(store.watch_events) ? store.watch_events : [];
    const counts = new Map<string, number>();
    for (const ev of events) {
      if (ev?.stream_id) counts.set(ev.stream_id, (counts.get(ev.stream_id) || 0) + 1);
    }
    const ranked = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([id, score]) => ({ id, score }));
    res.json({ ranked });
  });

  // Autonomous background synchronizer for Core Stream Engine (runs every 30 mins when enabled)
  const coreSyncTimer = setInterval(async () => {
    try {
      const store = loadStore();
      const cfg = (store as any).core_engine_config || {};
      if (cfg.autoSync) {
        const engine = await getCoreStreamEngine();
        const resHeal = await engine.runSelfHeal();
        invalidateBootstrapCache();
        console.log(`[Core Stream Engine] Scheduled self-heal completed: ${resHeal.recovered} recovered.`);
      }
    } catch (err: any) {
      console.warn("[Core Stream Engine] Scheduled sync error:", err?.message || err);
    }
  }, 30 * 60 * 1000);
  coreSyncTimer.unref?.();

  // Terminal JSON 404 fallback for unmatched /api/* routes (prevents Vite/SPA HTML leakage)
  app.use("/api", (_req, res) => {
    res.status(404).json({ ok: false, error: "API uç noktası bulunamadı." });
  });

  // Never serve workspace secrets, local DB JSON, server modules, or Firebase config over HTTP
  app.use((req, res, next) => {
    if (isBlockedSensitiveHttpPath(req.path) || isBlockedSensitiveHttpPath(req.originalUrl.split("?")[0] || "")) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).send("Not found");
    }
    return next();
  });

  // Mount Vite development middlewares or production compressed static files
  if (process.env.NODE_ENV !== "production") {
    if (!process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = "true";
    }
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        ws: { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    const distIndexHtml = path.join(distDir, "index.html");
    app.use(express.static(distDir, { maxAge: "7d", index: false }));
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      res.sendFile(distIndexHtml);
    });
  }

  // Express JSON error boundary so /api/* body/syntax errors return JSON instead of HTML
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    if (req.originalUrl?.startsWith("/api")) {
      const status = typeof err?.status === "number" ? err.status : 500;
      return res.status(status).json({
        ok: false,
        error: err?.message || "Beklenmeyen sunucu hatası.",
      });
    }
    return next(err);
  });

  // Bind TCP listener immediately so Cloud Run Startup CPU Boost passes health probes without DB cold-start delay
  await new Promise<void>((resolve) => {
    httpServer.listen(PORT, HOST, () => {
      console.log(`[TG NexoRA TV] Sunucu http://${HOST}:${PORT} adresinde dinliyor (GPU=${gpuStatus.accelerator}).`);
      resolve();
    });
  });

  // Trigger non-blocking background initialization immediately after port bind
  void ensureWarmedUp().then(async () => {
    void prewarmNationalPlaylists();
    const prewarmTimer = setInterval(() => void prewarmNationalPlaylists(), 25_000);
    prewarmTimer.unref?.();
    const st = await getGithubAutomationStatus(false).catch(() => null);
    if (st?.autoSync && st?.hasToken) {
      queueAutoGithubSync("startup-workspace-sync");
    }
  });

  // Graceful Shutdown (Cloud Run SIGTERM / SIGINT drains requests & closes SQL pool cleanly)
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[TG NexoRA TV] ${signal} alındı, bağlantılar kapatılıyor...`);
    clearInterval(coreSyncTimer);
    await resetCoreStreamEngine().catch(() => {});
    const forceExit = setTimeout(() => process.exit(0), 8_000);
    forceExit.unref?.();
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
      httpServer.closeIdleConnections?.();
    });
    await closePool();
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}

import { verifyAdminToken as verifyAdminTokenSync } from "./src/lib/admin-security.server.ts";

startServer().catch((err) => {
  console.error("[TG NexoRA TV] Server startup error:", err);
  process.exit(1);
});
