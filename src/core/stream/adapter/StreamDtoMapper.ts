import { z } from "zod";
import { StreamErrorCode, StreamEngineError } from "../contracts/StreamErrors.ts";
import type {
  ChannelResolutionSummary,
  CrawlDiscoveredItem,
  M3uParsedEntry,
  SeriesMeta,
  StreamOpenRequest,
  StreamValidationSummary,
} from "../contracts/StreamModels.ts";

const StreamSourceSchema = z.object({
  id: z.string().min(1).optional(),
  url: z.string().trim().min(1).max(4000),
  title: z.string().max(300).optional(),
  category: z.enum(["Live TV", "Series", "Movies", "Radio", "TV Programs"]).optional(),
  referer: z.string().max(1000).optional(),
  userAgent: z.string().max(500).optional(),
  country: z.string().max(80).optional(),
  isForeign: z.boolean().optional(),
});

const StreamOpenRequestSchema = z.object({
  source: StreamSourceSchema,
  validateBeforeOpen: z.boolean().optional(),
  timeoutMs: z.number().int().min(500).max(60000).optional(),
});

const SERIES_PATTERNS: RegExp[] = [
  /(.+?)\s+[Ss](\d{1,2})[\s._-]*[Ee](\d{1,3})\b/,
  /(.+?)\s+(\d{1,2})\.\s*[Ss]ezon\s+(\d{1,3})\.\s*[Bb][oö]l[uü]m/i,
  /(.+?)\s+(\d{1,2})x(\d{1,3})\b/i,
  /(.+?)\s+[Bb][oö]l[uü]m\s*(\d{1,4})\b/i,
];

function mapCategory(
  rawCat?: string,
  title = "",
  group = "",
): "Live TV" | "Series" | "Movies" | "Radio" | "TV Programs" {
  const hay = `${rawCat || ""} ${group} ${title}`.toLowerCase();
  if (/radyo|radio|\bfm\b/.test(hay) && !/\btv\b/.test(hay)) return "Radio";
  if (/dizi|series|sezon|bölüm|bolum|s\d{1,2}e\d{1,2}/.test(hay)) return "Series";
  if (/film|movie|sinema|cinema|vod|yesilcam|yeşilçam/.test(hay)) return "Movies";
  if (/program|yarışma|masterchef|survivor|müge/.test(hay)) return "TV Programs";
  return "Live TV";
}

function inferProtocol(url: string): StreamValidationSummary["protocol"] {
  const u = url.toLowerCase();
  if (/youtube\.com|youtu\.be/.test(u)) return "youtube";
  if (/\.m3u8(\?|$)/.test(u)) return "hls";
  if (/\.mpd(\?|$)/.test(u)) return "dash";
  if (/\.(mp3|aac|ogg|m4a)(\?|$)/.test(u)) return "audio";
  if (/\.(mp4|mkv|webm)(\?|$)/.test(u)) return "mp4";
  return "unknown";
}

export class StreamDtoMapper {
  private readonly blockedHosts: string[];

  constructor(blockedHosts: string[] = ["ais-dev-huuxdzemgo7ekmtcd74fbq"]) {
    this.blockedHosts = blockedHosts.map((h) => h.toLowerCase());
  }

  public validateOpenRequest(raw: StreamOpenRequest): StreamOpenRequest {
    const parsed = StreamOpenRequestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new StreamEngineError(
        StreamErrorCode.INVALID_SOURCE,
        "Invalid stream open request payload.",
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    this.assertAllowedHttpUrl(parsed.data.source.url);
    return parsed.data;
  }

  public assertAllowedHttpUrl(rawUrl: string): URL {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new StreamEngineError(
        StreamErrorCode.INVALID_SOURCE,
        `Malformed stream URL: ${rawUrl.slice(0, 80)}`,
      );
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new StreamEngineError(
        StreamErrorCode.INVALID_SOURCE,
        `Unsupported stream protocol: ${parsed.protocol}`,
      );
    }
    const host = parsed.hostname.toLowerCase();
    if (this.blockedHosts.some((b) => host.includes(b))) {
      throw new StreamEngineError(
        StreamErrorCode.INVALID_SOURCE,
        `Blocked preview/proxy host rejected: ${host}`,
      );
    }
    return parsed;
  }

  public detectProtocol(url: string): StreamValidationSummary["protocol"] {
    return inferProtocol(url);
  }

