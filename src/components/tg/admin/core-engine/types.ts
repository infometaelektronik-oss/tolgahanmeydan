export interface CoreEngineStreamRow {
  id: string;
  title: string;
  type?: string;
  category?: string;
  stream_url?: string;
  poster_image_url?: string | null;
  quality_tier?: string | null;
  resolution?: string | null;
  release_year?: number | null;
  season_number?: number | null;
  episode_number?: number | null;
  broadcaster?: string | null;
  platform_brand?: string | null;
  source?: string | null;
  status?: string;
  quarantine_reason?: string | null;
  failure_count?: number;
  retry_count?: number;
  last_http_status?: number | null;
  updated_at?: string | null;
}

export interface DualStatusResponse {
  ok: boolean;
  embedded: {
    counts?: {
      total?: number;
      active?: number;
      quarantined?: number;
      inactive?: number;
      dead?: number;
      retryQueue?: number;
    };
    schedulerRunning: boolean;
    startedAt: string | null;
    activeTasks: string[];
    lastRunAt: Record<string, string>;
    cycleRunning: boolean;
    modulesCount: number;
    aiSkillsCount: number;
    vodOverview?: Record<string, any>;
  };
  remote: {
    configured: boolean;
    hasApiKey: boolean;
    connected: boolean;
    latencyMs: number | null;
    httpStatus: number | null;
    lastSync: string | null;
    manifestCounts: Record<string, number> | null;
    error: string | null;
  };
  sources: {
    total: number;
    embedded_engine: number;
    remote_core: number;
    curated: number;
    unknownCount: number;
    byCategory: Record<string, number>;
  };
  aiProviders: Array<{
    provider: string;
    label: string;
    configured: boolean;
    coolingDown: boolean;
    cooldownRemainingSec: number;
    lastError: string | null;
    rateLimitPerMin?: number;
    remainingThisMin?: number;
  }>;
  aiRoles: Array<{
    roleId: string;
    label: string;
    description: string;
    primaryProvider: string;
    primaryModel: string;
    enabled: boolean;
    skillFile?: string;
    skillLoaded?: boolean;
  }>;
  aiRoleStats: Record<
    string,
    {
      roleId: string;
      calls: number;
      approved: number;
      rejected: number;
      lastRunAt: string | null;
      lastProvider: string | null;
      lastModel: string | null;
      lastSummary: string | null;
    }
  >;
  settings: {
    hideUnknown: boolean;
    proxyDirectFallback: boolean;
  };
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("tr-TR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}
