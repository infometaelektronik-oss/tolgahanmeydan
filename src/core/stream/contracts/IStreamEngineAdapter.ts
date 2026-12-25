import type { StreamEngineConfig } from "../config/StreamEngineConfig.ts";
import type {
  AgentCycleSummary,
  CategorySanitizeSummary,
  CdnProbeSummary,
  ChannelResolutionSummary,
  ConsortiumAuditSummary,
  CrawlRequest,
  CrawlSummary,
  EngineEpgSyncSummary,
  EngineSchedulerStatus,
  EngineYouTubeSearchResult,
  ForumCrawlSummary,
  HealSummary,
  M3uParseSummary,
  MasterEngineSummary,
  NomosPolicyDecision,
  PosterBackfillSummary,
  ProxySummary,
  ProxyVerifySummary,
  SeriesMeta,
  StreamFormatDetection,
  StreamOpenRequest,
  StreamSession,
  StreamState,
  StreamStateEvent,
  StreamValidationSummary,
  StreamEngineStatus,
  TurkishVodWorkerSummary,
  TvBroStatusSummary,
  VodUpgradeSummary,
} from "../contracts/StreamModels.ts";

/**
 * Single public entry contract for TG TV Nexora.
 * No raw DTOs, enums, errors, or internal types from Stream-Core-Engine-v2 may appear here.
 */
export interface IStreamEngineAdapter {
  // Mandatory core lifecycle & session interface
  initialize(config: Partial<StreamEngineConfig>): Promise<void>;
  openStream(request: StreamOpenRequest): Promise<StreamSession>;
  closeStream(sessionId: string): Promise<void>;
  getSessionState(sessionId: string): StreamState;
  onStateChange(listener: (event: StreamStateEvent) => void): () => void;
  dispose(): Promise<void>;

  // Full non-UI capabilities transferred from Stream-Core-Engine-v2
  parseM3u(content: string): M3uParseSummary;
  detectSeries(title: string, groupTitle?: string): SeriesMeta | null;
  pickUserAgent(seed?: string): string;
  validateSource(url: string, referer?: string): Promise<StreamValidationSummary>;
  probeCdn(url: string, referer?: string): Promise<CdnProbeSummary>;
  listVerifiedProxies(): Promise<ProxySummary[]>;
  verifyProxy(template: string): Promise<ProxyVerifySummary>;
  reportProxyOutcome(id: string, outcome: "success" | "fail" | "ban", reason?: string): Promise<void>;
  resolveChannel(url: string, hintTitle?: string): ChannelResolutionSummary | null;
  runCrawl(request: CrawlRequest): Promise<CrawlSummary>;
  runAgentCycle(opts?: { maxItems?: number }): Promise<AgentCycleSummary>;
  runSelfHeal(opts?: { dryRun?: boolean }): Promise<HealSummary>;
  runConsortiumAudit(opts?: { repair?: boolean }): Promise<ConsortiumAuditSummary>;
  runMasterCycle(): Promise<MasterEngineSummary>;
  runVodQualityUpgrade(limit?: number): Promise<VodUpgradeSummary>;
  syncEngineEpg(limitPerSource?: number): Promise<EngineEpgSyncSummary>;
  runCategorySanitization(): Promise<CategorySanitizeSummary>;
  getSchedulerStatus(): EngineSchedulerStatus;
  backfillMissingPosters(limit?: number): Promise<PosterBackfillSummary>;
  runTurkishVodWorker(batchSize?: number): Promise<TurkishVodWorkerSummary>;
  getTvBroStatus(): TvBroStatusSummary;
  runForumCrawl(opts?: { maxSites?: number }): Promise<ForumCrawlSummary>;
  searchEngineYouTube(query: string): Promise<EngineYouTubeSearchResult[]>;
  evaluateNomosPolicy(action: string): NomosPolicyDecision;
  detectStreamFormat(url: string, contentType?: string): StreamFormatDetection;
  getEngineStatus(): Promise<StreamEngineStatus>;
}
