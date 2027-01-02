import { gunzipSync } from "node:zlib";
import { loadStore, saveStore } from "../db/native-db.ts";
import { supabaseAdmin } from "../integrations/supabase/client.server.ts";

function openCoreDbReadOnly(): any | null {
  try {
    const p = (globalThis as any).process;
    if (!p || typeof p.getBuiltinModule !== "function") return null;
    const sqlite = p.getBuiltinModule("node:sqlite");
    const fs = p.getBuiltinModule("node:fs");
    const path = p.getBuiltinModule("node:path");
    if (!sqlite?.DatabaseSync || !fs || !path) return null;
    const dbPath = p.env?.CORE_STREAM_DB_PATH || path.resolve(p.cwd(), "data/core-engine.db");
    if (!fs.existsSync(dbPath)) return null;
    return new sqlite.DatabaseSync(dbPath, { readOnly: true });
  } catch {
    return null;
  }
}

type XmltvProgramme = {
  channelId: string;
  title: string;
  description: string | null;
  category: string | null;
  posterUrl: string | null;
  startAt: string;
  endAt: string;
  raw: Record<string, string | null>;
};

export type LiveEpgProgramme = {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  startAt: string;
  endAt: string;
  startTime: string;
  endTime: string;
};

export type LiveEpgChannel = {
  id: string;
  name: string;
  category: "local" | "foreign";
  badge: string;
  streamUrl: string;
  streamId?: string;
  logoUrl?: string;
  rank: number;
  programs: LiveEpgProgramme[];
};

const ISTANBUL_TZ = "Europe/Istanbul";

type EpgChannelDef = {
  key: string;
  name: string;
  category: "local" | "foreign";
  badge: string;
  rank: number;
  xmlIds: string[];
  streamMatch: string[];
  fallbackUrl: string;
};

