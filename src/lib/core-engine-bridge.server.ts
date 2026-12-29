/**
 * Core Stream Engine v2 -> TG NexoRA TV Unified Backend Bridge
 *
 * Replaces NexoRA's legacy scraper/AI/autonomous stack with the real
 * Stream-Core-Engine-v2 SQLite database, crawler, validator, NVIDIA NIM
 * agents, quarantine/retry rules, EPG sync, and webhook notifier.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { loadStore, saveStore } from "../db/native-db.ts";
import { createPool, isSqlConfigured, withSqlRetry } from "../db/index.ts";

// Configure Stream-Core-Engine-v2 SQLite DB path BEFORE importing db.ts
const DATA_DIR = path.resolve(process.cwd(), "data");
if (!process.env.CORE_STREAM_DB_PATH) {
  process.env.CORE_STREAM_DB_PATH = path.join(DATA_DIR, "core-engine.db");
}
if (!process.env.CORE_STREAM_BACKUP_DIR) {
  process.env.CORE_STREAM_BACKUP_DIR = path.join(DATA_DIR, "core-engine-backup");
}

import {
  getRawDb,
  withTransaction,
  quarantineStream,
  restoreQuarantineStream,
  enqueueStreamRetry,
  deleteStream,
} from "./db.ts";
import {
  startAutonomousScheduler,
  getActiveSchedulerStatus,
  getAutonomousVodHeartbeat,
  getAutonomousVodConfig,
  updateAutonomousVodConfig,
} from "./scraper/scheduler.server.ts";
import {
  runDiscovery,
  runWorker,
  runHealthCheck,
  runPendingVerification,
} from "./scraper/orchestrator.server.ts";

async function runDiscoverCycle() {
  return runDiscovery({ manual: true });
}
async function runWorkerCycle(batch = 30) {
  return runWorker({ batch });
}
async function runHealthCycle(_limit = 50) {
  return runHealthCheck();
}
async function runPendingVerifyCycle(limit = 50) {
  return runPendingVerification(limit);
}
import { syncEpg as syncCoreEngineEpg } from "./scraper/epg.server.ts";
import { notify as notifyCoreEngineWebhooks } from "./scraper/webhooks.server.ts";
import {
  isNvidiaConfigured,
  isNvidiaCoolingDown,
  getNvidiaRateBudget,
  CURATED_NVIDIA_MODELS,
} from "./scraper/nvidia-nim.server.ts";
import {
  runFullSystemConsortiumAudit,
} from "./scraper/tri-ai-consortium.server.ts";
import {
  runAutonomousTvBroAgent,
  getTvBroEngineStatus,
} from "./scraper/tvbro-agent.server.ts";
import { runForumCrawler } from "./scraper/forum-crawler.server.ts";
import {
  runTurkishMediaCrawler,
  runVodWorker,
  runNewsBotCrawler,
  getVodOverviewData,
} from "./scraper/turkish-media-crawler.server.ts";
import { upgradeLowResVodStreamsInDb } from "./scraper/vod-quality.server.ts";
import { backfillMissingVodPosters } from "./scraper/poster-resolver.server.ts";
import { classifyMovieGenres, getMovieGenreCounts } from "./scraper/movie-genre-classifier.server.ts";
import { getMasterEngineStatus, runMasterEngineCycle } from "./scraper/master-engine.server.ts";
import { getAutonomousEngineStatus, runAutonomousEngineCycle } from "./scraper/autonomous-engine.server.ts";
import { syncCinemetaTopCatalog, getCinemetaCatalogSummary } from "./scraper/cinemeta.server.ts";
import { syncJustWatchTrCatalog, getJustWatchCatalogSummary } from "./scraper/justwatch.server.ts";
import { evaluateAutonomousAction, formatNomosQuarantineReason } from "./scraper/nomos-guard.ts";
import { searchYouTube, acceptVideo } from "./scraper/youtube.server.ts";

const SEED_DIR = path.join(DATA_DIR, "core-engine-seed");

export type CoreStreamRow = {
  id: string;
  title: string;
  normalized_title?: string | null;
  type: string;
  category?: string | null;
  stream_url: string;
  poster_image_url?: string | null;
  resolution?: string | null;
  source?: string | null;
  source_website?: string | null;
  custom_headers?: string | Record<string, string> | null;
  failover_group?: string | null;
  status: string;
  failure_count?: number;
  last_checked_at?: string | null;
  is_active: number | boolean;
  bitrate_kbps?: number | null;
  quality_tier?: string | null;
  variants?: string | any[] | null;
  response_ms?: number | null;
  priority?: number | null;
  geo_country?: string | null;
  release_year?: number | null;
  broadcaster?: string | null;
  season_number?: number | null;
  episode_number?: number | null;
  audio_lang?: string | null;
  platform_brand?: string | null;
  origin_scope?: string | null;
  quarantine_reason?: string | null;
  last_http_status?: number | null;
  retry_count?: number | null;
  next_retry_at?: string | null;
  retry_queue_reason?: string | null;
  last_method_tried?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

function safeJsonObj(val: unknown): Record<string, string> {
  if (!val) return {};
  if (typeof val === "object" && !Array.isArray(val)) return val as Record<string, string>;
  if (typeof val === "string") {
    try {
      const p = JSON.parse(val);
      return p && typeof p === "object" && !Array.isArray(p) ? p : {};
    } catch {
      return {};
    }
  }
  return {};
}

function safeJsonArr(val: unknown): any[] {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const p = JSON.parse(val);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

const TRASH_TITLE_RX = /\b(sample\s*tv|sample\s*video|fps\s*test|test\s*rtl\s*nitro|test\s*my\s*ride|big\s*buck\s*bunny|sintel|elephants?\s*dream|tears\s*of\s*steel|bipbop|example\s*fmp4|x36xhzz|free\s*m3u8\s*streams|for\s*bigger\s*(blazes|escapes|fun|joyrides|meltdowns)|testcard|color\s*bars|smpte|placeholder|dummy\s*tv|demo\s*channel|ücretsiz\s*m3u\s*listelerini\s*indirin|sidebar\s*video\s*tv|si\s*te\s*sn\s*bqkooyxva4|halit\s*dogan\s*tv)\b/i;
const TRASH_URL_RX = /(fastpix\.io\/sample|test-streams\.mux\.dev|devstreaming-cdn\.apple\.com\/videos\/streaming\/examples|commondatastorage\.googleapis\.com\/gtv-videos-bucket|playertest\.longtailvideo\.com|w3schools\.com\/html\/mov_bbb|peach\.blender\.org|sample-videos\.com|file-examples\.com|tdtchannels\.com\/lists\/radio\.m3u8|hls-public\/fps-test\/|vdocipher\.com\/blog\/|list\.iptvcat\.net\/my_list\/)/i;
const LIVE_NEWS_CLIP_TITLE_RX = /(cumhurbaşkanı\s*erdoğan.*mahalle\s*baskısı|mahalle\s*baskısını\s*reddediyoruz|fethiyespor.*düzcespor|susuz\s*yaz\s*oyuncularının\s*şivesine|kanal\s*d\s*(ana\s*)?haber(\s*hafta\s*sonu)?\s*-\s*izle|son\s*dakika\s*haberleri\s*-\s*ekonomi\s*-\s*siyaset|gündemden\s*son\s*dakika\s*haberler|siyah\s*beyaz\s*aşk\s*canlı\s*yayın|samsun\s*büyükşehir\s*belediyesi|kanal\s*[\uFFFDıi]stanbul.*k[\uFFFDöo]pr[\uFFFDüu]s[\uFFFDüu]|adana'da\s*feci\s*ölüm|atv[’']de\s*hafta\s*sonu|^(series\s*|sports\s*)?banner\s*tv$)/i;
const LIVE_NEWS_CLIP_URL_RX = /(video\.piri\.net\/piri\/upload\/|takvim-vod\.ercdn\.net\/|stargazetesi-vod\.mncdn\.com\/|kanaldvod\.duhnet\.tv\/|samsun\.bel\.tr\/uploads\/videos\/|\/wp-content\/uploads\/|siyah_beyaz_ask_dizi|tv-static-cdn\.tvplus\.com\.tr\/webtv\/new-design\/|turkiyegazetesi\.com\.tr\/(images\/videolar|gunun-ozeti)|httxxkbiqd\.erbvr\.com\/vms\/|video-cdn\.tv8\.com\.tr\/\d{4}\/\d{2}\/\d{2}\/)/i;

const VERIFIED_TR_DOMAIN_RX = /(\.tr\b|trt\.|daioncdn\.net|ercdn\.net|duhnet\.tv|mediatriple\.net|mncdn\.com|ensonhaber\.com|artidijitalmedya\.com|erbvr\.com|b01c02nl\.|rocketcdn\.com|radyotvonline\.net|canlitv|tgrthaber|ekoturk\.net|141\.94\.142\.156|d1j2u714xk898n\.cloudfront\.net|d2525995|blutv|puhutv|tabii|exxen|gain\.tv|turkcell|dsmart|digiturk|vodafone|tvizle)/i;
const GLOBAL_FOREIGN_CDN_RX = /(jmp2\.uk|tangotv\.in|pishow\.tv|smartplaytv\.in|ektv\.in|bozztv\.com|tubi\.video|klowdtv\.com|skygo\.mn|ngenix\.net|antik\.sk|amagi\.tv|wurl\.tv|rakuten\.tv|30a-tv\.com|alvetv\.com|olidigital\.in|mcquack\.net|sofast\.tv|telvue\.com|ottera\.tv|trace\.plus|streamlock\.net|cloudfront\.net|akamaized\.net|yuppcdn\.net|tvkaista\.net|antenaplay\.ro|persiana\.live|cdnvideo\.ru|cdnvideo\.net|rttv\.com|itworkscdn\.net|gpcdn\.net|aurora\.enhanced|abnvideos\.com|whiplash\.cc|team-tv\.co|berosat\.live|zillarbarta|qazcdn\.net|wns\.live|onnethn\.com|tvstitch\.com|cinerama\.uz|livebox\.co\.in|ottlive\.co\.in|livelegitpro\.in|thelegitpro\.in|we2live\.in|zaytonatube\.com|streamunoapp\.com|livespanel\.com|eco\.streams\.ovh|streaminglivehd\.com|gmpro\.top|mosaiquefm\.net|mediasector\.es|pl-indiatvnews|stream\.ecable\.tv|lotus\.stingray\.com|usastreams\.com|infomaniak\.com|3catdirectes\.cat|playoutcenter\.de|ard-mcdn\.de|medienasa|ok-stendal|augsburgtv|astrakhan\.ru|acangroup\.org|mgmlcdn\.com|otcnet\.ru|rabta\.stream|koryocdn\.org|primexsports\.com|tvri\.go\.id|tv1\.rw|myplaytv\.com|tmcreativos|bitred\.cl|dps\.live|malimarcdn|univtec|tv360\.bitel|streamhoster\.com|getpublica\.com|wowza\.com|streambox\.fr|youtube\.com\/watch|youtu\.be\/|yaskar661\.workers\.dev|alwaysdata\.net|dynu\.net|pluto\.tv|filmrise|vavoo\.to|tvr-[a-z0-9-]+\.lg\.mncdn\.com|jrtv-live\.ercdn\.net|mn-nl\.mncdn\.com\/(alhiwar_live|palabroad|mekameleen|halabtoday|elsharq_live)|halabtoday-live\.lg\.mncdn\.com|dzkyvlfyge\.erbvr\.com\/peacetv|ammantv-live\.ercdn\.net|htvnksdtmy\.erbvr\.com\/ammantvhd|jmc-live\.ercdn\.net\/(alistiqama|eritreatv|altaghier|amutv)|eazyvwqssi\.erbvr\.com\/alghadtv)/i;

const TR_NATIONAL_CHANNEL_RX = /\b(trt\s*[1234]|trt\s*spor|trt\s*haber|trt\s*belgesel|trt\s*çocuk|trt\s*cocuk|trt\s*müzik|trt\s*muzik|trt\s*kurdi|trt\s*türk|trt\s*turk|trt\s*avaz|trt\s*eba|trt\s*world|trt\s*radyo|trt\s*diyanet|trt\s*genç|kanal\s*d|show\s*tv|show\s*max|show\s*türk|show\s*turk|star\s*tv|atv|a\s*spor|a\s*haber|a\s*para|a2|now\s*tv|fox\s*tv|tv\s*8|tv8\.5|kanal\s*7|tv\s*100|habertürk|haberturk|haber\s*global|ntv|cnn\s*türk|cnn\s*turk|halk\s*tv|sözcü|sozcu|tele\s*1|ülke\s*tv|ulke\s*tv|beyaz\s*tv|24\s*tv|tgrt|flash\s*tv|teve\s*2|dmax|tlc|minika|bloomberg\s*ht|tivibu|s\s*sport|tabii|kral\s*pop|kral\s*fm|power\s*türk|joy\s*türk|radyo\s*eksen|radyo\s*voyage|slow\s*türk|dream\s*türk|cnbc-e|ekotürk|bengütürk|ulusal\s*kanal|krt|tv\s*net|kontv|kanal\s*b|brt\s*1|vav\s*tv|fb\s*tv|gs\s*tv|bjk\s*tv|tay\s*tv|tjk\s*tv|rize\s*türk|trabzon\s*büyükşehir|vizon|şaban\s*tv|klam\s*tv|movie\s*vizyon|movie\s*yerli|movie\s*platin|sony\s*sinema|sony\s*türk|euro\s*d)\b/i;
const FOREIGN_LIVE_HINT_RX = /(\([A-Z]{2}\)\s*$|[\u0400-\u04FF\u4E00-\u9FFF\u0600-\u06FF\u0E00-\u0E7F\u0900-\u097F\u0590-\u05FF]|\b(automoto\s*la\s*chaine|myzen\s*tv|moj\s*tv|rai\s*[1-5]|zdf|ard|wdr|ndr|rtl|sat\.1|prosieben|bbc|sky\s*news|france\s*24|euronews|al\s*jazeera|nhk|cgtn|viasat|fifa\+|uniregion|unicentro|tv5monde|sony\s*marathi|sony\s*kal|shemaroo|dangal|tarang|samaa|paighan|armenia\s*1|tvp\s*polonia|tvp\s*info|tv\s*slo|ewtn|english\s*club|outdoor\s*channel|nick\s*jr|code\s*health|manoranjan|sangeet|dhamaal|dd\s*national|masala\s*tv|barrandov|zapadoslovenska|romana|nitricka|mistral|povazie|locall|regio\s*tv|silk\s*way|bollywood|lollywood|persiana|beIN\s*Sports\s*USA|stingray|moviesphere|gravitas|filmrise|wedobigdocs|waterbear|rt\s*documentary|lds\s*timeline|safari\s*tv|suriyan|radio\s*italia|radio\s*ibiza|radio\s*birikina|radio\s*538|radio\s*10|teleradio\s*pace|radio\s*zeta|radio\s*rumba|radio\s*romania|radiola|radio\s*freccia|hitradio|bfm\s*lyon|sport\s*total\s*fm|la\s*perla|botflix|veseljak|telemistretta|bianconera|belllaemonella|productivatv|lanuevatv|radiosatv|kanal\s*d\s*drama|tlc\s*finland|star\s*(cinema|movies|world|plus|gold|action|kentrikis|central|maa|101|trek)|30a\s*tv|bangla|punjab|afrobeats|kika|tagesschau|sachsen|augsburg|polsat|real\s*madrid|eurosport\s*[234]\s*(germany|romania|polska|bulgaria))\b)/i;
const FOREIGN_MOVIE_OVERRIDE_RX = /^(son\s*durak(\s*\d+)?|terminatör\s*\d*|terminator\s*\d*|baba(\s*2|\s*\(1972\))?$)/i;
const TURKISH_MOVIE_OVERRIDE_RX = /^(atatürk\s*1881|ataturk\s*1881)/i;

const TURKISH_SERIES_CHANNEL_OVERRIDES: Array<{ rx: RegExp; sub: string; platform?: string; foreign?: boolean }> = [
  { rx: /^mahsun\s*j\b/i, sub: "Gain", platform: "Gain", foreign: false },
  { rx: /^şahsiyet\b|^sahsiyet\b/i, sub: "PuhuTV", platform: "PuhuTV", foreign: false },
  { rx: /^başkalarının\s*hayatı\b|^baskalarinin\s*hayati\b/i, sub: "PuhuTV", platform: "PuhuTV", foreign: false },
  { rx: /^behzat\s*ç/i, sub: "BluTV", platform: "BluTV", foreign: false },
  { rx: /^sıfır\s*bir\b|^sifir\s*bir\b/i, sub: "BluTV", platform: "BluTV", foreign: false },
  { rx: /^gassal\b/i, sub: "Tabii TV", platform: "Tabii TV", foreign: false },
  { rx: /^yeditepe\s*istanbul\b/i, sub: "TRT 1", foreign: false },
  { rx: /^sevdiğim\s*sensin\b|^sevdigim\s*sensin\b/i, sub: "Star TV", foreign: false },
  { rx: /^çiçekçi\s*k[iı]z\b|^cicekci\s*kiz\b/i, sub: "TOD / beIN", platform: "TOD / beIN", foreign: false },
  { rx: /^kaygısızlar\b|^kaygisizlar\b/i, sub: "Kanal D", foreign: false },
  { rx: /^maxton\s*hall\b/i, sub: "Prime Video", platform: "Prime Video", foreign: true },
  { rx: /^blade\s*runner\s*2099\b/i, sub: "Prime Video", platform: "Prime Video", foreign: true },
  { rx: /^mobland\b/i, sub: "TOD / beIN", platform: "TOD / beIN", foreign: true },
  { rx: /^(lalka|el\s*juicio|1973\s*biltmore|dayton|rauls)\b/i, sub: "Yabancı Dizi", foreign: true },
];

const TR_BRAND_EXACT_RX = /^(atv|ntv|tv8|tv\s*8|star\s*tv|show\s*tv|kanal\s*d|trt\s*1|trt\s*2|trt\s*spor|trt\s*haber|trt\s*belgesel|now\s*tv|fox\s*tv|beyaz\s*tv|a\s*haber|a\s*spor|kanal\s*7|tv8\.5)(\s+hd|\s+türkiye|\s+canlı)?$/i;

function isVerifiedTurkishDomain(url: string): boolean {
  const u = String(url || "").trim();
  if (!u) return false;
  if (GLOBAL_FOREIGN_CDN_RX.test(u)) return false;
  if (VERIFIED_TR_DOMAIN_RX.test(u)) return true;
  if (/raw\.githubusercontent\.com/i.test(u) && /(tivibu|fenerbahce|sozcu|szchd|trt|kanald|showtv|startv|haberturk|halktv|tele1|nowtv|tv8|beyaztv|kanal7|aspor|ahaber|bloomberght|dmax|tlc)/i.test(u)) {
    return true;
  }
  return false;
}

function prettifySlugToTitle(slug: string): string {
  const cleaned = slug
    .replace(/\.(m3u8|m3u|mp4|ts|smil|php|html)$/i, "")
    .replace(/^(playlist|master|index|live|stream|chunks|variant|mono|video|hls|default|abr|hd|sd)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 3 || /^\d+$/.test(cleaned)) return "";
  return cleaned
    .split(" ")
    .slice(0, 5)
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

function extractTitleFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split("/").filter(Boolean).reverse();
    for (const seg of parts) {
      if (/^(playlist\.m3u8|master\.m3u8|index\.m3u8|chunks\.m3u8|live\.m3u8|stream\.m3u8|mono\.m3u8|video\.m3u8|hls|live|out|v1|tracks-v1a1|smil|manifest|feeds|pzaz|ceftech|memfs)$/i.test(seg)) continue;
      if (/^[0-9a-f-]{16,}$/i.test(seg)) continue;
      const nice = prettifySlugToTitle(seg);
      if (nice) return nice;
    }
    const hostPart = parsed.hostname.replace(/^(www|live|cdn\d*|stream\d*|tv|hls|edge\d*)\./i, "").split(".")[0];
    return prettifySlugToTitle(hostPart);
  } catch {
    return "";
  }
}

export function isTrashStreamRecord(title?: string | null, url?: string | null, source?: string | null, rawType?: string | null): string | null {
  const t = String(title || "").trim();
  const u = String(url || "").trim();
  const s = String(source || "").trim();
  const typeLow = String(rawType || "").toLowerCase();
  if (!u || !/^https?:\/\//i.test(u)) return "Geçersiz veya boş yayın adresi";
  // Real BluTV series "Deneme Çekimi" must NEVER be quarantined
  if (/^deneme\s*çekimi$/i.test(t) && /youtube\.com/i.test(u)) return null;
  if (TRASH_URL_RX.test(u)) return "Test/örnek video veya M3U liste dosyası (canlı yayın değil)";
  if (TRASH_TITLE_RX.test(t)) return "Test/sample/demo çöp içerik";
  if (/tr\.androidsis\.com/i.test(s)) return "Blog/makale kaynağından gelen liste dosyası";
  if (/botflix\s*radioo/i.test(t)) return "Bozuk/deneme radyo kaydı";
  // News VOD clips, municipal promo MP4s, blog embeds, and single-series loops do NOT belong in Live TV
  if (!typeLow || typeLow === "live_tv" || typeLow === "news") {
    if (LIVE_NEWS_CLIP_URL_RX.test(u) || LIVE_NEWS_CLIP_TITLE_RX.test(t)) {
      return "Haber klibi / VOD videosu / blog dosyası (canlı TV kanalı değil)";
    }
  }
  return null;
}

function recoverStreamTitleAndMeta(row: CoreStreamRow): {
  title: string;
  forceCategory?: string;
  forceSub?: string;
  forceForeign?: boolean;
  forceStreamType?: string;
} {
  let title = String(row.title || "").trim();
  const url = String(row.stream_url || "").trim();
  const uLow = url.toLowerCase();
  const rawType = String(row.type || "live_tv").toLowerCase().trim();

  // Fix broken User-Agent / #EXTINF fragments inside titles (e.g. `like Gecko) Chrome/... group-title="Sports",Real Madrid TV`)
  if (/(like\s*gecko|chrome\/|safari\/|group-title=|#extinf)/i.test(title) && title.includes(",")) {
    const afterComma = title.split(",").pop()?.trim();
    if (afterComma && afterComma.length >= 2) title = afterComma;
  }

  // Fix mis-titled puhutv radio streams (real working Turkish radios!)
  if (/dygedge\d*\.radyotvonline\.net\//i.test(url)) {
    if (uLow.includes("/kralfm/")) return { title: "Kral FM", forceCategory: "Radio", forceSub: "Yerli Radyo", forceForeign: false, forceStreamType: "radio" };
    if (uLow.includes("/kralpop/")) return { title: "Kral Pop", forceCategory: "Radio", forceSub: "Yerli Radyo", forceForeign: false, forceStreamType: "radio" };
    if (uLow.includes("/ntvradyo/")) return { title: "NTV Radyo", forceCategory: "Radio", forceSub: "Yerli Radyo", forceForeign: false, forceStreamType: "radio" };
    if (uLow.includes("/radyovoyage/")) return { title: "Radyo Voyage", forceCategory: "Radio", forceSub: "Yerli Radyo", forceForeign: false, forceStreamType: "radio" };
    if (uLow.includes("/radyoeksen/")) return { title: "Radyo Eksen", forceCategory: "Radio", forceSub: "Yerli Radyo", forceForeign: false, forceStreamType: "radio" };
  }

  // Fix TRT Radyo 1 & TRT Türkü mis-classified/mis-titled streams
  if (uLow.includes("rd-trtradyo1.medya.trt.com.tr")) {
    return { title: "TRT Radyo 1", forceCategory: "Radio", forceSub: "Yerli Radyo", forceForeign: false, forceStreamType: "radio" };
  }
  if (uLow.includes("rd-trtturku.medya.trt.com.tr")) {
    return { title: "TRT Türkü", forceCategory: "Radio", forceSub: "Yerli Radyo", forceForeign: false, forceStreamType: "radio" };
  }

  // Fix Kanal 7 Avrupa TV sitting inside Radio
  if (uLow.includes("kanal7live/kanal7avr")) {
    return { title: "Kanal 7 Avrupa", forceCategory: "Live TV", forceSub: "Ulusal", forceForeign: false, forceStreamType: "live" };
  }

  // Fix exact mislabeled channels regardless of previous scraped title
  if (uLow.includes("jmc-live.ercdn.net/eritreatv")) return { title: "Eritrea TV", forceForeign: true };
  if (uLow.includes("ammantvhd")) return { title: "Amman TV", forceForeign: true };
  if (uLow.includes("jmc-live.ercdn.net/alistiqama")) return { title: "Al Istiqama TV", forceForeign: true };
  if (uLow.includes("dzkyvlfyge.erbvr.com/peacetv")) return { title: "Peace TV", forceForeign: true };
  if (uLow.includes("/postatv/")) return { title: "Posta TV", forceSub: "Yerel", forceForeign: false };
  if (uLow.includes("/alanyatv/")) return { title: "Alanya TV", forceSub: "Yerel", forceForeign: false };
  if (uLow.includes("tytturk-live.ercdn.net/tytturk")) return { title: "TYT Türk", forceSub: "Ulusal", forceForeign: false };
  if (uLow.includes("tv8bucuk")) return { title: "TV8.5 HD", forceSub: "Ulusal", forceForeign: false };
  if (uLow.includes("tv-trtarabi.medya.trt.com.tr")) return { title: "TRT Arabi", forceSub: "Haber", forceForeign: false };
  if (uLow.includes("tjktv.ercdn.net/tjktv")) return { title: "TJK TV", forceSub: "Spor", forceForeign: false };
  if (uLow.includes("canliyayin.cine1.com.tr")) return { title: "Cine 1", forceSub: "Ulusal", forceForeign: false };
  if (/tuxtv\s*webtv/i.test(title) && uLow.includes("/startv/")) return { title: "Star TV", forceSub: "Ulusal", forceForeign: false };

  // Fix foreign Radio TVs wrongly stamped "ATV HD"
  if (/^atv\s*hd$/i.test(title) && rawType === "radio") {
    if (uLow.includes("radioitaliatv")) return { title: "Radio Italia TV", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("radioibizatv")) return { title: "Radio Ibiza TV", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("radiobirikinatv")) return { title: "Radio Birikina TV", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("radio538")) return { title: "Radio 538", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("radio10")) return { title: "Radio 10", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("telemistrettaradio")) return { title: "Telemistretta Radio", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("radiobianconeratv")) return { title: "Radio Bianconera TV", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("radiosatv")) return { title: "Radio SA TV", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("radiobelllaemonellatv")) return { title: "Radio Bella & Monella TV", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("teleradiopace1")) return { title: "Teleradio Pace 1", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("teleradiopace2")) return { title: "Teleradio Pace 2", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("teleradiopace3")) return { title: "Teleradio Pace 3", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("teleradiopace4")) return { title: "Teleradio Pace 4", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("lanuevatv")) return { title: "La Nueva TV Radio", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("productivatv")) return { title: "Productiva TV Radio", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
    if (uLow.includes("veseljakgolicatv")) return { title: "Veseljak Golica TV", forceCategory: "Radio", forceSub: "Yabancı Radyo", forceForeign: true, forceStreamType: "radio" };
  }

  // Known bad/scraped SEO/GitHub/missing titles in Live TV — recover real channel name from URL!
  const isBadScrapedTitle =
    !title ||
    title === "Bilinmeyen" ||
    /github|\.m3u\b|at master|at main|welcome to the world of turkish stories|tv izle, yayın izle|^download$|^trt eba - tabii$|puhutv|son dakika haberleri|^türkiye spor kanalları$/i.test(title);

  if (rawType === "live_tv" || rawType === "news") {
    if (isBadScrapedTitle || (TR_BRAND_EXACT_RX.test(title) && !isVerifiedTurkishDomain(url))) {
      // Exact Turkish broadcaster URL recovery — ONLY on verified Turkish domains/CDNs
      if (isVerifiedTurkishDomain(url)) {
        if (uLow.includes("tv-trtdiyanetcocuk")) return { title: "TRT Diyanet Çocuk", forceSub: "Çocuk", forceForeign: false };
        if (uLow.includes("tv-trtdiyanet")) return { title: "TRT Diyanet", forceSub: "Dini", forceForeign: false };
        if (uLow.includes("/cnbc-e/")) return { title: "CNBC-e", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/showmax/")) return { title: "Show Max", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/showturk/")) return { title: "Show Türk", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/aspor/")) return { title: "A Spor", forceSub: "Spor", forceForeign: false };
        if (uLow.includes("/ahaber/")) return { title: "A Haber", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/apara/")) return { title: "A Para", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("dreamturk")) return { title: "Dream Türk", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("tv-trtkurdi")) return { title: "TRT Kurdi", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("tv-trtgenc")) return { title: "TRT Genç", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("tv-e-okul00")) return { title: "TRT EBA İlkokul", forceSub: "Eğitim", forceForeign: false };
        if (uLow.includes("tv-e-okul01")) return { title: "TRT EBA Ortaokul", forceSub: "Eğitim", forceForeign: false };
        if (uLow.includes("tv-e-okul02")) return { title: "TRT EBA Lise", forceSub: "Eğitim", forceForeign: false };
        if (uLow.includes("test_trt_world")) return { title: "TRT World", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("tv-trt1") || uLow.includes("/trt-1/")) return { title: "TRT 1", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("tv-trt2") || uLow.includes("/trt-2/")) return { title: "TRT 2", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("tv-trthaber")) return { title: "TRT Haber", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("tv-trtbelgesel")) return { title: "TRT Belgesel", forceSub: "Belgesel", forceForeign: false };
        if (uLow.includes("tv-trtcocuk")) return { title: "TRT Çocuk", forceSub: "Çocuk", forceForeign: false };
        if (uLow.includes("tv-trtspor")) return { title: "TRT Spor", forceSub: "Spor", forceForeign: false };
        if (uLow.includes("tv-trtmuzik")) return { title: "TRT Müzik", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("tv-trtavaz")) return { title: "TRT Avaz", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("tv-trtturk")) return { title: "TRT Türk", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/tabiitv/")) return { title: "tabii TV", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/haberglobal/")) return { title: "Haber Global", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/tv24/")) return { title: "24 TV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/halktv/")) return { title: "Halk TV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/sozcutv/") || uLow.includes("/szchd")) return { title: "Sözcü TV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/startv/")) return { title: "Star TV", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/showtv/")) return { title: "Show TV", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/kanald/")) return { title: "Kanal D", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/eurodnp") || uLow.includes("/eurod/")) return { title: "Euro D", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/nowtv/")) return { title: "NOW TV", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/teve2")) return { title: "teve2", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/a2tv/")) return { title: "a2", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/tv360/")) return { title: "360 TV", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/bloomberght/")) return { title: "Bloomberg HT", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/ntv/")) return { title: "NTV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/minikacocuk/") || uLow.includes("minikago_cocuk")) return { title: "Minika Çocuk", forceSub: "Çocuk", forceForeign: false };
        if (uLow.includes("/minikago/")) return { title: "MinikaGO", forceSub: "Çocuk", forceForeign: false };
        if (uLow.includes("/dmax/")) return { title: "DMAX", forceSub: "Belgesel", forceForeign: false };
        if (uLow.includes("/tlc/")) return { title: "TLC", forceSub: "Belgesel", forceForeign: false };
        if (uLow.includes("tv-trt3")) return { title: "TRT 3", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/ht-spor/")) return { title: "HT Spor", forceSub: "Spor", forceForeign: false };
        if (uLow.includes("/ekolsport/")) return { title: "Ekol Sport", forceSub: "Spor", forceForeign: false };
        if (uLow.includes("fenerbahcetv")) return { title: "FB TV", forceSub: "Spor", forceForeign: false };
        if (uLow.includes("/kanal23/")) return { title: "Kanal 23", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_astv")) return { title: "AS TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("/meltemtv/")) return { title: "Meltem TV", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("powerapp.com.tr/plove/")) return { title: "Power Love", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("powerapp.com.tr/pturkakustik/")) return { title: "Power Türk Akustik", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("powerapp.com.tr/dance/")) return { title: "Power Dance", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("powerapp.com.tr/pturktaptaze/")) return { title: "Power Türk Taptaze", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("powerapp.com.tr/pturkslow/")) return { title: "Power Türk Slow", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("ordubeltv")) return { title: "Ordu Bel TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("gurbet24")) return { title: "Gurbet 24", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("ekoturk")) return { title: "Ekotürk", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("channel6tv")) return { title: "Kanal 6", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("kanalplus")) return { title: "Kanal Plus", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/kanal7/")) return { title: "Kanal 7", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/powertv/")) return { title: "Power TV", forceSub: "Müzik", forceForeign: false };
        if (uLow.includes("zaroktv.com.tr")) return { title: "Zarok TV", forceSub: "Çocuk", forceForeign: false };
        if (uLow.includes("haber61tv")) return { title: "Haber 61 TV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/benguturk/")) return { title: "Bengütürk", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/tv100/")) return { title: "TV100", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/kntv/")) return { title: "KN TV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("/tv4/tv4")) return { title: "TV4", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("/meclistv/")) return { title: "TBMM Meclis TV", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("canli.tvden.com.tr")) return { title: "TVDen", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("sonmeztv")) return { title: "Sönmez TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_tontv")) return { title: "Ton TV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("artidijital_mercantv")) return { title: "Mercan TV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("artidijital_olayturk")) return { title: "Olay Türk", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_lifetv")) return { title: "Life TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_kentturktv")) return { title: "Kent Türk TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_urfanatiktv")) return { title: "Urfanatik TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_ertv")) return { title: "ER TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_diyartv")) return { title: "Diyar TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_tivi6")) return { title: "Tivi 6", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_tempotv")) return { title: "Tempo TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_sunrtv")) return { title: "Sun RTV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_sat7turk")) return { title: "SAT-7 Türk", forceSub: "Ulusal", forceForeign: false };
        if (uLow.includes("artidijital_mavikaradeniz")) return { title: "Mavi Karadeniz TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_konyaolaytv")) return { title: "Konya Olay TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_hunattv")) return { title: "Hunat TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_grt")) return { title: "GRT TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_estv")) return { title: "ES TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_anadolunet")) return { title: "Anadolu Net", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_aksutv")) return { title: "Aksu TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_kaytv")) return { title: "Kay TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_kanalfirat")) return { title: "Kanal Fırat", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_van65")) return { title: "Van 65 TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("artidijital_etv")) return { title: "E TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("erzurumwebtv")) return { title: "Erzurum Web TV", forceSub: "Yerel", forceForeign: false };
        if (uLow.includes("stream.ilketv.com.tr")) return { title: "İlke TV", forceSub: "Haber", forceForeign: false };
        if (uLow.includes("bikanal-live.ercdn.net")) return { title: "Bi Kanal", forceSub: "Ulusal", forceForeign: false };
      }
      if (uLow.includes("suriyantv")) return { title: "Suriyan TV", forceForeign: true };
      if (uLow.includes("30atvmovies")) return { title: "30A TV Movies", forceSub: "Yabancı Sinema Kanalları", forceForeign: true };
      if (uLow.includes("30atvmusic")) return { title: "30A TV Music", forceSub: "Yabancı Müzik", forceForeign: true };
      if (uLow.includes("moviebanglatv")) return { title: "Movie Bangla TV", forceSub: "Yabancı Sinema Kanalları", forceForeign: true };

      // Fake Turkish brand title on a foreign domain -> replace with URL-derived name & mark foreign!
      if (TR_BRAND_EXACT_RX.test(title) && !isVerifiedTurkishDomain(url)) {
        const derived = extractTitleFromUrl(url);
        return { title: derived || "Yabancı Kanal", forceForeign: true };
      }

      // GitHub / SEO garbage title -> replace with URL-derived name
      if (title !== "Bilinmeyen" && isBadScrapedTitle) {
        const derived = extractTitleFromUrl(url);
        if (derived) return { title: derived, forceForeign: !isVerifiedTurkishDomain(url) };
      }
    }
  }

  return { title };
}

function isForeignCountry(
  geo: string | null | undefined,
  category: string,
  originScope?: string | null,
  title?: string | null,
  rawType?: string | null,
  streamUrl?: string | null
): boolean {
  const t = String(title || "").trim();
  const u = String(streamUrl || "").trim();
  const typeLower = String(rawType || "").toLowerCase();
  const scope = (originScope || "").toLowerCase();
  const c = category.toLowerCase();
  const g = (geo || "").trim().toUpperCase().replace(/İ/g, "I");

  // Explicit Turkish movie / foreign movie title overrides
  if (typeLower === "movie") {
    if (TURKISH_MOVIE_OVERRIDE_RX.test(t)) return false;
    if (FOREIGN_MOVIE_OVERRIDE_RX.test(t)) return true;
  }

  // STRICT Live TV verification: only verified Turkish domains can be Turkish!
  if (typeLower === "live_tv" || typeLower === "news") {
    if (FOREIGN_LIVE_HINT_RX.test(t)) return true;
    if (GLOBAL_FOREIGN_CDN_RX.test(u)) return true;
    if (isVerifiedTurkishDomain(u)) return false;
    return true;
  }

  // Radio: keep verified Turkish radios local, everything else foreign
  if (typeLower === "radio") {
    if (FOREIGN_LIVE_HINT_RX.test(t)) return true;
    if (isVerifiedTurkishDomain(u)) return false;
    if (TR_NATIONAL_CHANNEL_RX.test(t)) return false;
    if (scope === "yabanci" || scope === "foreign" || scope === "international" || c.includes("geo") || c.includes("yabanc")) return true;
    if (g && g !== "TR" && g !== "TUR" && g !== "TÜRKIYE" && g !== "TURKIYE" && g !== "TURKEY") return true;
    return false;
  }

  // Explicit scope/geo for Movies / Series / TV Programs
  if (scope === "yabanci" || scope === "foreign" || scope === "international") return true;
  if (scope === "yerli" || scope === "tr" || scope === "turkish" || scope === "domestic") return false;
  if (/(yabancı|yabanci|foreign|\(geo\))/i.test(c)) return true;
  if (g && g !== "TR" && g !== "TUR" && g !== "TÜRKIYE" && g !== "TURKIYE" && g !== "TURKEY" && g !== "XX" && g !== "INT") {
    return true;
  }
  if (g === "TR" || g === "TUR" || g === "TÜRKIYE" || g === "TURKIYE" || g === "TURKEY") return false;
  if (/(yeşilçam|yesilcam|türk sineması|turk sinemasi|yerli|ulusal|trt|show tv|kanal d|star tv|atv|tv8|now|tabii|blutv|gain|tod)/i.test(c)) {
    return false;
  }
  return false;
}

function canonicalPlatformBrand(val?: string | null): string | null {
  const s = String(val || "").trim();
  if (!s) return null;
  if (/^netflix$/i.test(s)) return "Netflix";
  if (/^disney\+$/i.test(s)) return "Disney+";
  if (/^(max\s*\/\s*hbo|hbo(\s*max)?)$/i.test(s)) return "Max / HBO";
  if (/^(amazon\s*)?prime(\s*video)?$/i.test(s)) return "Prime Video";
  if (/^tabii(\s*tv)?$/i.test(s)) return "Tabii TV";
  if (/^blu\s*tv$/i.test(s)) return "BluTV";
  if (/^gain$/i.test(s)) return "Gain";
  if (/^tod(\s*\/\s*bein)?$/i.test(s)) return "TOD / beIN";
  if (/^puhu\s*tv$/i.test(s)) return "PuhuTV";
  if (/^exxen$/i.test(s)) return "Exxen";
  return null;
}

/**
 * Strictly maps a Stream-Core-Engine-v2 record into NexoRA TV's clean category schema
 * using the engine's metadata plus verified title/URL recovery and strict TR vs Foreign rules.
 */
