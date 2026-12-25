import crypto from "node:crypto";
import { parseStreamEngineConfig, type StreamEngineConfig } from "../config/StreamEngineConfig.ts";
import type { IStreamEngineAdapter } from "../contracts/IStreamEngineAdapter.ts";
import { StreamErrorCode, StreamEngineError } from "../contracts/StreamErrors.ts";
import {
  StreamState,
  type AgentCycleSummary,
  type CategorySanitizeSummary,
  type CdnProbeSummary,
  type ChannelResolutionSummary,
  type ConsortiumAuditSummary,
  type CrawlDiscoveredItem,
  type CrawlRequest,
  type CrawlSummary,
  type EngineEpgSyncSummary,
  type EngineSchedulerStatus,
  type EngineYouTubeSearchResult,
  type ForumCrawlSummary,
  type HealSummary,
  type M3uParsedEntry,
  type M3uParseSummary,
  type MasterEngineSummary,
  type NomosPolicyDecision,
  type PosterBackfillSummary,
  type ProxySummary,
  type ProxyVerifySummary,
  type SeriesMeta,
  type StreamEngineStatus,
  type StreamFormatDetection,
  type StreamOpenRequest,
  type StreamSession,
  type StreamStateEvent,
  type StreamValidationSummary,
  type TurkishVodWorkerSummary,
  type TvBroStatusSummary,
  type VodUpgradeSummary,
} from "../contracts/StreamModels.ts";
import { StreamLifecycleManager } from "../lifecycle/StreamLifecycleManager.ts";
import { StreamDtoMapper } from "./StreamDtoMapper.ts";
import { StreamEventMapper } from "./StreamEventMapper.ts";

// Internal engine imports — strictly isolated inside adapter/, never leaked outside index.ts
import { parseM3uText } from "../engine/scraper/bulk-playlist-unpacker.ts";
import { randomProfile } from "../engine/scraper/user-agents.ts";
import { resolveChannelFromUrl } from "../engine/scraper/channel-resolver.ts";
import { probeBinarySegment, validateStream } from "../engine/scraper/validate.server.ts";
import { isSelfReferencingProxy, loadProxies, reportProxy } from "../engine/scraper/proxy.server.ts";
import { discoverCatalogAdaptive } from "../engine/scraper/adaptive-recon.server.ts";
import { runAutonomousEngineCycle } from "../engine/scraper/autonomous-engine.server.ts";
import { runAiMaintenanceAgent } from "../engine/scraper/ai-agent.server.ts";
import { getMultiAiRoleDashboardState } from "../engine/scraper/ai-router.server.ts";
import { runHealthCheck, runPendingVerification } from "../engine/scraper/orchestrator.server.ts";
import { runFullSystemConsortiumAudit } from "../engine/scraper/tri-ai-consortium.server.ts";
import { analyzeManifestDrm, getMasterEngineStatus, runMasterEngineCycle } from "../engine/scraper/master-engine.server.ts";
import { upgradeLowResVodStreamsInDb } from "../engine/scraper/vod-quality.server.ts";
import { syncEpg } from "../engine/scraper/epg.server.ts";
import { cleanAllCategoriesAndChannels } from "../engine/clean-all-categories.ts";
import { detectDRM } from "../engine/CORE_STREAM_AUTONOMOUS_MASTER.ts";
import { getActiveSchedulerStatus, getAutonomousVodHeartbeat, getConfiguredIntervals } from "../engine/scraper/scheduler.server.ts";
import { backfillMissingVodPosters, inheritSeriesPostersFromDb } from "../engine/scraper/poster-resolver.server.ts";
import { getVodOverviewData, runVodWorker } from "../engine/scraper/turkish-media-crawler.server.ts";
import { getTvBroEngineStatus } from "../engine/scraper/tvbro-agent.server.ts";
import { runForumCrawler } from "../engine/scraper/forum-crawler.server.ts";
import { acceptVideo, searchYouTube } from "../engine/scraper/youtube.server.ts";
import { evaluateAutonomousAction, NOMOS_ZERO_DELETE_POLICY } from "../engine/scraper/nomos-guard.ts";
import { detectStreamType, isPrivateOrLoopback } from "../engine/utils/streamDetector.ts";