export const EPG_CHANNEL_CATALOG: EpgChannelDef[] = [
  {
    key: "trt1",
    name: "TRT 1",
    category: "local",
    badge: "GENEL YAYIN",
    rank: 1,
    xmlIds: ["trt.1.hd.tr", "trt 1 hd", "trt1.tr", "trt 1.tr"],
    streamMatch: ["trt 1", "trt1"],
    fallbackUrl: "https://trt.daioncdn.net/trt-1/master_720.m3u8?app=clean",
  },
  {
    key: "atv",
    name: "ATV",
    category: "local",
    badge: "DİZİ & GÜNCEL",
    rank: 2,
    xmlIds: ["atv.hd.tr", "atv.tr", "atv hd"],
    streamMatch: ["atv"],
    fallbackUrl: "https://rnttwmjcin.turknet.ercdn.net/lcpmvefbyo/atv/atv.m3u8",
  },
  {
    key: "kanald",
    name: "Kanal D",
    category: "local",
    badge: "DİZİ & YAŞAM",
    rank: 3,
    xmlIds: ["kanal.d.hd.tr", "kanal d.tr", "kanal d hd"],
    streamMatch: ["kanal d"],
    fallbackUrl: "https://demiroren.daioncdn.net/kanald/kanald.m3u8?app=kanald_web",
  },
  {
    key: "startv",
    name: "Star TV",
    category: "local",
    badge: "SİNEMA & DİZİ",
    rank: 4,
    xmlIds: ["star.tv.hd.tr", "star tv.tr", "star tv hd"],
    streamMatch: ["star tv", "star"],
    fallbackUrl: "https://dogus.daioncdn.net/startv/startv_720p.m3u8?app=a20ac41e-bdc3-4aa1-934d-26b484480ac9&ce=3&sid=8l4w3lst4co5",
  },
  {
    key: "showtv",
    name: "Show TV",
    category: "local",
    badge: "ŞOV & DİZİ",
    rank: 5,
    xmlIds: ["show.tv.hd.tr", "show tv.tr", "show tv hd"],
    streamMatch: ["show tv", "show"],
    fallbackUrl: "https://ciner.daioncdn.net/showtv/showtv.m3u8?ce=3&app=4bc856ef-4c68-4a94-bc87-37dfaaa66558",
  },
  {
    key: "beyaztv",
    name: "Beyaz TV",
    category: "local",
    badge: "TARTIŞMA & SPOR",
    rank: 6,
    xmlIds: ["beyaz.tv.hd.tr", "beyaz tv.tr", "beyaz tv hd"],
    streamMatch: ["beyaz tv"],
    fallbackUrl: "https://beyaztv-live.daioncdn.net/beyaztv/beyaztv_1080p.m3u8",
  },
  {
    key: "tv8",
    name: "TV8",
    category: "local",
    badge: "YARIŞMA & ŞOV",
    rank: 7,
    xmlIds: ["tv8.hd.tr", "tv8.tr", "tv8 hd"],
    streamMatch: ["tv8", "tv 8"],
    fallbackUrl: "https://tv8.daioncdn.net/tv8/tv8.m3u8?app=7ddc255a-ef47-4e81-ab14-c0e5f2949788&ce=3",
  },
  {
    key: "nowtv",
    name: "NOW TV",
    category: "local",
    badge: "HABER & DİZİ",
    rank: 8,
    xmlIds: ["fox.hd.tr", "now.hd.tr", "now.tr", "now tv.tr", "fox hd"],
    streamMatch: ["now tv", "now", "fox"],
    fallbackUrl: "https://uycyyuuzyh.turknet.ercdn.net/nphindgytw/nowtv/nowtv.m3u8",
  },
  {
    key: "kanal7",
    name: "Kanal 7",
    category: "local",
    badge: "AİLE & DİZİ",
    rank: 9,
    xmlIds: ["kanal.7.hd.tr", "kanal 7.tr", "kanal 7 hd"],
    streamMatch: ["kanal 7"],
    fallbackUrl: "https://kanal7-live.daioncdn.net/kanal7/kanal7.m3u8",
  },
  {
    key: "trt2",
    name: "TRT 2",
    category: "local",
    badge: "KÜLTÜR & SANAT",
    rank: 10,
    xmlIds: ["trt.2.hd.tr", "trt 2.tr", "trt.2.tr", "trt 2"],
    streamMatch: ["trt 2", "trt2"],
    fallbackUrl: "https://tv-trt2.medya.trt.com.tr/master.m3u8",
  },
  {
    key: "teve2",
    name: "teve2",
    category: "local",
    badge: "DİZİ & SİNEMA",
    rank: 11,
    xmlIds: ["teve2.hd.tr", "teve2.tr", "teve2 hd"],
    streamMatch: ["teve2"],
    fallbackUrl: "https://ackaxsqacw.turknet.ercdn.net/ozfkfbbjba/teve2/teve2_1080p.m3u8",
  },
  {
    key: "tv360",
    name: "360 TV",
    category: "local",
    badge: "GÜNCEL & YAŞAM",
    rank: 12,
    xmlIds: ["360.hd.tr", "360.tr", "360 hd"],
    streamMatch: ["360"],
    fallbackUrl: "https://turkmedya-live.ercdn.net/tv360/tv360.m3u8",
  },
  {
    key: "a2",
    name: "a2",
    category: "local",
    badge: "DİZİ ARŞİVİ",
    rank: 13,
    xmlIds: ["a2.hd.tr", "a2.tr", "a2 hd"],
    streamMatch: ["a2"],
    fallbackUrl: "https://rnttwmjcin.turknet.ercdn.net/lcpmvefbyo/a2tv/a2tv.m3u8",
  },
  {
    key: "trthaber",
    name: "TRT Haber",
    category: "local",
    badge: "24 SAAT HABER",
    rank: 14,
    xmlIds: ["trt.haber.hd.tr", "trt haber.tr", "trt haber hd"],
    streamMatch: ["trt haber"],
    fallbackUrl: "https://tv-trthaber.medya.trt.com.tr/master.m3u8",
  },
  {
    key: "ntv",
    name: "NTV",
    category: "local",
    badge: "HABER & EKONOMİ",
    rank: 15,
    xmlIds: ["ntv.hd.tr", "ntv.tr", "ntv hd"],
    streamMatch: ["ntv"],
    fallbackUrl: "https://dogus.daioncdn.net/ntv/ntv.m3u8",
  },
  {
    key: "cnnturk",
    name: "CNN Türk",
    category: "local",
    badge: "HABER & TARTIŞMA",
    rank: 16,
    xmlIds: ["cnn.türk.hd.tr", "cnn turk.tr", "cnn türk.tr", "cnn türk hd"],
    streamMatch: ["cnn türk", "cnn turk"],
    fallbackUrl: "https://demiroren.daioncdn.net/cnnturk/cnnturk.m3u8",
  },
  {
    key: "haberturk",
    name: "Habertürk",
    category: "local",
    badge: "HABER & GÜNDEM",
    rank: 17,
    xmlIds: ["habertürk.tr", "haberturk.tr", "habertürk.hd.tr", "haber türk.tr", "habertürk"],
    streamMatch: ["habertürk", "haber türk", "haberturk"],
    fallbackUrl: "https://ciner.daioncdn.net/haberturktv/haberturktv.m3u8",
  },
  {
    key: "haberglobal",
    name: "Haber Global",
    category: "local",
    badge: "CANLI HABER",
    rank: 18,
    xmlIds: ["haber.global.hd.tr", "haber global.tr", "haber global"],
    streamMatch: ["haber global"],
    fallbackUrl: "https://tv.ensonhaber.com/haberglobal/haberglobal.m3u8",
  },
  {
    key: "halktv",
    name: "Halk TV",
    category: "local",
    badge: "CANLI HABER",
    rank: 19,
    xmlIds: ["halk tv.tr", "halk.tv.tr", "halk tv"],
    streamMatch: ["halk tv"],
    fallbackUrl: "https://halktv-live.daioncdn.net/halktv/halktv.m3u8",
  },
  {
    key: "tgrthaber",
    name: "TGRT Haber",
    category: "local",
    badge: "GÜNCEL HABER",
    rank: 20,
    xmlIds: ["tgrt.haber.tr", "tgrt haber.tr", "tgrt haber"],
    streamMatch: ["tgrt haber"],
    fallbackUrl: "https://b01c02nl.mediatriple.net/videoonlylive/mtsxxkzwwuqtglive/broadcast_5fe462afc6a0e.smil/playlist.m3u8",
  },
  {
    key: "tv24",
    name: "24 TV",
    category: "local",
    badge: "HABER & YORUM",
    rank: 21,
    xmlIds: ["24.tv.tr", "24.tr", "tv 24.tr", "24 tv"],
    streamMatch: ["24 tv", "tv 24", "tr24"],
    fallbackUrl: "https://tv.ensonhaber.com/tv24/tv24.m3u8",
  },
  {
    key: "trtspor",
    name: "TRT Spor",
    category: "local",
    badge: "CANLI SPOR",
    rank: 22,
    xmlIds: ["trt.spor.hd.tr", "trt spor.tr", "trt 3 spor.tr", "trt spor"],
    streamMatch: ["trt spor"],
    fallbackUrl: "https://trt.daioncdn.net/trtspor/master.m3u8?app=web&platform=trtspor",
  },
  {
    key: "trtsporyildiz",
    name: "TRT Spor Yıldız",
    category: "local",
    badge: "OLİMPİK SPOR",
    rank: 23,
    xmlIds: ["trt.spor.yildiz.hd.tr", "trt spor yıldız.tr", "trt spor yildiz.tr"],
    streamMatch: ["trt spor yildiz", "trt spor yıldız"],
    fallbackUrl: "https://trt.daioncdn.net/trtspor-yildiz/master.m3u8?app=web&platform=trtspor",
  },
  {
    key: "aspor",
    name: "A Spor",
    category: "local",
    badge: "CANLI SPOR",
    rank: 24,
    xmlIds: ["a spor.tr", "a.spor.hd.tr", "a spor"],
    streamMatch: ["a spor"],
    fallbackUrl: "https://rnttwmjcin.turknet.ercdn.net/lcpmvefbyo/aspor/aspor.m3u8",
  },
  {
    key: "htspor",
    name: "HT Spor",
    category: "local",
    badge: "SPOR & ANALİZ",
    rank: 25,
    xmlIds: ["ht spor.tr", "ht.spor.tr", "ht spor"],
    streamMatch: ["htspor", "ht spor"],
    fallbackUrl: "https://ciner.daioncdn.net/ht-spor/ht-spor.m3u8?app=web",
  },
  {
    key: "bloomberght",
    name: "Bloomberg HT",
    category: "local",
    badge: "EKONOMİ & FİNANS",
    rank: 26,
    xmlIds: ["bloomberg.ht.hd.tr", "bloomberg ht.tr", "bloomberg ht hd"],
    streamMatch: ["bloomberg ht"],
    fallbackUrl: "https://ciner.daioncdn.net/bloomberght/bloomberght.m3u8",
  },
  {
    key: "cnbce",
    name: "CNBC-e",
    category: "local",
    badge: "EKONOMİ & DİZİ",
    rank: 27,
    xmlIds: ["cnbc-e.tr", "cnbc.e.tr", "cnbc-e"],
    streamMatch: ["cnbc-e", "cnbc e"],
    fallbackUrl: "https://hnpseevx.turknet.ercdn.net/xphindgytw/cnbce/cnbce.m3u8",
  },
  {
    key: "tlc",
    name: "TLC",
    category: "local",
    badge: "YAŞAM & BELGESEL",
    rank: 28,
    xmlIds: ["tlc.hd.tr", "tlc.tr", "tlc hd"],
    streamMatch: ["tlc"],
    fallbackUrl: "https://dogus.daioncdn.net/tlc/tlc.m3u8",
  },
  {
    key: "dmax",
    name: "DMAX",
    category: "local",
    badge: "BELGESEL & MACERA",
    rank: 29,
    xmlIds: ["dmax.hd.tr", "dmax.tr", "dmax hd"],
    streamMatch: ["dmax"],
    fallbackUrl: "https://dogus.daioncdn.net/dmax/dmax.m3u8",
  },
  {
    key: "trtbelgesel",
    name: "TRT Belgesel",
    category: "local",
    badge: "BELGESEL KUŞAĞI",
    rank: 30,
    xmlIds: ["trt.belgesel.hd.tr", "trt belgesel.tr", "trt belgesel"],
    streamMatch: ["trt belgesel"],
    fallbackUrl: "https://tv-trtbelgesel.medya.trt.com.tr/master.m3u8",
  },
  {
    key: "tgrtbelgesel",
    name: "TGRT Belgesel",
    category: "local",
    badge: "DOĞA & TARİH",
    rank: 31,
    xmlIds: ["tgrt belgesel.tr", "tgrt.belgesel.tr", "tgrt belgesel"],
    streamMatch: ["tgrt belgesel"],
    fallbackUrl: "https://b01c02nl.mediatriple.net/videoonlylive/mtsxxkzwwuqtglive/broadcast_5fe462afc6a0e.smil/playlist.m3u8",
  },
  {
    key: "trtcocuk",
    name: "TRT Çocuk",
    category: "local",
    badge: "ÇOCUK & EĞİTİM",
    rank: 32,
    xmlIds: ["trt.çocuk.hd.tr", "trt çocuk.tr", "trt cocuk.tr", "trt çocuk"],
    streamMatch: ["trt cocuk", "trt çocuk"],
    fallbackUrl: "https://tv-trtcocuk.medya.trt.com.tr/master.m3u8",
  },
  {
    key: "minikacocuk",
    name: "Minika Çocuk",
    category: "local",
    badge: "ÇOCUK KUŞAĞI",
    rank: 33,
    xmlIds: ["minika çocuk.tr", "minika.çocuk.tr", "minika cocuk.tr"],
    streamMatch: ["minika cocuk", "minika çocuk"],
    fallbackUrl: "https://rnttwmjcin.turknet.ercdn.net/lcpmvefbyo/minikacocuk/minikacocuk.m3u8",
  },
  {
    key: "filmscreen",
    name: "Film Screen HD",
    category: "local",
    badge: "SİNEMA KUŞAĞI",
    rank: 34,
    xmlIds: ["film screen.tr", "filmscreen.tr", "film screen"],
    streamMatch: ["film screen"],
    fallbackUrl: "https://edge-e3.evrideo.tv/f2dcbecf-5af0-47db-a82e-032112050a23_1000027346_HLS/manifest.m3u8",
  },
  {
    key: "bbcnews",
    name: "BBC News",
    category: "foreign",
    badge: "GLOBAL NEWS",
    rank: 40,
    xmlIds: ["bbc world news.tr", "bbc.world.news.tr", "bbc news.tr", "bbc.news.hd.uk"],
    streamMatch: ["bbc news", "bbc world"],
    fallbackUrl: "https://vs-hls-push-uk-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_news_channel_hd/t=3840/v=pv14/b=5070016/main.m3u8",
  },
  {
    key: "cnnint",
    name: "CNN International",
    category: "foreign",
    badge: "WORLD NEWS",
    rank: 41,
    xmlIds: ["cnn international.tr", "cnn.international.tr", "cnn international", "cnn.hd.uk", "cnn.uk"],
    streamMatch: ["cnn international", "cnn"],
    fallbackUrl: "https://d3bp6dwmpbdajl.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-ury0meh5m4nzm/index.m3u8",
  },
  {
    key: "euronews",
    name: "Euronews",
    category: "foreign",
    badge: "EUROPEAN NEWS",
    rank: 42,
    xmlIds: ["euronews.uk", "euronews", "euronews.tr"],
    streamMatch: ["euronews"],
    fallbackUrl: "https://euronews-euronews-world-1-us.plex.wurl.tv/playlist.m3u8",
  },
  {
    key: "skynews",
    name: "Sky News",
    category: "foreign",
    badge: "UK NEWS",
    rank: 43,
    xmlIds: ["sky.news.hd.uk", "sky news hd", "sky news"],
    streamMatch: ["sky news"],
    fallbackUrl: "https://d3bp6dwmpbdajl.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-ury0meh5m4nzm/index.m3u8",
  },
  {
    key: "france24",
    name: "France 24",
    category: "foreign",
    badge: "INTERNATIONAL NEWS",
    rank: 44,
    xmlIds: ["france.24.hd.uk", "france 24 hd", "france 24"],
    streamMatch: ["france 24"],
    fallbackUrl: "https://live.france24.com/hls/live/2037218/F24_EN_HI_HLS/master_5000.m3u8",
  },
  {
    key: "aljazeera",
    name: "Al Jazeera English",
    category: "foreign",
    badge: "WORLD NEWS",
    rank: 45,
    xmlIds: ["al.jazeera.hd.uk", "al jazeera hd", "al jazeera"],
    streamMatch: ["al jazeera"],
    fallbackUrl: "https://live-hls-web-aje.getaj.net/AJE/index.m3u8",
  },
  {
    key: "nhkworld",
    name: "NHK World Japan",
    category: "foreign",
    badge: "ASIA & CULTURE",
    rank: 46,
    xmlIds: ["nhk.world.hd.uk", "nhk world hd", "nhk world"],
    streamMatch: ["nhk world"],
    fallbackUrl: "https://nhkwlive-ojp.akamaized.net/hls/live/2003459/nhkwlive-ojp-en/index.m3u8",
  },
  {
    key: "bloomberg",
    name: "Bloomberg TV",
    category: "foreign",
    badge: "GLOBAL FINANCE",
    rank: 47,
    xmlIds: ["bloomberg.hd.uk", "bloomberg hd", "bloomberg"],
    streamMatch: ["bloomberg tv"],
    fallbackUrl: "https://bloomberg.com/media-manifest/streams/us.m3u8",
  },
  {
    key: "cnbcuk",
    name: "CNBC World",
    category: "foreign",
    badge: "BUSINESS NEWS",
    rank: 48,
    xmlIds: ["cnbc.hd.uk", "cnbc.uk", "cnbc hd"],
    streamMatch: ["cnbc"],
    fallbackUrl: "https://turnerlive.warnermediacdn.com/hls/live/2023160/tooneast/noslate/VIDEO_3_1928000.m3u8",
  },
  {
    key: "natgeo",
    name: "National Geographic",
    category: "foreign",
    badge: "DOCUMENTARY",
    rank: 49,
    xmlIds: ["nat.geo.hd.uk", "nat.geo+1.uk", "nat geo hd"],
    streamMatch: ["nat geo", "national geographic", "bbc earth us"],
    fallbackUrl: "https://amg00793-amg00793c6-vizio-us-2670.playouts.now.amagi.tv/playlist/amg00793-bbcstudios-bbcearthaall-vizious/playlist.m3u8",
  },
  {
    key: "discoveryuk",
    name: "Discovery Channel",
    category: "foreign",
    badge: "DOCUMENTARY",
    rank: 50,
    xmlIds: ["discovery.hd.uk", "discovery+1.uk", "discovery hd"],
    streamMatch: ["discovery channel", "adventure earth"],
    fallbackUrl: "https://a57e9c69976649b582a8d7604c00e69a.mediatailor.us-east-1.amazonaws.com/v1/master/44f73ba4d03e9607dcd9bebdcb8494d86964f1d8/RlaxxTV-eu_AdventureEarth/playlist.m3u8",
  },
];