export function mapCoreStreamToNexora(row: CoreStreamRow): any {
  const recovered = recoverStreamTitleAndMeta(row);
  const title = recovered.title || String(row.title || "Yayın");
  const rawType = String(row.type || "live_tv").toLowerCase().trim();
  const rawCat = String(row.category || "").trim();
  const rawCatLower = rawCat.toLowerCase();
  const url = String(row.stream_url || "").trim();
  let foreign =
    recovered.forceForeign !== undefined
      ? recovered.forceForeign
      : isForeignCountry(row.geo_country, rawCat, row.origin_scope, title, rawType, url);

  let category = "Live TV";
  let subCategory = rawCat || "Ulusal";
  let streamType = "live";
  let platformBrand = canonicalPlatformBrand(row.platform_brand) || row.platform_brand || null;

  if (recovered.forceCategory && recovered.forceSub) {
    category = recovered.forceCategory;
    subCategory = recovered.forceSub;
    streamType = recovered.forceStreamType || (category === "Radio" ? "radio" : "live");
  } else if (rawType === "radio" || rawCatLower === "radyo" || rawCatLower === "radyo (geo)") {
    category = "Radio";
    streamType = "radio";
    subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı Radyo" : "Yerli Radyo";
  } else if (rawType === "movie") {
    category = "Movies";
    streamType = "vod";
    const yearMatch = title.match(/\b(19[0-8]\d)\b/);
    const year = row.release_year || (yearMatch ? Number(yearMatch[1]) : null);

    if (TURKISH_MOVIE_OVERRIDE_RX.test(title)) {
      foreign = false;
      subCategory = "Yerli Sinema";
    } else if (/^baba$/i.test(title.trim()) && (year === 1972 || /fastplay\.mom/i.test(url))) {
      foreign = true;
      subCategory = "Klasik Yabancı Sinema";
    } else if (FOREIGN_MOVIE_OVERRIDE_RX.test(title)) {
      foreign = true;
      subCategory = year && year < 1990 ? "Klasik Yabancı Sinema" : "Yabancı Sinema";
    } else if (rawCatLower.includes("yeşilçam") || rawCatLower.includes("yesilcam")) {
      subCategory = foreign ? "Klasik Yabancı Sinema" : "Yeşilçam Klasikleri";
    } else if (rawCatLower.includes("belgesel")) {
      subCategory = foreign ? "Yabancı Belgesel" : "Belgesel";
    } else if (rawCatLower.includes("eğitim") || rawCatLower.includes("egitim")) {
      subCategory = "Eğitim";
    } else if (canonicalPlatformBrand(row.platform_brand) || canonicalPlatformBrand(rawCat)) {
      subCategory = canonicalPlatformBrand(row.platform_brand) || canonicalPlatformBrand(rawCat)!;
      platformBrand = subCategory;
    } else if (foreign && year && year < 1990) {
      subCategory = "Klasik Yabancı Sinema";
    } else if (rawCatLower.includes("yabancı") || rawCatLower.includes("yabanci") || rawCatLower.includes("foreign") || foreign) {
      subCategory = "Yabancı Sinema";
      foreign = true;
    } else if (rawCatLower.includes("türk") || rawCatLower.includes("turk") || rawCatLower.includes("yerli")) {
      subCategory = "Yerli Sinema";
      foreign = false;
    } else {
      subCategory = foreign ? "Yabancı Sinema" : "Yerli Sinema";
    }
  } else if (rawType === "series") {
    category = "Series";
    streamType = "series";
    const detectSeriesChannel = (text: string): string | null => {
      if (/\bkanal\s*d\b|kanald\.com/i.test(text)) return "Kanal D";
      if (/\bshow\s*tv\b|showtv\.com/i.test(text)) return "Show TV";
      if (/\batv\b|atv\.com\.tr/i.test(text)) return "ATV";
      if (/\bstar\s*tv\b|startv\.com/i.test(text)) return "Star TV";
      if (/\btrt\s*1\b|trt1/i.test(text)) return "TRT 1";
      if (/\bnow\s*tv\b|nowtv\.com/i.test(text)) return "NOW";
      if (/\btv\s*8\b|tv8\.com/i.test(text)) return "TV8";
      if (/\btabii\b/i.test(text)) return "Tabii TV";
      if (/\bpuhu\s*tv\b|puhutv|puhu-p\d+\.mncdn/i.test(text)) return "PuhuTV";
      if (/\bblu\s*tv\b|blutv/i.test(text)) return "BluTV";
      if (/\bgain\b/i.test(text)) return "Gain";
      if (/\bnetflix\b/i.test(text)) return "Netflix";
      if (/\bhbo\b|\bmax\s*\/\s*hbo\b/i.test(text)) return "Max / HBO";
      if (/\bdisney\+/i.test(text)) return "Disney+";
      if (/\bprime\s*video\b/i.test(text)) return "Prime Video";
      if (/\btod\b/i.test(text)) return "TOD / beIN";
      return null;
    };
    const isGenericBrand = (val?: string | null) =>
      !val || /^(ulusal\s*tv|dizi(ler)?(\s*\(tv-bro\))?|yerli\s*dizi(\s*\/\s*dram)?|dizi\s*\(yerli\)|türk\s*sineması|filmmakinesi|ddizi|trdiziizle|hdonlineizle|hdonlineİzle)$/i.test(val.trim());

    const trSeriesOverride = TURKISH_SERIES_CHANNEL_OVERRIDES.find((o) => o.rx.test(title));
    if (trSeriesOverride) {
      if (trSeriesOverride.foreign !== undefined) foreign = trSeriesOverride.foreign;
      subCategory = trSeriesOverride.sub;
      if (trSeriesOverride.platform) platformBrand = trSeriesOverride.platform;
    } else if (rawCatLower.includes("yabancı") || rawCatLower.includes("yabanci") || foreign) {
      const clearlyTurkish =
        String(row.origin_scope || "").toLowerCase() === "yerli" ||
        (/türkiye|turkey|\btr\b/i.test(String(row.geo_country || "")) && !FOREIGN_LIVE_HINT_RX.test(title));
      if (clearlyTurkish && !isGenericBrand(row.platform_brand)) {
        foreign = false;
        subCategory = canonicalPlatformBrand(row.platform_brand) || row.platform_brand!;
      } else if (clearlyTurkish && !isGenericBrand(row.broadcaster)) {
        foreign = false;
        subCategory = canonicalPlatformBrand(row.broadcaster) || row.broadcaster!;
      } else {
        subCategory = "Yabancı Dizi";
        foreign = true;
      }
    } else if (canonicalPlatformBrand(row.platform_brand)) {
      subCategory = canonicalPlatformBrand(row.platform_brand)!;
      platformBrand = subCategory;
    } else if (!isGenericBrand(row.broadcaster)) {
      subCategory = canonicalPlatformBrand(row.broadcaster) || row.broadcaster!;
    } else {
      const detected = detectSeriesChannel(`${title} ${row.source || ""} ${row.source_website || ""} ${row.stream_url || ""}`);
      if (detected) subCategory = detected;
      else if (canonicalPlatformBrand(rawCat)) subCategory = canonicalPlatformBrand(rawCat)!;
      else if (rawCat && !isGenericBrand(rawCat)) subCategory = rawCat;
      else subCategory = "Ulusal TV";
    }
  } else if (rawType === "program") {
    category = "TV Programs";
    streamType = "vod";
    if (rawCatLower.includes("haber")) subCategory = "Haberler";
    else if (rawCatLower.includes("komedi")) subCategory = "Komedi TV Programları";
    else if (rawCatLower.includes("yarışma") || rawCatLower.includes("yarisma") || rawCatLower.includes("reality")) subCategory = "Yarışma & Reality";
    else if (rawCatLower.includes("gündüz") || rawCatLower.includes("gunduz") || rawCatLower.includes("talk")) subCategory = "Gündüz & Talk Show";
    else subCategory = rawCat || "TV Programları";
  } else if (rawType === "news") {
    if (rawCatLower.includes("program")) {
      category = "TV Programs";
      streamType = "vod";
      subCategory = "Haberler";
    } else {
      category = "Live TV";
      streamType = "live";
      subCategory = foreign ? "Yabancı Haber" : "Haber";
    }
  } else {
    // Live TV — strict Turkish vs Foreign separation, ZERO "Diğer" dump!
    if (rawCatLower === "radyo" || rawCatLower === "radyo (geo)") {
      category = "Radio";
      streamType = "radio";
      subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı Radyo" : "Yerli Radyo";
    } else if (recovered.forceSub) {
      category = "Live TV";
      streamType = "live";
      subCategory = recovered.forceSub;
    } else if (rawCatLower.includes("haber")) {
      subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı Haber" : "Haber";
    } else if (rawCatLower.includes("spor")) {
      const reallySport = /(spor|sport|bein|tivibu|eurosport|fb\s*tv|fenerbahçe|gs\s*tv|bjk|ts\s*tv|tay\s*tv|tjk|nba|f1|idman|cbc)/i.test(`${title} ${url}`);
      subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı Spor" : (reallySport ? "Spor" : "Ulusal");
    } else if (rawCatLower.includes("belgesel")) {
      const reallyDoc = /(belgesel|dmax|tlc|tarih|yaban|habitat|çiftçi|ciftci|bereket|nat\s*geo|national\s*geographic|discovery|animal\s*planet)/i.test(`${title} ${url}`);
      subCategory = foreign ? "Yabancı Belgesel" : (reallyDoc ? "Belgesel" : "Ulusal");
    } else if (rawCatLower.includes("sinema")) {
      const reallyMovie = /(vizon|movie|sinema|cinema|film|şaban|saban|klam|türkmax|yeşilçam|yesilcam|cine|sony)/i.test(`${title} ${url}`);
      subCategory = foreign ? "Yabancı Sinema Kanalları" : (reallyMovie ? "Sinema Kanalları" : "Ulusal");
    } else if (rawCatLower.includes("çocuk") || rawCatLower.includes("cocuk")) {
      subCategory = foreign ? "Yabancı Çocuk" : "Çocuk";
    } else if (rawCatLower.includes("müzik") || rawCatLower.includes("muzik")) {
      subCategory = foreign ? "Yabancı Müzik" : "Müzik";
    } else if (rawCatLower.includes("eğlence") || rawCatLower.includes("eglence")) {
      subCategory = foreign ? "Yabancı Eğlence" : "Eğlence";
    } else if (rawCatLower.includes("dini")) {
      subCategory = foreign ? "Yabancı Dini" : "Dini";
    } else if (rawCatLower.includes("eğitim") || rawCatLower.includes("egitim") || rawCatLower.includes("eba")) {
      subCategory = foreign ? "Yabancı TV" : "Eğitim";
    } else if (rawCatLower.includes("kültür") || rawCatLower.includes("kultur")) {
      subCategory = foreign ? "Yabancı Kültür" : "Kültür";
    } else if (rawCatLower.includes("dizi")) {
      subCategory = foreign ? "Yabancı Dizi Kanalları" : "Dizi Kanalları";
    } else if (rawCatLower === "yerel") {
      subCategory = foreign ? "Yabancı TV" : "Yerel";
    } else {
      subCategory = foreign || rawCatLower.includes("geo") ? "Yabancı TV" : "Ulusal";
    }
  }

  const isActive = Number(row.is_active) === 1 && row.status === "active";
  const headers = safeJsonObj(row.custom_headers);
  const urlLower = String(row.stream_url || "").toLowerCase();
  if (streamType !== "radio" && (urlLower.includes("youtube.com/watch") || urlLower.includes("youtu.be/"))) {
    streamType = "youtube";
  }

  const descParts: string[] = [];
  if (row.broadcaster) descParts.push(row.broadcaster);
  if (row.release_year) descParts.push(String(row.release_year));
  if (row.season_number) descParts.push(`${row.season_number}. Sezon`);
  if (row.episode_number) descParts.push(`${row.episode_number}. Bölüm`);
  if (row.resolution) descParts.push(row.resolution);

  return {
    id: row.id,
    title,
    source_url: row.stream_url,
    category,
    stream_type: streamType,
    sub_category: subCategory,
    channel_group: platformBrand || row.broadcaster || subCategory,
    platform_group: platformBrand || null,
    poster_url: row.poster_image_url || null,
    logo_url: category === "Live TV" || category === "Radio" ? (row.poster_image_url || null) : null,
    backdrop_url: row.poster_image_url || null,
    description: descParts.join(" · "),
    release_year: row.release_year || null,
    season: row.season_number || null,
    episode: row.episode_number || null,
    broadcaster: row.broadcaster || null,
    audio_lang: row.audio_lang || null,
    resolution: row.resolution || null,
    quality_tier: row.quality_tier || null,
    bitrate_kbps: row.bitrate_kbps || null,
    variants: safeJsonArr(row.variants),
    custom_headers: headers,
    referer: headers.Referer || headers.referer || null,
    country: foreign ? (row.geo_country && !/^(türkiye|turkiye|turkey|tr|tur)$/i.test(row.geo_country.trim()) ? row.geo_country : "Uluslararası") : "Türkiye",
    is_foreign: foreign,
    tags: [subCategory, row.broadcaster, platformBrand, row.quality_tier].filter(Boolean),
    is_active: isActive,
    status: row.status || (isActive ? "active" : "inactive"),
    quarantine_reason: row.quarantine_reason || null,
    last_http_status: row.last_http_status ?? null,
    retry_count: Number(row.retry_count || 0),
    next_retry_at: row.next_retry_at || null,
    retry_queue_reason: row.retry_queue_reason || null,
    last_method_tried: row.last_method_tried || null,
    failure_count: Number(row.failure_count || 0),
    health_score: isActive ? Math.max(60, 100 - Number(row.failure_count || 0) * 10) : 0,
    last_checked_at: row.last_checked_at || null,
    sort_order: Number(row.priority || 0),
    source: row.source || "stream-core-engine-v2",
    source_website: row.source_website || null,
    manual_lock: false,
    deleted_at: null,
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
  };
}