  public mapValidationResult(
    url: string,
    raw: Record<string, unknown> | null | undefined,
  ): StreamValidationSummary {
    const ok = Boolean(raw?.ok ?? raw?.valid);
    const status =
      typeof raw?.httpStatus === "number"
        ? raw.httpStatus
        : typeof raw?.status === "number"
          ? raw.status
          : undefined;
    const drmDetected = Boolean(raw?.drm || raw?.hasDrm || raw?.drmDetected);
    const qualityTier =
      typeof raw?.qualityTier === "string"
        ? raw.qualityTier
        : typeof raw?.qualityLabel === "string"
          ? raw.qualityLabel
          : undefined;
    const resolutionLabel =
      typeof raw?.resolution === "string"
        ? raw.resolution
        : typeof raw?.label === "string"
          ? raw.label
          : undefined;
    const finalUrl = typeof raw?.finalUrl === "string" ? raw.finalUrl : url;
    const reason =
      typeof raw?.reason === "string"
        ? raw.reason
        : typeof raw?.error === "string"
          ? raw.error
          : undefined;

    return {
      url,
      valid: ok,
      statusCode: status,
      protocol: inferProtocol(finalUrl || url),
      qualityTier,
      resolutionLabel,
      drmDetected,
      reason,
      finalUrl,
      checkedAt: new Date().toISOString(),
    };
  }

  public mapSeriesMeta(title: string, groupTitle?: string): SeriesMeta | null {
    const hay = `${title || ""} ${groupTitle || ""}`.trim();
    for (const re of SERIES_PATTERNS) {
      const m = re.exec(hay);
      if (!m) continue;
      const base = (m[1] || "").replace(/[._-]+/g, " ").trim();
      const hasSeason = m.length >= 4;
      const season = hasSeason ? Math.max(1, Number(m[2]) || 1) : 1;
      const episode = hasSeason ? Math.max(1, Number(m[3]) || 1) : Math.max(1, Number(m[2]) || 1);
      if (base) {
        return { seriesTitle: base, season, episode };
      }
    }
    return null;
  }

  public mapM3uEntry(raw: Record<string, unknown>): M3uParsedEntry | null {
    const url = String(raw.url || raw.streamUrl || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) return null;
    if (this.blockedHosts.some((b) => url.toLowerCase().includes(b))) return null;

    const title = String(raw.title || raw.name || "Bilinmeyen Yayın").trim();
    const groupTitle = typeof raw.group === "string"
      ? raw.group
      : typeof raw.groupTitle === "string"
        ? raw.groupTitle
        : undefined;
    const category = mapCategory(
      typeof raw.category === "string" ? raw.category : undefined,
      title,
      groupTitle,
    );
    const seriesMeta = category === "Series" ? this.mapSeriesMeta(title, groupTitle) || undefined : undefined;
    return {
      title,
      url,
      groupTitle,
      logoUrl: typeof raw.logo === "string" ? raw.logo : typeof raw.tvgLogo === "string" ? raw.tvgLogo : undefined,
      tvgId: typeof raw.tvgId === "string" ? raw.tvgId : undefined,
      country: typeof raw.country === "string" ? raw.country : undefined,
      category,
      seriesMeta,
      referer: typeof raw.referer === "string" ? raw.referer : undefined,
    };
  }

  public mapChannelResolution(
    raw: Record<string, unknown> | null | undefined,
  ): ChannelResolutionSummary | null {
    if (!raw || !raw.title) return null;
    return {
      title: String(raw.title),
      category: String(raw.category || "Live TV"),
      country: typeof raw.country === "string" ? raw.country : undefined,
      confidence: typeof raw.confidence === "number" ? raw.confidence : 0.8,
    };
  }

  public mapCrawlItem(
    raw: Record<string, unknown>,
    sourceName: string,
  ): CrawlDiscoveredItem | null {
    const url = String(raw.url || raw.sourceUrl || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) return null;
    if (this.blockedHosts.some((b) => url.toLowerCase().includes(b))) return null;
    const title = String(raw.title || "").trim();
    if (!title) return null;
    const category = mapCategory(
      typeof raw.category === "string" ? raw.category : undefined,
      title,
      typeof raw.subCategory === "string" ? raw.subCategory : undefined,
    );
    return {
      title,
      url,
      category,
      posterUrl: typeof raw.posterUrl === "string" ? raw.posterUrl : undefined,
      subCategory: typeof raw.subCategory === "string" ? raw.subCategory : undefined,
      source: sourceName,
    };
  }
}