function decodeXml(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function tag(block: string, name: string) {
  const match = new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i").exec(block);
  return match ? decodeXml(match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")) : null;
}

function attr(block: string, name: string) {
  return new RegExp(`${name}=["']([^"']+)["']`, "i").exec(block)?.[1] ?? null;
}

function parseXmltvTime(raw: string, fallbackTimezone = "+0300") {
  const match = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\s*([+-]\d{4})?/);
  if (!match) throw new Error(`Geçersiz XMLTV zamanı: ${raw}`);
  const [, y, mo, d, h, mi, s, zone] = match;
  const z = zone || fallbackTimezone;
  return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${z.slice(0, 3)}:${z.slice(3)}`).toISOString();
}

function parseChannelNames(xml: string) {
  const channels = new Map<string, string>();
  for (const match of xml.matchAll(/<channel\b([^>]*)>([\s\S]*?)<\/channel>/gi)) {
    const id = attr(match[1], "id");
    const name = tag(match[2], "display-name");
    if (id && name) channels.set(id, name);
  }
  return channels;
}

function parseProgrammes(xml: string): XmltvProgramme[] {
  const channelNames = parseChannelNames(xml);
  const items: XmltvProgramme[] = [];
  for (const match of xml.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi)) {
    const attrs = match[1];
    const body = match[2];
    const channelId = attr(attrs, "channel");
    const start = attr(attrs, "start");
    const stop = attr(attrs, "stop");
    const title = tag(body, "title");
    if (!channelId || !start || !stop || !title) continue;
    const icon = /<icon[^>]+src=["']([^"']+)["']/i.exec(body)?.[1] ?? null;
    items.push({
      channelId,
      title,
      description: tag(body, "desc"),
      category: tag(body, "category"),
      posterUrl: icon,
      startAt: parseXmltvTime(start),
      endAt: parseXmltvTime(stop),
      raw: { channelName: channelNames.get(channelId) ?? null },
    });
  }
  return items;
}

function normalize(value?: string | null) {
  return (value || "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchCatalogDef(channelId: string, channelName?: string | null): EpgChannelDef | null {
  const rawId = channelId.toLowerCase().trim();
  const rawName = (channelName || "").toLowerCase().trim();
  for (const def of EPG_CHANNEL_CATALOG) {
    if (def.xmlIds.some((id) => id === rawId || id === rawName)) return def;
  }
  const normId = normalize(rawId.replace(/\.(hd|sd|fhd|tr|uk)$/g, ""));
  const normName = normalize(rawName.replace(/\b(hd|sd|fhd)\b/g, ""));
  for (const def of EPG_CHANNEL_CATALOG) {
    for (const candidate of def.xmlIds) {
      const c = normalize(candidate.replace(/\.(hd|sd|fhd|tr|uk)$/g, ""));
      if (normId === c || normName === c) return def;
    }
  }
  return null;
}

function formatIstanbulHHMM(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: ISTANBUL_TZ,
    });
  } catch {
    return "--:--";
  }
}

const SQLITE_KEY_ALIASES: Record<string, string> = {
  star: "startv",
  startv: "startv",
  show: "showtv",
  showtv: "showtv",
  fox: "nowtv",
  now: "nowtv",
  nowtv: "nowtv",
  beyaz: "beyaztv",
  beyaztv: "beyaztv",
  "24": "tv24",
  tv24: "tv24",
  "360": "tv360",
  tv360: "tv360",
  "cnntürk": "cnnturk",
  cnnturk: "cnnturk",
  "habertürk": "haberturk",
  haberturk: "haberturk",
  cnninternational: "cnnint",
  cnnint: "cnnint",
  trthaber: "trthaber",
  trt1: "trt1",
  trt2: "trt2",
  atv: "atv",
  kanald: "kanald",
  tv8: "tv8",
  kanal7: "kanal7",
  teve2: "teve2",
  a2: "a2",
  ntv: "ntv",
  haberglobal: "haberglobal",
  halktv: "halktv",
  tgrthaber: "tgrthaber",
  trtspor: "trtspor",
  trtsporyildiz: "trtsporyildiz",
  aspor: "aspor",
  htspor: "htspor",
  bloomberght: "bloomberght",
  cnbce: "cnbce",
  tlc: "tlc",
  dmax: "dmax",
  trtbelgesel: "trtbelgesel",
  tgrtbelgesel: "tgrtbelgesel",
  trtcocuk: "trtcocuk",
  minikacocuk: "minikacocuk",
};

function resolveCatalogKey(rawKey?: string | null, rawName?: string | null): string | null {
  const k = String(rawKey || "").toLocaleLowerCase("tr-TR").replace(/\s+/g, "").trim();
  if (k && SQLITE_KEY_ALIASES[k]) return SQLITE_KEY_ALIASES[k];
  const asciiK = normalize(rawKey).replace(/\s+/g, "");
  if (asciiK && SQLITE_KEY_ALIASES[asciiK]) return SQLITE_KEY_ALIASES[asciiK];
  const def = matchCatalogDef(String(rawKey || ""), rawName);
  return def?.key || asciiK || null;
}

export function getCoreEpgSummary(): { programs: number; channels: number; lastSyncedAt: number } {
  let db: any = null;
  try {
    db = openCoreDbReadOnly();
    if (!db) return { programs: 0, channels: 0, lastSyncedAt: 0 };
    const progRow = db
      .prepare("SELECT count(*) as total, count(DISTINCT channel_key) as channels FROM epg_programs")
      .get() as { total?: number; channels?: number } | undefined;
    const srcRow = db
      .prepare("SELECT max(last_synced_at) as last_synced_at FROM epg_sources WHERE active = 1")
      .get() as { last_synced_at?: string | null } | undefined;
    return {
      programs: Number(progRow?.total || 0),
      channels: Number(progRow?.channels || 0),
      lastSyncedAt: srcRow?.last_synced_at ? new Date(srcRow.last_synced_at).getTime() : 0,
    };
  } catch {
    return { programs: 0, channels: 0, lastSyncedAt: 0 };
  } finally {
    try { db?.close?.(); } catch {}
  }
}

function loadSqliteEpgRows(): { rows: any[]; syncedAtMs: number } {
  let db: any = null;
  try {
    db = openCoreDbReadOnly();
    if (!db) return { rows: [], syncedAtMs: 0 };
    const rows = db
      .prepare(
        `SELECT id, channel_key, channel_name, title, description, start_at, stop_at
         FROM epg_programs
         ORDER BY start_at ASC`
      )
      .all() as Array<{
      id: number | string;
      channel_key: string;
      channel_name: string;
      title: string;
      description: string | null;
      start_at: string;
      stop_at: string;
    }>;
    const src = db
      .prepare("SELECT max(last_synced_at) as last_synced_at FROM epg_sources WHERE active = 1")
      .get() as { last_synced_at?: string | null } | undefined;
    const mapped = rows.map((r) => ({
      id: `core-epg-${r.id}`,
      channel_key: resolveCatalogKey(r.channel_key, r.channel_name) || r.channel_key,
      raw_channel_key: r.channel_key,
      channel_id: r.channel_key,
      channel_name: r.channel_name || r.channel_key,
      title: r.title,
      description: r.description || null,
      category: null,
      start_at: r.start_at,
      end_at: r.stop_at,
    }));
    return {
      rows: mapped,
      syncedAtMs: src?.last_synced_at ? new Date(src.last_synced_at).getTime() : 0,
    };
  } catch (err) {
    console.warn("[EPG] SQLite read warning:", err);
    return { rows: [], syncedAtMs: 0 };
  } finally {
    try { db?.close?.(); } catch {}
  }
}

export async function syncXmltvSources(limit = 10) {
  // Primary: use Stream-Core-Engine-v2 SQLite epg_sources (`active = 1`)
  try {
    const scraperModPath = "./scraper/epg.server.ts";
    const { syncEpg } = await import(/* @vite-ignore */ scraperModPath);
    const coreRes = await syncEpg(4000);
    if (coreRes.programs > 0) {
      return {
        sources: coreRes.sources,
        imported: coreRes.programs,
        failed: 0,
        timezone: ISTANBUL_TZ,
      };
    }
  } catch (err) {
    console.warn("[EPG] Core syncEpg fallback:", err);
  }

  const { data: sources, error } = await supabaseAdmin
    .from("epg_sources")
    .select("id,url,active,last_synced_at")
    .eq("active", 1)
    .limit(limit);
  if (error) throw new Error(error.message);

  const store = loadStore();
  const liveStreams = (store.user_streams || []).filter(
    (s) => s.is_active && s.category === "Live TV"
  );

  // Build stream lookup cache once per sync
  const catalogStreamMap = new Map<string, any>();
  for (const def of EPG_CHANNEL_CATALOG) {
    const hit = liveStreams.find((s) => {
      const t = normalize(s.title);
      if (def.category === "local" && s.is_foreign) return false;
      if (/drama|arabi|kurd|world/.test(t) && def.category === "local" && !def.key.includes("world")) return false;
      return def.streamMatch.some((m) => t === m || t.startsWith(`${m} `));
    });
    if (hit) catalogStreamMap.set(def.key, hit);
  }

  const nowMs = Date.now();
  const windowMin = nowMs - 4 * 3600_000;
  const windowMax = nowMs + 36 * 3600_000;
  const seenKeys = new Set<string>();
  const freshProgrammes: any[] = [];

  let imported = 0;
  let failed = 0;

  for (const source of sources || []) {
    try {
      const res = await fetch(source.url, { headers: { "User-Agent": "TGTV-EPG/1.0" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rawBuf = Buffer.from(await res.arrayBuffer());
      const isGzip =
        source.url.endsWith(".gz") ||
        (rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b);
      const xml = (isGzip ? gunzipSync(rawBuf) : rawBuf).toString("utf8");

      const programmes = parseProgrammes(xml).filter((p) => {
        const startMs = new Date(p.startAt).getTime();
        const endMs = new Date(p.endAt).getTime();
        return endMs > windowMin && startMs < windowMax;
      });

      for (const p of programmes) {
        const def = matchCatalogDef(p.channelId, p.raw.channelName);
        if (!def) continue;

        const dedupKey = `${def.key}|${p.startAt}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        const mappedStream = catalogStreamMap.get(def.key);
        freshProgrammes.push({
          id: `${def.key}-${p.startAt}`,
          source_id: source.id,
          channel_key: def.key,
          channel_id: p.channelId,
          channel_name: def.name,
          stream_id: mappedStream?.id ?? null,
          title: p.title,
          description: p.description,
          category: p.category || def.badge,
          poster_url: p.posterUrl,
          start_at: p.startAt,
          end_at: p.endAt,
          timezone: ISTANBUL_TZ,
          raw: p.raw,
        });
      }

      await supabaseAdmin
        .from("epg_sources")
        .update({ last_synced_at: new Date().toISOString(), program_count: programmes.length })
        .eq("id", source.id);
    } catch {
      failed++;
      await supabaseAdmin
        .from("epg_sources")
        .update({ last_synced_at: new Date().toISOString() })
        .eq("id", source.id);
    }
  }

  if (freshProgrammes.length > 0) {
    freshProgrammes.sort((a, b) => a.start_at.localeCompare(b.start_at));
    const latestStore = loadStore();
    latestStore.epg_programmes = freshProgrammes;
    saveStore(latestStore);
    imported = freshProgrammes.length;
  }

  return { sources: (sources || []).length, imported, failed, timezone: ISTANBUL_TZ };
}