/**
 * Seeds `data/core-engine.db` from the authentic Stream-Core-Engine-v2 repo backup
 * (`streams_backup.clean.json.gz`, `crawl_jobs.clean.json`, `discovery_queries.json`,
 * `pool_sites.json`, `engine_settings.json`). Idempotent: skips if already seeded.
 */
export function ensureCoreEngineSeeded(): { seededStreams: number; alreadySeeded: boolean } {
  const db = getRawDb();
  const curCount = Number(
    (db.prepare("SELECT count(*) as c FROM autonomous_streams").get() as { c: number } | undefined)?.c || 0
  );
  if (curCount > 1000) {
    return { seededStreams: curCount, alreadySeeded: true };
  }

  let inserted = 0;
  const gzPath = path.join(SEED_DIR, "streams_backup.clean.json.gz");
  if (fs.existsSync(gzPath)) {
    const raw = zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8");
    const items = JSON.parse(raw) as CoreStreamRow[];
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO autonomous_streams (
        id, title, normalized_title, type, category, stream_url, poster_image_url,
        resolution, source, source_website, custom_headers, failover_group, status,
        failure_count, last_checked_at, last_pushed_at, choicely_id, is_active,
        bitrate_kbps, quality_tier, variants, response_ms, priority, geo_country,
        release_year, broadcaster, season_number, episode_number,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const nowIso = new Date().toISOString();
    withTransaction(db, () => {
      for (const s of items) {
        if (!s || !s.stream_url || !/^https?:\/\//i.test(String(s.stream_url))) continue;
        const info = stmt.run(
          s.id || `cse-${Math.random().toString(36).slice(2, 12)}`,
          s.title || "Yayın",
          s.normalized_title || null,
          s.type || "live_tv",
          s.category || null,
          s.stream_url,
          s.poster_image_url || null,
          s.resolution || null,
          s.source || "stream-core-engine-v2",
          s.source_website || null,
          typeof s.custom_headers === "string" ? s.custom_headers : JSON.stringify(s.custom_headers || {}),
          s.failover_group || null,
          s.status || (s.is_active ? "active" : "inactive"),
          Number(s.failure_count || 0),
          s.last_checked_at || null,
          null,
          null,
          s.is_active ? 1 : 0,
          s.bitrate_kbps ?? null,
          s.quality_tier || null,
          typeof s.variants === "string" ? s.variants : JSON.stringify(s.variants || []),
          s.response_ms ?? null,
          Number(s.priority || 0),
          s.geo_country || null,
          s.release_year ?? null,
          s.broadcaster || null,
          s.season_number ?? null,
          s.episode_number ?? null,
          s.created_at || nowIso,
          s.updated_at || nowIso
        );
        inserted += Number(info.changes || 0);
      }
    });
  }

  // Seed discovery queries, pool sites, crawl jobs, and engine settings
  const seedJsonTable = (file: string, fn: (rows: any[]) => void) => {
    const p = path.join(SEED_DIR, file);
    if (!fs.existsSync(p)) return;
    try {
      const rows = JSON.parse(fs.readFileSync(p, "utf8"));
      if (Array.isArray(rows) && rows.length > 0) fn(rows);
    } catch {}
  };

  seedJsonTable("discovery_queries.json", (rows) => {
    const st = db.prepare(
      `INSERT OR IGNORE INTO discovery_queries (id, query, engine, active, hit_count, last_run_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    withTransaction(db, () => {
      for (const r of rows) {
        st.run(r.id, r.query, r.engine || "duckduckgo", r.active ?? 1, r.hit_count ?? 0, r.last_run_at || null, r.created_at || new Date().toISOString());
      }
    });
  });

  seedJsonTable("pool_sites.json", (rows) => {
    const st = db.prepare(
      `INSERT OR IGNORE INTO pool_sites (id, name, base_url, kind, active, priority, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    withTransaction(db, () => {
      for (const r of rows) {
        st.run(r.id, r.name || r.label || r.base_url, r.base_url || r.url, r.kind || "vod", r.active ?? 1, r.priority ?? 50, r.notes || null, r.created_at || new Date().toISOString());
      }
    });
  });

  seedJsonTable("engine_settings.json", (rows) => {
    const st = db.prepare(
      `INSERT OR IGNORE INTO engine_settings (key, value, updated_at) VALUES (?, ?, ?)`
    );
    withTransaction(db, () => {
      for (const r of rows) {
        if (!r.key) continue;
        st.run(r.key, typeof r.value === "string" ? r.value : JSON.stringify(r.value), r.updated_at || new Date().toISOString());
      }
    });
  });

  // Always ensure all authentic crawl_jobs from repo seed are loaded (idempotent INSERT OR IGNORE)
  ensureCrawlJobsSeeded();

  return { seededStreams: inserted, alreadySeeded: false };
}

export function ensureCrawlJobsSeeded(): { inserted: number; total: number } {
  const db = getRawDb();
  const p = path.join(SEED_DIR, "crawl_jobs.clean.json");
  let inserted = 0;
  if (fs.existsSync(p)) {
    try {
      const rows = JSON.parse(fs.readFileSync(p, "utf8"));
      if (Array.isArray(rows) && rows.length > 0) {
        const st = db.prepare(
          `INSERT OR IGNORE INTO crawl_jobs (id, url, referer, depth, status, attempts, error, locked_at, finished_at, created_at, next_retry_at, error_kind)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        withTransaction(db, () => {
          for (const r of rows) {
            if (!r?.id || !r?.url) continue;
            const info = st.run(
              r.id,
              r.url,
              r.referer || null,
              Number(r.depth || 0),
              r.status || "queued",
              Number(r.attempts || 0),
              r.error || null,
              r.locked_at || null,
              r.finished_at || null,
              r.created_at || new Date().toISOString(),
              r.next_retry_at || null,
              r.error_kind || null
            );
            inserted += Number(info.changes || 0);
          }
        });
      }
    } catch {}
  }
  const total = Number((db.prepare("SELECT count(*) as c FROM crawl_jobs").get() as any)?.c || 0);
  return { inserted, total };
}

/**
 * Idempotently moves explicit sample/test/demo/playlist junk records inside `core-engine.db`
 * to `status = 'quarantined'`, `is_active = 0` (ZERO deletions). Real streams whose CDN paths
 * merely contain `/test_` or `?token=test`, and real BluTV series "Deneme Çekimi", are kept active.
 */
export function quarantineTrashInCoreEngine(): { quarantined: number; items: Array<{ id: string; title: string; reason: string }> } {
  const db = getRawDb();
  const activeRows = db
    .prepare("SELECT id, title, stream_url, source, type FROM autonomous_streams WHERE status = 'active' OR is_active = 1")
    .all() as Array<{ id: string; title: string; stream_url: string; source: string | null; type: string | null }>;

  const toQuarantine: Array<{ id: string; title: string; reason: string }> = [];
  for (const r of activeRows) {
    const reason = isTrashStreamRecord(r.title, r.stream_url, r.source, r.type);
    if (reason) {
      toQuarantine.push({ id: r.id, title: r.title, reason });
    }
  }

  if (toQuarantine.length > 0) {
    const nowIso = new Date().toISOString();
    const stmt = db.prepare(
      `UPDATE autonomous_streams
       SET status = 'quarantined', is_active = 0, quarantine_reason = ?, updated_at = ?
       WHERE id = ?`
    );
    withTransaction(db, () => {
      for (const item of toQuarantine) {
        stmt.run(item.reason, nowIso, item.id);
      }
    });
    console.log(`[CoreEngine] Trash quarantine completed: ${toQuarantine.length} items moved to quarantine (0 deleted).`);
  }

  return { quarantined: toQuarantine.length, items: toQuarantine };
}

/**
 * Syncs ALL active records from Stream-Core-Engine-v2 (`core-engine.db`) into NexoRA's
 * runtime store (`data/database.json`). Quarantined/inactive/dead rows and trash items
 * are NOT exposed to end users — only strictly active records appear in `user_streams`.
 */
export function syncActiveCoreStreamsToNexoraStore(): {
  activeTotal: number;
  byCategory: Record<string, number>;
  quarantinedHidden: number;
  inactiveHidden: number;
} {
  const db = getRawDb();
  const activeRows = db
    .prepare(
      `SELECT * FROM autonomous_streams
       WHERE status = 'active' AND is_active = 1
       ORDER BY priority DESC, updated_at DESC`
    )
    .all() as CoreStreamRow[];

  const countsRow = db
    .prepare(
      `SELECT
         coalesce(sum(CASE WHEN status = 'quarantined' THEN 1 ELSE 0 END), 0) as q,
         coalesce(sum(CASE WHEN status = 'inactive' OR status = 'dead' THEN 1 ELSE 0 END), 0) as i
       FROM autonomous_streams`
    )
    .get() as { q: number; i: number } | undefined;

  const store = loadStore(true);
  // Always keep TG NexoRA TV's official channel pinned
  const official = (store.user_streams || []).find((s: any) => s.id === "tgtv-official-channel");
  const mapped: any[] = [];
  const byCategory: Record<string, number> = {};
  const seenUrls = new Set<string>();

  if (official) {
    mapped.push(official);
    seenUrls.add(String(official.source_url || "").trim().toLowerCase());
    byCategory[official.category] = (byCategory[official.category] || 0) + 1;
  }

  for (const r of activeRows) {
    if (isTrashStreamRecord(r.title, r.stream_url, r.source, r.type)) continue;
    const urlKey = String(r.stream_url || "").trim().toLowerCase();
    if (!urlKey || seenUrls.has(urlKey)) continue;
    seenUrls.add(urlKey);
    const m = mapCoreStreamToNexora(r);
    mapped.push(m);
    byCategory[m.category] = (byCategory[m.category] || 0) + 1;
  }

  store.user_streams = mapped;
  saveStore(store);

  return {
    activeTotal: mapped.length,
    byCategory,
    quarantinedHidden: Number(countsRow?.q || 0),
    inactiveHidden: Number(countsRow?.i || 0),
  };
}

export function getCoreEngineStats() {
  const db = getRawDb();
  const totals = db
    .prepare(
      `SELECT
         count(*) as total,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 THEN 1 ELSE 0 END), 0) as active,
         coalesce(sum(CASE WHEN status = 'quarantined' THEN 1 ELSE 0 END), 0) as quarantined,
         coalesce(sum(CASE WHEN status IN ('inactive', 'dead') THEN 1 ELSE 0 END), 0) as inactive,
         coalesce(sum(CASE WHEN next_retry_at IS NOT NULL AND status != 'active' THEN 1 ELSE 0 END), 0) as retryQueue,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'live_tv' THEN 1 ELSE 0 END), 0) as activeLiveTv,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'news' THEN 1 ELSE 0 END), 0) as activeNews,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'movie' THEN 1 ELSE 0 END), 0) as activeMovies,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'movie' AND lower(coalesce(category,'')) LIKE '%yeşilçam%' THEN 1 ELSE 0 END), 0) as activeYesilcam,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'movie' AND (lower(coalesce(category,'')) LIKE '%türk sinema%' OR lower(coalesce(category,'')) LIKE '%yerli%') THEN 1 ELSE 0 END), 0) as activeTurkSinema,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'movie' AND lower(coalesce(category,'')) NOT LIKE '%yeşilçam%' AND lower(coalesce(category,'')) NOT LIKE '%türk sinema%' AND lower(coalesce(category,'')) NOT LIKE '%yerli%' THEN 1 ELSE 0 END), 0) as activeYabanciSinema,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'series' THEN 1 ELSE 0 END), 0) as activeSeries,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'series' AND lower(coalesce(category,'')) LIKE '%yabancı%' THEN 1 ELSE 0 END), 0) as activeSeriesForeign,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'series' AND lower(coalesce(category,'')) NOT LIKE '%yabancı%' THEN 1 ELSE 0 END), 0) as activeSeriesLocal,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'program' THEN 1 ELSE 0 END), 0) as activePrograms,
         coalesce(sum(CASE WHEN status = 'active' AND is_active = 1 AND type = 'radio' THEN 1 ELSE 0 END), 0) as activeRadio
       FROM autonomous_streams`
    )
    .get() as Record<string, number>;

  const q = (sql: string) => Number((db.prepare(sql).get() as any)?.c || 0);
  const metaCounts = {
    crawlJobsTotal: q("SELECT count(*) as c FROM crawl_jobs"),
    crawlJobsQueued: q("SELECT count(*) as c FROM crawl_jobs WHERE status = 'queued'"),
    discoveryQueries: q("SELECT count(*) as c FROM discovery_queries"),
    poolSites: q("SELECT count(*) as c FROM pool_sites"),
    epgSources: q("SELECT count(*) as c FROM epg_sources"),
    epgPrograms: q("SELECT count(*) as c FROM epg_programs"),
  };

  const logs = db
    .prepare("SELECT id, level, phase, message, meta, created_at FROM scraper_logs ORDER BY id DESC LIMIT 30")
    .all();

  const cooling = isNvidiaCoolingDown();
  return {
    engine: "Stream-Core-Engine-v2",
    dbPath: process.env.CORE_STREAM_DB_PATH,
    counts: totals,
    metaCounts,
    nvidiaNim: {
      configured: isNvidiaConfigured(),
      coolingDown: cooling.cooling,
      cooldownRemainingSec: cooling.remainingSec,
      lastError: cooling.lastError,
      rateBudget: getNvidiaRateBudget(),
      modelsCount: CURATED_NVIDIA_MODELS.length,
    },
    scheduler: getActiveSchedulerStatus(),
    autonomousVod: getAutonomousVodHeartbeat(),
    recentLogs: logs,
  };
}

const PLATFORM_SUB_RE = /^(tabii\s*tv|tabii|gain|blutv|blu\s*tv|disney\+|netflix|amazon\s*prime(\s*video)?|prime\s*video|max\s*\/\s*hbo|hbo|puhutv|puhu\s*tv|exxen|tod(\s*\/\s*bein)?)$/i;

/**
 * Merges active, non-deleted streams from Cloud SQL PostgreSQL (`streams` table)
 * into local Core Stream Engine SQLite (`autonomous_streams`) via `INSERT OR IGNORE`.
 * Preserves the user's previous working Turkish archive (movies, series, documentaries,
 * live TV, radio, TV programs) without overwriting or reviving quarantined/dead rows.
 */
export async function hydrateCoreEngineFromCloudSql(): Promise<{
  checked: number;
  inserted: number;
  byType: Record<string, number>;
  skippedReason?: string;
}> {
  if (!isSqlConfigured()) {
    return { checked: 0, inserted: 0, byType: {}, skippedReason: "sql_not_configured" };
  }

  let rows: any[] = [];
  try {
    const pool = createPool();
    const res = await withSqlRetry(() =>
      pool.query(
        `SELECT id, title, normalized_title, source_url, backup_url, category, sub_category,
                platform_group, stream_type, poster_url, logo_url, backdrop_url, description,
                channel_group, country, is_foreign, tags, is_active, status, referer,
                series_title, season, episode, sort_order, created_at, updated_at
         FROM streams
         WHERE deleted_at IS NULL AND status = 'active' AND is_active = true
         ORDER BY sort_order DESC, updated_at DESC`
      )
    );
    rows = res.rows || [];
  } catch (err: any) {
    console.warn("[CoreEngine] Cloud SQL hydrate skipped:", err?.message || err);
    return { checked: 0, inserted: 0, byType: {}, skippedReason: "sql_error" };
  }

  if (rows.length === 0) {
    return { checked: 0, inserted: 0, byType: {} };
  }

  const db = getRawDb();
  const existingUrls = new Set<string>();
  for (const r of db.prepare("SELECT lower(trim(stream_url)) as u FROM autonomous_streams").all() as Array<{ u: string }>) {
    if (r.u) existingUrls.add(r.u);
  }

  const stmt = db.prepare(`
    INSERT OR IGNORE INTO autonomous_streams (
      id, title, normalized_title, type, category, stream_url, poster_image_url,
      resolution, source, source_website, custom_headers, failover_group, status,
      failure_count, last_checked_at, last_pushed_at, choicely_id, is_active,
      bitrate_kbps, quality_tier, variants, response_ms, priority, geo_country,
      release_year, broadcaster, season_number, episode_number, platform_brand,
      origin_scope, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, NULL, NULL, 1, NULL, NULL, '[]', NULL, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
  `);

  const nowIso = new Date().toISOString();
  let inserted = 0;
  const byType: Record<string, number> = {};

  withTransaction(db, () => {
    for (const r of rows) {
      const url = String(r.source_url || "").trim();
      if (!url || !/^https?:\/\//i.test(url)) continue;
      if (isTrashStreamRecord(r.title, url, "cloud-sql-archive")) continue;
      const urlKey = url.toLowerCase();
      if (existingUrls.has(urlKey)) continue;

      const catRaw = String(r.category || "Live TV").trim();
      const catLower = catRaw.toLowerCase();
      const subRaw = String(r.sub_category || "").trim();
      const streamTypeRaw = String(r.stream_type || "").toLowerCase();

      let engineType = "live_tv";
      if (catLower === "movies" || catLower === "film") engineType = "movie";
      else if (catLower === "series" || catLower === "dizi") engineType = "series";
      else if (catLower === "tv programs" || catLower === "program") engineType = "program";
      else if (catLower === "radio" || catLower === "radyo" || streamTypeRaw === "radio") engineType = "radio";

      const isForeign = Boolean(r.is_foreign) || /yabancı|yabanci|foreign/i.test(subRaw);
      const platformBrand =
        String(r.platform_group || "").trim() ||
        (PLATFORM_SUB_RE.test(subRaw) ? subRaw : "") ||
        null;

      const effectiveCat = subRaw || catRaw;
      const poster = String(r.poster_url || r.logo_url || r.backdrop_url || "").trim() || null;
      const headers = r.referer ? JSON.stringify({ Referer: String(r.referer) }) : "{}";
      const geoCountry = isForeign ? (String(r.country || "").trim() || "Uluslararası") : "Türkiye";
      const originScope = isForeign ? "yabanci" : "yerli";
      const priority = Math.max(50, Number(r.sort_order || 0));
      const broadcaster = String(r.channel_group || r.platform_group || subRaw || "").trim() || null;
      const id = String(r.id || `csql-${Math.random().toString(36).slice(2, 12)}`);

      const info = stmt.run(
        id,
        String(r.title || "Yayın").trim(),
        r.normalized_title ? String(r.normalized_title) : null,
        engineType,
        effectiveCat,
        url,
        poster,
        null,
        "cloud-sql-archive",
        null,
        headers,
        null,
        nowIso,
        priority,
        geoCountry,
        broadcaster,
        r.season != null ? Number(r.season) : null,
        r.episode != null ? Number(r.episode) : null,
        platformBrand,
        originScope,
        r.created_at ? new Date(r.created_at).toISOString() : nowIso,
        r.updated_at ? new Date(r.updated_at).toISOString() : nowIso
      );
      if (Number(info.changes || 0) > 0) {
        existingUrls.add(urlKey);
        inserted += 1;
        byType[engineType] = (byType[engineType] || 0) + 1;
      }
    }
  });

  if (inserted > 0) {
    console.log(`[CoreEngine] Cloud SQL archive merged: +${inserted} active streams (${JSON.stringify(byType)})`);
  }
  return { checked: rows.length, inserted, byType };
}

let bridgeStarted = false;
export async function startCoreStreamEngineBridge(): Promise<void> {
  if (bridgeStarted) return;
  bridgeStarted = true;
  ensureCoreEngineSeeded();
  try {
    await hydrateCoreEngineFromCloudSql();
  } catch (err: any) {
    console.warn("[CoreEngine] Cloud SQL hydrate warning:", err?.message || err);
  }
  try {
    quarantineTrashInCoreEngine();
  } catch (err: any) {
    console.warn("[CoreEngine] Trash quarantine warning:", err?.message || err);
  }
  syncActiveCoreStreamsToNexoraStore();

  // Safely checkpoint SQLite WAL file so disk bloat stays low without blocking readers
  try {
    getRawDb().exec("PRAGMA wal_checkpoint(PASSIVE);");
  } catch {}

  // Start the real Stream-Core-Engine-v2 background autonomous scheduler
  // (discover, worker, health+quarantine retry, EPG sync, webhook notifications)
  try {
    startAutonomousScheduler();
  } catch (err: any) {
    console.warn("[CoreEngine] Scheduler warning:", err?.message || err);
  }
}

export function getCoreEngineModuleInventory() {
  const scraperDir = path.resolve(process.cwd(), "src/lib/scraper");
  const skillsDir = path.join(scraperDir, "ai-skills");
  const scraperFiles = fs.existsSync(scraperDir)
    ? fs.readdirSync(scraperDir).filter((f) => f.endsWith(".ts")).sort()
    : [];
  const skillFiles = fs.existsSync(skillsDir)
    ? fs.readdirSync(skillsDir).filter((f) => f.endsWith(".skill.md")).sort()
    : [];
  let cinemeta: any = null;
  let justwatch: any = null;
  let movieGenres: any = [];
  let tvbro: any = null;
  try { cinemeta = getCinemetaCatalogSummary(); } catch {}
  try { justwatch = getJustWatchCatalogSummary(); } catch {}
  try { movieGenres = getMovieGenreCounts("type = 'movie' AND status = 'active' AND is_active = 1"); } catch {}
  try { tvbro = getTvBroEngineStatus(); } catch {}
  return {
    engine: "Stream-Core-Engine-v2",
    scraperModulesCount: scraperFiles.length,
    scraperModules: scraperFiles,
    aiSkillsCount: skillFiles.length,
    aiSkills: skillFiles,
    activeBridges: {
      tvbroAgent: tvbro,
      cinemeta,
      justwatch,
      movieGenres,
      nomosGuardSample: evaluateAutonomousAction("quarantine_stream"),
      youtubeResolverReady: typeof searchYouTube === "function" && typeof acceptVideo === "function",
    },
  };
}

export {
  getRawDb,
  quarantineStream,
  restoreQuarantineStream,
  enqueueStreamRetry,
  deleteStream,
  runDiscoverCycle,
  runWorkerCycle,
  runHealthCycle,
  runPendingVerifyCycle,
  runFullSystemConsortiumAudit,
  syncCoreEngineEpg,
  notifyCoreEngineWebhooks,
  getAutonomousVodConfig,
  updateAutonomousVodConfig,
  getAutonomousVodHeartbeat,
  getActiveSchedulerStatus,
  runAutonomousTvBroAgent,
  getTvBroEngineStatus,
  runForumCrawler,
  runTurkishMediaCrawler,
  runVodWorker,
  runNewsBotCrawler,
  getVodOverviewData,
  upgradeLowResVodStreamsInDb,
  backfillMissingVodPosters,
  classifyMovieGenres,
  getMovieGenreCounts,
  getMasterEngineStatus,
  runMasterEngineCycle,
  getAutonomousEngineStatus,
  runAutonomousEngineCycle,
  syncCinemetaTopCatalog,
  getCinemetaCatalogSummary,
  syncJustWatchTrCatalog,
  getJustWatchCatalogSummary,
  evaluateAutonomousAction,
  formatNomosQuarantineReason,
  searchYouTube,
  acceptVideo,
};
