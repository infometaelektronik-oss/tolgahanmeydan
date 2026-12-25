import type { StreamErrorCode } from "./StreamErrors.ts";

export const StreamState = {
  IDLE: "IDLE",
  INITIALIZING: "INITIALIZING",
  VALIDATING: "VALIDATING",
  OPEN: "OPEN",
  DEGRADED: "DEGRADED",
  CLOSING: "CLOSING",
  CLOSED: "CLOSED",
  ERROR: "ERROR",
} as const;

export type StreamState = (typeof StreamState)[keyof typeof StreamState];

export interface StreamSource {
  id?: string;
  url: string;
  title?: string;
  category?: "Live TV" | "Series" | "Movies" | "Radio" | "TV Programs";
  referer?: string;
  userAgent?: string;
  country?: string;
  isForeign?: boolean;
}

export interface StreamOpenRequest {
  source: StreamSource;
  validateBeforeOpen?: boolean;
  timeoutMs?: number;
}

export interface StreamValidationSummary {
  url: string;
  valid: boolean;
  statusCode?: number;
  protocol: "hls" | "mp4" | "dash" | "audio" | "youtube" | "unknown";
  qualityTier?: string;
  resolutionLabel?: string;
  drmDetected: boolean;
  reason?: string;
  finalUrl?: string;
  checkedAt: string;
}

export interface StreamSession {
  sessionId: string;
  source: StreamSource;
  resolvedUrl: string;
  state: StreamState;
  protocol: "hls" | "mp4" | "dash" | "audio" | "youtube" | "unknown";
  qualityTier?: string;
  validation?: StreamValidationSummary;
  openedAt: string;
  updatedAt: string;
}

export interface StreamStateEvent {
  sessionId: string;
  previousState: StreamState;
  state: StreamState;
  timestamp: string;
  reason?: string;
  errorCode?: StreamErrorCode;
}

export interface SeriesMeta {
  seriesTitle: string;
  season: number;
  episode: number;
}

export interface M3uParsedEntry {
  title: string;
  url: string;
  groupTitle?: string;
  logoUrl?: string;
  tvgId?: string;
  country?: string;
  category: "Live TV" | "Series" | "Movies" | "Radio" | "TV Programs";
  seriesMeta?: SeriesMeta;
  referer?: string;
}

export interface M3uParseSummary {
  total: number;
  accepted: number;
  rejected: number;
  entries: M3uParsedEntry[];
}

export interface ChannelResolutionSummary {
  title: string;
  category: string;
  country?: string;
  confidence: number;
}

export interface CrawlRequest {
  seedUrl?: string;
  query?: string;
  maxPages?: number;
  maxItems?: number;
  category?: "Live TV" | "Series" | "Movies" | "Radio" | "TV Programs";
}

export interface CrawlDiscoveredItem {
  title: string;
  url: string;
  category: "Live TV" | "Series" | "Movies" | "Radio" | "TV Programs";
  posterUrl?: string;
  subCategory?: string;
  source: string;
}

export interface CrawlSummary {
  ok: boolean;
  pagesVisited: number;
  discovered: number;
  items: CrawlDiscoveredItem[];
  errors: string[];
}

export interface AgentCycleSummary {
  ok: boolean;
  ranAt: string;
  discoveredCount: number;
  validatedCount: number;
  healedCount: number;
  activeAiRoles: string[];
  message: string;
}

export interface HealSummary {
  ok: boolean;
  checked: number;
  recovered: number;
  quarantined: number;
  deduped: number;
  message: string;
}

export interface StreamEngineStatus {
  initialized: boolean;
  disposed: boolean;
  activeSessions: number;
  engineVersion: string;
  capabilities: {
    automation: boolean;
    aiAgents: boolean;
    mediaCrawler: boolean;
    m3uParser: boolean;
    selfHealing: boolean;
    validation: boolean;
    cdnProbe: boolean;
    proxyPool: boolean;
    consortiumAudit: boolean;
    masterEngine: boolean;
    vodQualityUpgrade: boolean;
    epgSync: boolean;
    scheduler: boolean;
    categorySanitization: boolean;
    posterResolver: boolean;
    turkishMediaCrawler: boolean;
    tvBroAgent: boolean;
    forumCrawler: boolean;
    youtubeSearch: boolean;
    nomosGuard: boolean;
    streamDetector: boolean;
  };
  aiProvidersConfigured: string[];
}

export interface CdnProbeSummary {
  url: string;
  ok: boolean;
  statusCode?: number;
  protocol: "hls" | "mp4" | "dash" | "audio" | "youtube" | "unknown";
  segmentOk: boolean;
  segmentBytes: number;
  segmentStatus?: number;
  drmDetected: boolean;
  drmSystem: string;
  qualityTier?: string;
  resolution?: string;
  bitrateKbps?: number;
  responseMs?: number;
  finalUrl?: string;
  reason?: string;
  checkedAt: string;
}

export interface ProxySummary {
  id: string;
  label: string;
  country?: string;
  safe: boolean;
  successCount: number;
  failCount: number;
  banCount: number;
  inCooldown: boolean;
}

export interface ProxyVerifySummary {
  template: string;
  safe: boolean;
  selfReferencing: boolean;
  reachable: boolean;
  statusCode?: number;
  latencyMs?: number;
  reason?: string;
}

export interface ConsortiumAuditSummary {
  ok: boolean;
  ranAt: string;
  totalAudited: number;
  issuesFound: number;
  repaired: boolean;
  message: string;
}

export interface MasterEngineSummary {
  ok: boolean;
  ranAt: string;
  activeSources: number;
  message: string;
}

export interface VodUpgradeSummary {
  ok: boolean;
  audited: number;
  upgradedToFullHd: number;
  verifiedRealQuality: number;
  removedAudioOrDead: number;
  message: string;
}

export interface EngineEpgSyncSummary {
  ok: boolean;
  syncedPrograms: number;
  message: string;
}

export interface CategorySanitizeSummary {
  ok: boolean;
  message: string;
}

export interface EngineSchedulerStatus {
  active: boolean;
  running: boolean;
  lastHeartbeatAt?: string;
  intervals?: Record<string, number>;
  summary?: Record<string, unknown>;
}

export interface PosterBackfillSummary {
  ok: boolean;
  inheritedSeriesPosters: number;
  resolvedCount: number;
  message: string;
}

export interface TurkishVodWorkerSummary {
  ok: boolean;
  processed: number;
  added: number;
  overview?: Record<string, unknown>;
  message: string;
}

export interface TvBroStatusSummary {
  available: boolean;
  playwrightAvailable: boolean;
  details: Record<string, unknown>;
}

export interface ForumCrawlSummary {
  ok: boolean;
  discovered: number;
  message: string;
}

export interface EngineYouTubeSearchResult {
  videoId: string;
  title: string;
  url: string;
  durationSeconds?: number;
  channel?: string;
  acceptedAsMovie: boolean;
  acceptedAsSeries: boolean;
}

export interface NomosPolicyDecision {
  action: string;
  allowed: boolean;
  zeroDeleteEnforced: boolean;
  reason: string;
}

export interface StreamFormatDetection {
  url: string;
  privateOrLoopback: boolean;
  detectedType: string;
}