type StateListener = (event: StreamStateEvent) => void;

/**
 * Isolated Nexora adapter wrapping all non-UI capabilities of Stream-Core-Engine-v2
 * (automation, AI agents, media crawler, M3U parser, validation, channel resolution, self-healing).
 */
export class CoreStreamEngineAdapter implements IStreamEngineAdapter {
  private readonly lifecycle = new StreamLifecycleManager();
  private readonly eventMapper = new StreamEventMapper();
  private readonly sessions = new Map<string, StreamSession>();
  private readonly listeners = new Set<StateListener>();
  private config: StreamEngineConfig = parseStreamEngineConfig({});
  private dtoMapper: StreamDtoMapper = new StreamDtoMapper();

  public async initialize(rawConfig: Partial<StreamEngineConfig> = {}): Promise<void> {
    await this.lifecycle.initialize(() => {
      this.config = parseStreamEngineConfig(rawConfig);
      this.dtoMapper = new StreamDtoMapper(this.config.blockedHosts);
      if (this.config.sqlitePath) {
        process.env.CORE_STREAM_DB_PATH = this.config.sqlitePath;
      }
    });
  }

  public onStateChange(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(
    sessionId: string,
    previousState: StreamState,
    state: StreamState,
    reason?: string,
    errorCode?: StreamErrorCode,
  ): void {
    const evt = this.eventMapper.toStateEvent(sessionId, previousState, state, reason, errorCode);
    for (const fn of this.listeners) {
      try {
        fn(evt);
      } catch {
        // Isolate subscriber errors so core state transitions never abort
      }
    }
  }

  public async openStream(request: StreamOpenRequest): Promise<StreamSession> {
    this.lifecycle.assertReady();
    if (this.sessions.size >= this.config.maxConcurrentSessions) {
      throw new StreamEngineError(
        StreamErrorCode.ENGINE_INTERNAL_ERROR,
        `Max concurrent sessions (${this.config.maxConcurrentSessions}) reached.`,
      );
    }

    const validatedReq = this.dtoMapper.validateOpenRequest(request);
    const sessionId = `sess-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const shouldValidate = validatedReq.validateBeforeOpen ?? this.config.validateOnOpen;
    const initialProtocol = this.dtoMapper.detectProtocol(validatedReq.source.url);

    const session: StreamSession = {
      sessionId,
      source: validatedReq.source,
      resolvedUrl: validatedReq.source.url,
      state: StreamState.INITIALIZING,
      protocol: initialProtocol,
      openedAt: now,
      updatedAt: now,
    };
    this.sessions.set(sessionId, session);
    this.emit(sessionId, StreamState.IDLE, StreamState.INITIALIZING, "Session created");

    if (shouldValidate) {
      const prev = session.state;
      session.state = StreamState.VALIDATING;
      session.updatedAt = new Date().toISOString();
      this.emit(sessionId, prev, StreamState.VALIDATING, "Validating source stream");

      try {
        const summary = await this.validateSource(
          validatedReq.source.url,
          validatedReq.source.referer,
        );
        session.validation = summary;
        session.resolvedUrl = summary.finalUrl || validatedReq.source.url;
        session.protocol = summary.protocol;
        session.qualityTier = summary.qualityTier;
        session.updatedAt = new Date().toISOString();
        if (!summary.valid) {
          session.state = StreamState.ERROR;
          this.emit(
            sessionId,
            StreamState.VALIDATING,
            StreamState.ERROR,
            summary.reason || "Source validation failed",
            StreamErrorCode.INVALID_SOURCE,
          );
          throw new StreamEngineError(
            StreamErrorCode.INVALID_SOURCE,
            summary.reason || "Stream source failed validation.",
          );
        }
      } catch (err) {
        if (err instanceof StreamEngineError) {
          throw err;
        }
        session.state = StreamState.ERROR;
        session.updatedAt = new Date().toISOString();
        const msg = err instanceof Error ? err.message : "Validation error";
        this.emit(
          sessionId,
          StreamState.VALIDATING,
          StreamState.ERROR,
          msg,
          StreamErrorCode.ENGINE_INTERNAL_ERROR,
        );
        throw new StreamEngineError(StreamErrorCode.ENGINE_INTERNAL_ERROR, msg);
      }
    }

    const prevState = session.state;
    session.state = StreamState.OPEN;
    session.updatedAt = new Date().toISOString();
    this.emit(sessionId, prevState, StreamState.OPEN, "Stream opened");
    return { ...session };
  }

  public async closeStream(sessionId: string): Promise<void> {
    this.lifecycle.assertReady();
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new StreamEngineError(
        StreamErrorCode.SESSION_NOT_FOUND,
        `Session not found: ${sessionId}`,
      );
    }
    const prev = session.state;
    session.state = StreamState.CLOSING;
    session.updatedAt = new Date().toISOString();
    this.emit(sessionId, prev, StreamState.CLOSING, "Closing stream");
    session.state = StreamState.CLOSED;
    session.updatedAt = new Date().toISOString();
    this.sessions.delete(sessionId);
    this.emit(sessionId, StreamState.CLOSING, StreamState.CLOSED, "Stream closed");
  }

  public getSessionState(sessionId: string): StreamState {
    this.lifecycle.assertReady();
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new StreamEngineError(
        StreamErrorCode.SESSION_NOT_FOUND,
        `Session not found: ${sessionId}`,
      );
    }
    return session.state;
  }

  public async dispose(): Promise<void> {
    await this.lifecycle.dispose(() => {
      for (const [id, session] of this.sessions.entries()) {
        const prev = session.state;
        session.state = StreamState.CLOSED;
        this.emit(id, prev, StreamState.CLOSED, "Engine disposed");
      }
      this.sessions.clear();
      this.listeners.clear();
    });
  }

  // ---- Non-UI Engine Capabilities (Stream-Core-Engine-v2) ----

  public parseM3u(content: string): M3uParseSummary {
    if (typeof content !== "string" || !content.trim()) {
      return { total: 0, accepted: 0, rejected: 0, entries: [] };
    }
    const rawItems = parseM3uText(content);
    const entries: M3uParsedEntry[] = [];
    let rejected = 0;
    for (const raw of rawItems) {
      const mapped = this.dtoMapper.mapM3uEntry(raw as unknown as Record<string, unknown>);
      if (mapped) entries.push(mapped);
      else rejected++;
    }
    return {
      total: rawItems.length,
      accepted: entries.length,
      rejected,
      entries,
    };
  }

  public detectSeries(title: string, groupTitle?: string): SeriesMeta | null {
    return this.dtoMapper.mapSeriesMeta(title, groupTitle);
  }

  public pickUserAgent(): string {
    return randomProfile().ua;
  }

  public async validateSource(url: string, referer?: string): Promise<StreamValidationSummary> {
    this.lifecycle.assertReady();
    this.dtoMapper.assertAllowedHttpUrl(url);
    try {
      const raw = await validateStream(url, referer);
      const mapped = this.dtoMapper.mapValidationResult(
        url,
        raw as unknown as Record<string, unknown>,
      );
      // Enrich DRM flag if manifest info leaked through without explicit boolean
      if (!mapped.drmDetected && typeof (raw as unknown as Record<string, unknown>)?.manifestPreview === "string") {
        const drm = detectDRM(String((raw as unknown as Record<string, unknown>).manifestPreview));
        mapped.drmDetected = drm !== "NONE";
      }
      return mapped;
    } catch (err) {
      throw new StreamEngineError(
        StreamErrorCode.ENGINE_INTERNAL_ERROR,
        err instanceof Error ? err.message : "Stream validation failed.",
      );
    }
  }

  public resolveChannel(url: string, hintTitle?: string): ChannelResolutionSummary | null {
    if (!url || typeof url !== "string") return null;
    try {
      const raw = resolveChannelFromUrl(url, hintTitle || "");
      return this.dtoMapper.mapChannelResolution(raw as unknown as Record<string, unknown>);
    } catch {
      return null;
    }
  }

  public async runCrawl(request: CrawlRequest): Promise<CrawlSummary> {
    this.lifecycle.assertReady();
    if (!this.config.enableCrawler) {
      return { ok: false, pagesVisited: 0, discovered: 0, items: [], errors: ["Crawler disabled in config."] };
    }
    const maxPages = Math.min(Math.max(request.maxPages ?? 2, 1), 10);
    const maxItems = Math.min(Math.max(request.maxItems ?? 50, 1), 300);
    const errors: string[] = [];
    const collected: CrawlDiscoveredItem[] = [];
    let pagesVisited = 0;

    try {
      if (request.seedUrl) {
        this.dtoMapper.assertAllowedHttpUrl(request.seedUrl);
        const typeMap: Record<string, "series" | "movie" | "live_tv" | "news" | "program"> = {
          Series: "series",
          Movies: "movie",
          "Live TV": "live_tv",
          "TV Programs": "program",
          Radio: "live_tv",
        };
        const recon = await discoverCatalogAdaptive(
          {
            url: request.seedUrl,
            type: typeMap[request.category || "Movies"] || "movie",
            category: request.category || "Movies",
            platform: "nexora-crawler",
          },
          maxPages,
        );
        pagesVisited = Math.max(1, maxPages);
        for (const item of recon.items || []) {
          if (collected.length >= maxItems) break;
          const mapped = this.dtoMapper.mapCrawlItem(
            item as unknown as Record<string, unknown>,
            "adaptive-recon",
          );
          if (mapped) collected.push(mapped);
        }
        if (Array.isArray(recon.logs)) {
          errors.push(...recon.logs.filter((l) => /error|hata|fail/i.test(l)).slice(0, 5));
        }
      } else {
        const cycle = await runAutonomousEngineCycle(
          {
            query: request.query,
            category:
              request.category === "Movies"
                ? "movie"
                : request.category === "Series"
                  ? "series"
                  : request.category === "Live TV"
                    ? "live-tv"
                    : undefined,
          },
          "api",
        );
        pagesVisited = 1;
        const rawList = Array.isArray((cycle as unknown as Record<string, unknown>)?.candidates)
          ? ((cycle as unknown as Record<string, unknown>).candidates as Array<Record<string, unknown>>)
          : [];
        for (const item of rawList) {
          if (collected.length >= maxItems) break;
          const mapped = this.dtoMapper.mapCrawlItem(item, "autonomous-engine");
          if (mapped) collected.push(mapped);
        }
      }
      return {
        ok: true,
        pagesVisited,
        discovered: collected.length,
        items: collected,
        errors,
      };
    } catch (err) {
      return {
        ok: false,
        pagesVisited,
        discovered: collected.length,
        items: collected,
        errors: [err instanceof Error ? err.message : "Crawler execution error"],
      };
    }
  }

  public async runAgentCycle(opts: { maxItems?: number } = {}): Promise<AgentCycleSummary> {
    this.lifecycle.assertReady();
    if (!this.config.enableAiAgents || !this.config.enableAutomation) {
      return {
        ok: false,
        ranAt: new Date().toISOString(),
        discoveredCount: 0,
        validatedCount: 0,
        healedCount: 0,
        activeAiRoles: [],
        message: "AI agents or automation disabled in config.",
      };
    }
    try {
      const dashboard = getMultiAiRoleDashboardState();
      const activeRoles = dashboard.roles.filter((r) => r.enabled).map((r) => r.roleId);
      const maint = await runAiMaintenanceAgent();
      const pending = await runPendingVerification(Math.min(opts.maxItems ?? 10, 50)).catch(
        () => null,
      );
      const mRec = maint as unknown as Record<string, unknown>;
      const pRec = (pending || {}) as Record<string, unknown>;
      return {
        ok: true,
        ranAt: new Date().toISOString(),
        discoveredCount: Number(mRec.discovered || mRec.checked || 0),
        validatedCount: Number(pRec.verified || pRec.checked || 0),
        healedCount: Number(mRec.healed || mRec.fixed || 0),
        activeAiRoles: activeRoles,
        message: "Core Stream Engine AI agent cycle completed.",
      };
    } catch (err) {
      return {
        ok: false,
        ranAt: new Date().toISOString(),
        discoveredCount: 0,
        validatedCount: 0,
        healedCount: 0,
        activeAiRoles: [],
        message: err instanceof Error ? err.message : "Agent cycle error.",
      };
    }
  }

  public async runSelfHeal(): Promise<HealSummary> {
    this.lifecycle.assertReady();
    if (!this.config.enableSelfHealing) {
      return {
        ok: false,
        checked: 0,
        recovered: 0,
        quarantined: 0,
        deduped: 0,
        message: "Self-healing disabled in config.",
      };
    }
    try {
      const health = await runHealthCheck();
      const hRec = health as unknown as Record<string, unknown>;
      return {
        ok: true,
        checked: Number(hRec.checked || hRec.total || 0),
        recovered: Number(hRec.recovered || hRec.restored || hRec.ok || 0),
        quarantined: Number(hRec.deactivated || hRec.dead || hRec.quarantined || 0),
        deduped: Number(hRec.deduped || 0),
        message: "Core Stream Engine self-healing pass completed.",
      };
    } catch (err) {
      return {
        ok: false,
        checked: 0,
        recovered: 0,
        quarantined: 0,
        deduped: 0,
        message: err instanceof Error ? err.message : "Self-heal error.",
      };
    }
  }

  public async probeCdn(url: string, referer?: string): Promise<CdnProbeSummary> {
    this.lifecycle.assertReady();
    this.dtoMapper.assertAllowedHttpUrl(url);
    const started = Date.now();
    const checkedAt = new Date().toISOString();
    const ua = this.pickUserAgent();
    const headers: Record<string, string> = { "User-Agent": ua };
    if (referer) headers.Referer = referer;

    try {
      const [valRaw, segRaw, drmRaw] = await Promise.all([
        validateStream(url, referer).catch(() => null),
        probeBinarySegment(url, headers, 4500).catch(() => null),
        analyzeManifestDrm({ url }).catch(() => null),
      ]);
      const vRec = (valRaw || {}) as Record<string, unknown>;
      const drmSystem = String(
        (drmRaw as unknown as Record<string, unknown>)?.drm || "NONE",
      ).toUpperCase();
      const protocol = this.dtoMapper.detectProtocol(String(vRec.finalUrl || url));
      const segmentOk = Boolean(segRaw?.ok);
      const valid = Boolean(vRec.ok) || segmentOk;

      return {
        url,
        ok: valid,
        statusCode: typeof vRec.status === "number" ? vRec.status : segRaw?.status,
        protocol,
        segmentOk,
        segmentBytes: Number(segRaw?.bytes || 0),
        segmentStatus: segRaw?.status,
        drmDetected: drmSystem !== "NONE" && drmSystem !== "UNKNOWN" && drmSystem !== "",
        drmSystem,
        qualityTier: typeof vRec.qualityTier === "string" ? vRec.qualityTier : undefined,
        resolution: typeof vRec.resolution === "string" ? vRec.resolution : undefined,
        bitrateKbps: typeof vRec.bitrateKbps === "number" ? vRec.bitrateKbps : undefined,
        responseMs: typeof vRec.responseMs === "number" ? vRec.responseMs : Date.now() - started,
        finalUrl: typeof vRec.finalUrl === "string" ? vRec.finalUrl : url,
        reason: typeof vRec.reason === "string" ? vRec.reason : valid ? undefined : "CDN verification failed.",
        checkedAt,
      };
    } catch (err) {
      return {
        url,
        ok: false,
        protocol: this.dtoMapper.detectProtocol(url),
        segmentOk: false,
        segmentBytes: 0,
        drmDetected: false,
        drmSystem: "UNKNOWN",
        responseMs: Date.now() - started,
        reason: err instanceof Error ? err.message : "CDN probe failed.",
        checkedAt,
      };
    }
  }

  public async listVerifiedProxies(): Promise<ProxySummary[]> {
    this.lifecycle.assertReady();
    try {
      const rows = await loadProxies();
      const nowIso = new Date().toISOString();
      return rows.map((p) => ({
        id: String(p.id),
        label: String(p.label || "Proxy"),
        country: p.country || undefined,
        safe: !isSelfReferencingProxy(p.template),
        successCount: Number(p.success_count || 0),
        failCount: Number(p.fail_count || 0),
        banCount: Number(p.ban_count || 0),
        inCooldown: Boolean(p.cooldown_until && p.cooldown_until > nowIso),
      }));
    } catch {
      return [];
    }
  }

  public async verifyProxy(template: string): Promise<ProxyVerifySummary> {
    this.lifecycle.assertReady();
    const raw = String(template || "").trim();
    if (!raw || !/^https?:\/\//i.test(raw)) {
      return { template: raw, safe: false, selfReferencing: false, reachable: false, reason: "Invalid proxy URL scheme." };
    }
    const selfRef = isSelfReferencingProxy(raw);
    if (selfRef) {
      return {
        template: raw,
        safe: false,
        selfReferencing: true,
        reachable: false,
        reason: "Self-referencing proxy template blocked (SSRF protection).",
      };
    }
    const probeUrl = raw.includes("{url}")
      ? raw.replace(/\{url\}/g, encodeURIComponent("https://example.com"))
      : raw;
    try {
      this.dtoMapper.assertAllowedHttpUrl(probeUrl);
    } catch (err) {
      return {
        template: raw,
        safe: false,
        selfReferencing: false,
        reachable: false,
        reason: err instanceof Error ? err.message : "Blocked proxy host.",
      };
    }
    const t0 = Date.now();
    try {
      const res = await fetch(probeUrl, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
      });
      return {
        template: raw,
        safe: true,
        selfReferencing: false,
        reachable: res.status >= 200 && res.status < 500,
        statusCode: res.status,
        latencyMs: Date.now() - t0,
      };
    } catch (err) {
      return {
        template: raw,
        safe: true,
        selfReferencing: false,
        reachable: false,
        latencyMs: Date.now() - t0,
        reason: err instanceof Error ? err.message : "Proxy unreachable.",
      };
    }
  }

  public async reportProxyOutcome(
    id: string,
    outcome: "success" | "fail" | "ban",
    reason?: string,
  ): Promise<void> {
    this.lifecycle.assertReady();
    await reportProxy(id, outcome, reason);
  }

  public async runConsortiumAudit(opts: { repair?: boolean } = {}): Promise<ConsortiumAuditSummary> {
    this.lifecycle.assertReady();
    try {
      const report = await runFullSystemConsortiumAudit({ repair: Boolean(opts.repair) });
      const rRec = report as unknown as Record<string, unknown>;
      return {
        ok: true,
        ranAt: new Date().toISOString(),
        totalAudited: Number(rRec.totalStreams || rRec.audited || 0),
        issuesFound: Number(rRec.issuesCount || (Array.isArray(rRec.findings) ? rRec.findings.length : 0)),
        repaired: Boolean(opts.repair),
        message: String(rRec.summary || "Tri-AI consortium audit completed."),
      };
    } catch (err) {
      return {
        ok: false,
        ranAt: new Date().toISOString(),
        totalAudited: 0,
        issuesFound: 0,
        repaired: false,
        message: err instanceof Error ? err.message : "Consortium audit failed.",
      };
    }
  }

  public async runMasterCycle(): Promise<MasterEngineSummary> {
    this.lifecycle.assertReady();
    try {
      await runMasterEngineCycle({}, "api");
      const status = await getMasterEngineStatus().catch(() => null);
      const sRec = (status || {}) as Record<string, unknown>;
      return {
        ok: true,
        ranAt: new Date().toISOString(),
        activeSources: Number(sRec.activeSources || sRec.totalSources || 0),
        message: "Master stream engine cycle completed.",
      };
    } catch (err) {
      return {
        ok: false,
        ranAt: new Date().toISOString(),
        activeSources: 0,
        message: err instanceof Error ? err.message : "Master cycle failed.",
      };
    }
  }

  public async runVodQualityUpgrade(limit = 20): Promise<VodUpgradeSummary> {
    this.lifecycle.assertReady();
    try {
      const res = await upgradeLowResVodStreamsInDb(Math.min(Math.max(limit, 1), 100));
      const rRec = res as unknown as Record<string, unknown>;
      return {
        ok: true,
        audited: Number(rRec.audited || 0),
        upgradedToFullHd: Number(rRec.upgradedToFullHd || 0),
        verifiedRealQuality: Number(rRec.verifiedRealQuality || 0),
        removedAudioOrDead: Number(rRec.removedAudioOrDead || 0),
        message: "VOD quality upgrade pass completed.",
      };
    } catch (err) {
      return {
        ok: false,
        audited: 0,
        upgradedToFullHd: 0,
        verifiedRealQuality: 0,
        removedAudioOrDead: 0,
        message: err instanceof Error ? err.message : "VOD quality upgrade failed.",
      };
    }
  }

  public async syncEngineEpg(limitPerSource = 4000): Promise<EngineEpgSyncSummary> {
    this.lifecycle.assertReady();
    try {
      const res = await syncEpg(Math.min(Math.max(limitPerSource, 100), 10000));
      const count = typeof res === "number" ? res : Number((res as unknown as Record<string, unknown>)?.total || 0);
      return {
        ok: true,
        syncedPrograms: count,
        message: `EPG sync completed (${count} programs).`,
      };
    } catch (err) {
      return {
        ok: false,
        syncedPrograms: 0,
        message: err instanceof Error ? err.message : "EPG sync failed.",
      };
    }
  }

  public async runCategorySanitization(): Promise<CategorySanitizeSummary> {
    this.lifecycle.assertReady();
    try {
      cleanAllCategoriesAndChannels();
      return { ok: true, message: "Engine category sanitization completed." };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Category sanitization failed." };
    }
  }

  public getSchedulerStatus(): EngineSchedulerStatus {
    try {
      const sched = getActiveSchedulerStatus() as unknown as Record<string, unknown>;
      const hb = getAutonomousVodHeartbeat() as unknown as Record<string, unknown>;
      const intervals = getConfiguredIntervals() as unknown as Record<string, number>;
      return {
        active: Boolean(sched?.active ?? sched?.started ?? false),
        running: Boolean(hb?.running ?? false),
        lastHeartbeatAt: typeof hb?.lastRunAt === "string" ? hb.lastRunAt : typeof hb?.updatedAt === "string" ? hb.updatedAt : undefined,
        intervals,
        summary: { scheduler: sched, heartbeat: hb },
      };
    } catch {
      return { active: false, running: false };
    }
  }

  public async backfillMissingPosters(limit = 50): Promise<PosterBackfillSummary> {
    this.lifecycle.assertReady();
    try {
      const inheritedSeriesPosters = Number(inheritSeriesPostersFromDb() || 0);
      const res = await backfillMissingVodPosters(Math.min(Math.max(limit, 1), 200));
      const rec = (res || {}) as unknown as Record<string, unknown>;
      const resolvedCount = Number(rec.updated || rec.resolved || rec.fixed || 0);
      return {
        ok: true,
        inheritedSeriesPosters,
        resolvedCount,
        message: `Poster backfill completed (inherited: ${inheritedSeriesPosters}, resolved: ${resolvedCount}).`,
      };
    } catch (err) {
      return {
        ok: false,
        inheritedSeriesPosters: 0,
        resolvedCount: 0,
        message: err instanceof Error ? err.message : "Poster backfill failed.",
      };
    }
  }

  public async runTurkishVodWorker(batchSize = 10): Promise<TurkishVodWorkerSummary> {
    this.lifecycle.assertReady();
    try {
      const res = await runVodWorker(Math.min(Math.max(batchSize, 1), 50));
      const rec = (res || {}) as unknown as Record<string, unknown>;
      const overview = getVodOverviewData() as unknown as Record<string, unknown>;
      return {
        ok: true,
        processed: Number(rec.processed || rec.checked || 0),
        added: Number(rec.added || rec.inserted || 0),
        overview,
        message: "Turkish media VOD worker pass completed.",
      };
    } catch (err) {
      return {
        ok: false,
        processed: 0,
        added: 0,
        message: err instanceof Error ? err.message : "Turkish VOD worker failed.",
      };
    }
  }

  public getTvBroStatus(): TvBroStatusSummary {
    try {
      const raw = getTvBroEngineStatus() as unknown as Record<string, unknown>;
      return {
        available: true,
        playwrightAvailable: Boolean(raw?.playwrightAvailable ?? raw?.playwright ?? false),
        details: raw || {},
      };
    } catch {
      return { available: false, playwrightAvailable: false, details: {} };
    }
  }

  public async runForumCrawl(opts: { maxSites?: number } = {}): Promise<ForumCrawlSummary> {
    this.lifecycle.assertReady();
    if (!this.config.enableCrawler) {
      return { ok: false, discovered: 0, message: "Crawler disabled in config." };
    }
    try {
      const res = await runForumCrawler({ maxSites: Math.min(Math.max(opts.maxSites ?? 2, 1), 10) } as any);
      const rec = (res || {}) as unknown as Record<string, unknown>;
      const discovered = Number(rec.added || rec.discovered || rec.found || 0);
      return {
        ok: true,
        discovered,
        message: `Forum crawl completed (discovered: ${discovered}).`,
      };
    } catch (err) {
      return {
        ok: false,
        discovered: 0,
        message: err instanceof Error ? err.message : "Forum crawl failed.",
      };
    }
  }

  public async searchEngineYouTube(query: string): Promise<EngineYouTubeSearchResult[]> {
    this.lifecycle.assertReady();
    const q = String(query || "").trim();
    if (!q) return [];
    try {
      const items = await searchYouTube(q);
      return (items || []).slice(0, 20).map((v) => {
        const rec = v as unknown as Record<string, unknown>;
        const videoId = String(rec.id || rec.videoId || "");
        return {
          videoId,
          title: String(rec.title || ""),
          url: String(rec.url || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : "")),
          durationSeconds: typeof rec.durationSec === "number" ? rec.durationSec : typeof rec.durationSeconds === "number" ? rec.durationSeconds : undefined,
          channel: typeof rec.channel === "string" ? rec.channel : undefined,
          acceptedAsMovie: acceptVideo(v, "movie"),
          acceptedAsSeries: acceptVideo(v, "series"),
        };
      });
    } catch {
      return [];
    }
  }

  public evaluateNomosPolicy(action: string): NomosPolicyDecision {
    try {
      const decision = evaluateAutonomousAction(action as any);
      return {
        action: String(action || ""),
        allowed: Boolean(decision?.allowed),
        zeroDeleteEnforced: Boolean(NOMOS_ZERO_DELETE_POLICY),
        reason: String(decision?.reason || ""),
      };
    } catch {
      return {
        action: String(action || ""),
        allowed: false,
        zeroDeleteEnforced: true,
        reason: "NOMOS guard blocked unknown action.",
      };
    }
  }

  public detectStreamFormat(url: string, contentType = ""): StreamFormatDetection {
    const cleanUrl = String(url || "").trim();
    return {
      url: cleanUrl,
      privateOrLoopback: isPrivateOrLoopback(cleanUrl),
      detectedType: String(detectStreamType(cleanUrl, contentType)),
    };
  }

  public async getEngineStatus(): Promise<StreamEngineStatus> {
    let aiProviders: string[] = [];
    try {
      const dash = getMultiAiRoleDashboardState();
      aiProviders = dash.providers.filter((p) => p.configured).map((p) => p.provider);
    } catch {
      aiProviders = [];
    }
    return {
      initialized: this.lifecycle.isInitialized(),
      disposed: this.lifecycle.isDisposed(),
      activeSessions: this.sessions.size,
      engineVersion: "Stream-Core-Engine-v2",
      capabilities: {
        automation: this.config.enableAutomation,
        aiAgents: this.config.enableAiAgents,
        mediaCrawler: this.config.enableCrawler,
        m3uParser: true,
        selfHealing: this.config.enableSelfHealing,
        validation: true,
        cdnProbe: true,
        proxyPool: true,
        consortiumAudit: true,
        masterEngine: true,
        vodQualityUpgrade: true,
        epgSync: true,
        scheduler: true,
        categorySanitization: true,
        posterResolver: true,
        turkishMediaCrawler: true,
        tvBroAgent: true,
        forumCrawler: true,
        youtubeSearch: true,
        nomosGuard: true,
        streamDetector: true,
      },
      aiProvidersConfigured: aiProviders,
    };
  }
}