type EpgSchedulePayload = {
  channels: LiveEpgChannel[];
  syncedAt: string;
  timezone: string;
};

let epgMemCache: { payload: EpgSchedulePayload; builtAt: number } | null = null;
let epgInflight: Promise<EpgSchedulePayload> | null = null;
const EPG_MEM_CACHE_TTL_MS = 5 * 60_000;

async function buildLiveEpgScheduleData(forceRefresh: boolean): Promise<EpgSchedulePayload> {
  let store = loadStore();
  let sqliteEpg = loadSqliteEpgRows();

  const jsonProgs = store.epg_programmes || [];
  let effectiveProgs = sqliteEpg.rows.length > 0 ? sqliteEpg.rows : jsonProgs;
  let latestSourceSync =
    sqliteEpg.syncedAtMs ||
    (store.epg_sources || [])
      .map((s) => (s.last_synced_at ? new Date(s.last_synced_at).getTime() : 0))
      .sort((a, b) => b - a)[0] ||
    0;

  const isStale = effectiveProgs.length === 0 || Date.now() - latestSourceSync > 4 * 3600_000;
  if (forceRefresh) {
    try {
      await syncXmltvSources(10);
      sqliteEpg = loadSqliteEpgRows();
      store = loadStore();
      effectiveProgs = sqliteEpg.rows.length > 0 ? sqliteEpg.rows : store.epg_programmes || [];
      if (sqliteEpg.syncedAtMs > 0) latestSourceSync = sqliteEpg.syncedAtMs;
    } catch (e) {
      console.warn("[EPG] Auto-sync fallback to cached EPG:", e);
    }
  } else if (isStale) {
    // Non-blocking background refresh so users get instant EPG response
    void syncXmltvSources(10)
      .then(() => {
        epgMemCache = null;
      })
      .catch((e) => console.warn("[EPG] Background refresh warning:", e));
  }

  // Pre-normalize Live TV streams ONCE instead of O(channels * 19,586)
  const indexedLiveStreams = (store.user_streams || [])
    .filter((s) => s.is_active && s.category === "Live TV")
    .map((s) => ({ s, norm: normalize(s.title) }));

  const byKey = new Map<string, any[]>();
  const extraMeta = new Map<string, { name: string; rawKey: string }>();
  for (const row of effectiveProgs) {
    const key =
      resolveCatalogKey(row.channel_key, row.channel_name) ||
      matchCatalogDef(row.channel_id || "", row.channel_name)?.key;
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(row);
    if (!extraMeta.has(key)) {
      extraMeta.set(key, { name: row.channel_name || key, rawKey: row.raw_channel_key || key });
    }
  }

  const nowMs = Date.now();
  const channels: LiveEpgChannel[] = [];
  const usedKeys = new Set<string>();

  for (const def of EPG_CHANNEL_CATALOG) {
    usedKeys.add(def.key);
    const allForKey = (byKey.get(def.key) || [])
      .slice()
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

    let rawList = allForKey
      .filter((p) => new Date(p.end_at || p.stop_at).getTime() > nowMs - 2 * 3600_000)
      .slice(0, 12);

    if (rawList.length === 0 && allForKey.length > 0) {
      rawList = allForKey.slice(-8);
    }

    if (rawList.length === 0) continue;

    const matched = indexedLiveStreams.find(({ s, norm }) => {
      if (def.category === "local" && s.is_foreign) return false;
      if (/drama|arabi|kurd|world/.test(norm) && def.category === "local" && !def.key.includes("world")) return false;
      return def.streamMatch.some((m) => norm === m || norm.startsWith(`${m} `));
    })?.s;

    channels.push({
      id: def.key,
      name: def.name,
      category: def.category,
      badge: def.badge,
      rank: def.rank,
      streamUrl: matched?.source_url || def.fallbackUrl,
      streamId: matched?.id,
      logoUrl: matched?.logo_url || matched?.poster_url,
      programs: rawList.map((p) => {
        const endIso = p.end_at || p.stop_at;
        return {
          id: p.id,
          title: p.title,
          description: p.description || null,
          category: p.category || null,
          startAt: p.start_at,
          endAt: endIso,
          startTime: formatIstanbulHHMM(p.start_at),
          endTime: formatIstanbulHHMM(endIso),
        };
      }),
    });
  }

  let extraRank = 100;
  for (const [key, list] of byKey.entries()) {
    if (usedKeys.has(key) || list.length === 0) continue;
    const meta = extraMeta.get(key)!;
    const sorted = list.slice().sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
    let rawList = sorted
      .filter((p) => new Date(p.end_at || p.stop_at).getTime() > nowMs - 2 * 3600_000)
      .slice(0, 12);
    if (rawList.length === 0) rawList = sorted.slice(-8);
    if (rawList.length === 0) continue;

    const normName = normalize(meta.name);
    const matched = indexedLiveStreams.find(
      ({ norm }) => norm === normName || (normName.length >= 4 && (norm.startsWith(`${normName} `) || norm.includes(normName))),
    )?.s;
    if (!matched) continue;

    channels.push({
      id: key,
      name: meta.name,
      category: matched.is_foreign ? "foreign" : "local",
      badge: matched.sub_category?.toUpperCase() || "CANLI YAYIN",
      rank: extraRank++,
      streamUrl: matched.source_url,
      streamId: matched.id,
      logoUrl: matched.logo_url || matched.poster_url,
      programs: rawList.map((p) => {
        const endIso = p.end_at || p.stop_at;
        return {
          id: p.id,
          title: p.title,
          description: p.description || null,
          category: p.category || null,
          startAt: p.start_at,
          endAt: endIso,
          startTime: formatIstanbulHHMM(p.start_at),
          endTime: formatIstanbulHHMM(endIso),
        };
      }),
    });
  }

  channels.sort((a, b) => a.rank - b.rank);

  return {
    channels,
    syncedAt: new Date(latestSourceSync || Date.now()).toISOString(),
    timezone: ISTANBUL_TZ,
  };
}

export async function getLiveEpgScheduleData(forceRefresh = false): Promise<EpgSchedulePayload> {
  if (!forceRefresh && epgMemCache && Date.now() - epgMemCache.builtAt < EPG_MEM_CACHE_TTL_MS) {
    return epgMemCache.payload;
  }
  if (!forceRefresh && epgMemCache) {
    if (!epgInflight) {
      epgInflight = buildLiveEpgScheduleData(false)
        .then((payload) => {
          epgMemCache = { payload, builtAt: Date.now() };
          return payload;
        })
        .finally(() => {
          epgInflight = null;
        });
    }
    return epgMemCache.payload;
  }
  if (epgInflight && !forceRefresh) return epgInflight;
  const p = buildLiveEpgScheduleData(forceRefresh)
    .then((payload) => {
      epgMemCache = { payload, builtAt: Date.now() };
      return payload;
    })
    .finally(() => {
      epgInflight = null;
    });
  if (!forceRefresh) epgInflight = p;
  return p;
}
