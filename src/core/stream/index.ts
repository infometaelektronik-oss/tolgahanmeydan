import { CoreStreamEngineAdapter } from "./adapter/CoreStreamEngineAdapter.ts";
import type { StreamEngineConfig } from "./config/StreamEngineConfig.ts";
import type { IStreamEngineAdapter } from "./contracts/IStreamEngineAdapter.ts";

// Strictly export ONLY Nexora domain contracts, errors, config, lifecycle, adapter class, and singleton helper.
// Zero raw DTOs, types, or internal modules from Stream-Core-Engine-v2 are exported here.
export { StreamErrorCode, StreamErrors, StreamEngineError } from "./contracts/StreamErrors.ts";
export { StreamState } from "./contracts/StreamModels.ts";
export type {
  AgentCycleSummary,
  CategorySanitizeSummary,
  CdnProbeSummary,
  ChannelResolutionSummary,
  ConsortiumAuditSummary,
  CrawlDiscoveredItem,
  CrawlRequest,
  CrawlSummary,
  EngineEpgSyncSummary,
  EngineSchedulerStatus,
  EngineYouTubeSearchResult,
  ForumCrawlSummary,
  HealSummary,
  M3uParseSummary,
  M3uParsedEntry,
  MasterEngineSummary,
  NomosPolicyDecision,
  PosterBackfillSummary,
  ProxySummary,
  ProxyVerifySummary,
  SeriesMeta,
  StreamEngineStatus,
  StreamFormatDetection,
  StreamOpenRequest,
  StreamSession,
  StreamSource,
  StreamStateEvent,
  StreamValidationSummary,
  TurkishVodWorkerSummary,
  TvBroStatusSummary,
  VodUpgradeSummary,
} from "./contracts/StreamModels.ts";
export type { IStreamEngineAdapter } from "./contracts/IStreamEngineAdapter.ts";
export { StreamEngineConfigSchema, parseStreamEngineConfig } from "./config/StreamEngineConfig.ts";
export type { StreamEngineConfig } from "./config/StreamEngineConfig.ts";
export { StreamLifecycleManager } from "./lifecycle/StreamLifecycleManager.ts";
export { CoreStreamEngineAdapter } from "./adapter/CoreStreamEngineAdapter.ts";

let singleton: IStreamEngineAdapter | null = null;

export async function getCoreStreamEngine(
  config?: Partial<StreamEngineConfig>,
): Promise<IStreamEngineAdapter> {
  if (!singleton) {
    singleton = new CoreStreamEngineAdapter();
    await singleton.initialize(config ?? {});
  }
  return singleton;
}

export async function resetCoreStreamEngine(): Promise<void> {
  if (singleton) {
    await singleton.dispose();
    singleton = null;
  }
}
