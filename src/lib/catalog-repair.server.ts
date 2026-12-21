// SERVER-ONLY: Idempotent Startup & Sync Catalog Repair Engine
// - Moves linear .m3u8 live cinema channels from Movies into Live TV (Sinema / Yabancı Sinema)
// - Strips synthetic .svg logo_url/poster_url references across user_streams
// - Repairs TRT 1 and beIN Sports 1 Türk primary & backup URLs
// - Replaces vertical YouTube Shorts (#shorts) in TOD / Netflix / Tabii / BluTV with verified 16:9 horizontal videos
// - Keeps Live TV channels OUT of VOD Education/Belgesel and seeds verified 16:9 YouTube Eğitim & Belgesel VOD items

import fs from "node:fs";
import path from "node:path";
import { loadStore, saveStore } from "../db/native-db.ts";
import { deleteStreamsFromSql, upsertStreamsBatchToSql } from "./cloudsql-sync.server.ts";
import { isStreamPermanentlyDeleted } from "./deleted-blocklist.server.ts";
import { getChannelLogo } from "./turkishChannelLogos.ts";
import { getChannelPool } from "./tgtv-pools.ts";
import { TV_PROGRAM_EPISODES } from "../data/tvProgramEpisodes.ts";
import { EPG_CHANNEL_CATALOG } from "./epg.server.ts";

const LINEAR_CINEMA_RE =
  /(^|\b)([şs]aban\s*tv|omaro\s*klam(\s*tv)?|vizon(\s*(action|komedi|dizi|aile|prime|west|gold|4k))?|anadolu\s*sinema|movie\s*(vizyon|yerli|platin|smart|türk|action|pl[au]s|family|comedy|classic)?|klam\s*tv(\s*2)?|sony\s*(türk|sinema|pembe|channel)|cine\s*\d|filmbox|film\s*screen|tabii\s*tv|tv4\b|bbc\s*first|sinema\s*tv|sine\s*tv|fil\s*tv|d[\s-]*smart\s*sinema|be[iı]n\s*movies|tivibu\s*sinema)(\b|$)/i;

const FOREIGN_CINEMA_RE =
  /(filmbox|film\s*screen|bbc\s*first|cine\s*[16]|movie\s*(action|family|comedy|classic)|sony\s*channel)/i;

const VERIFIED_YOUTUBE_EDUCATION_ITEMS: Array<{
  id: string;
  title: string;
  videoId: string;
  year: number;
  rating: number;
  description: string;
}> = [
  {
    id: "edu-yt-khan-temel-geo",
    title: "Khan Academy Türkçe: Temel Geometri Terimleri",
    videoId: "tbBzijO2L_Q",
    year: 2024,
    rating: 8.9,
    description: "Matematik & Geometri — Doğrular, açılar ve temel geometri kavramları anlatımı.",
  },
  {
    id: "edu-yt-khan-dogal-sayilar",
    title: "Khan Academy Türkçe: Doğal Sayılara Giriş (Matematik)",
    videoId: "W3_RTaVUhvk",
    year: 2024,
    rating: 8.8,
    description: "Matematik & Aritmetik — Temel sayılar, işlem basamakları ve mantıksal temel.",
  },
  {
    id: "edu-yt-khan-turev",
    title: "Khan Academy Türkçe: Türev Anlatım Modülü (Kalkülüs)",
    videoId: "HZ36_c8R0BI",
    year: 2024,
    rating: 9.0,
    description: "Matematik & Kalkülüs — Türev alma mantığı, eğim ve anlık değişim oranı dersi.",
  },
  {
    id: "edu-yt-khan-temel-turev",
    title: "Khan Academy Türkçe: Temel Türev Kuralları",
    videoId: "bC2cXjWel9E",
    year: 2024,
    rating: 8.9,
    description: "Matematik & Kalkülüs — Kuvvet kuralı ve temel türev alma teknikleri.",
  },
  {
    id: "edu-yt-khan-integral",
    title: "Khan Academy Türkçe: İki Katlı İntegraller",
    videoId: "9YAmETcs01M",
    year: 2024,
    rating: 8.9,
    description: "Matematik & Kalkülüs — Çok değişkenli analiz ve iki katlı integral konu anlatımı.",
  },
  {
    id: "edu-yt-khan-organik-kimya",
    title: "Khan Academy Türkçe: Tepkime Mekanizmaları (Organik Kimya)",
    videoId: "eH0SwVigCeU",
    year: 2024,
    rating: 8.8,
    description: "Fizik & Kimya — Organik kimyada tepkime mekanizmaları ve elektron hareketleri.",
  },
  {
    id: "edu-yt-odtu-elektrodinamik",
    title: "ODTÜ Açık Ders: Klasik Elektrodinamik (Fizik)",
    videoId: "hu01Dp_PvCI",
    year: 2024,
    rating: 9.1,
    description: "Fizik & Kimya — ODTÜ Fizik derslerinden klasik elektrodinamik ve Maxwell denklemleri.",
  },
  {
    id: "edu-yt-btk-python-strings",
    title: "Python Programlama Ders 1: Stringler ve Veri Tipleri",
    videoId: "t176iXgG5PI",
    year: 2024,
    rating: 8.8,
    description: "Yazılım & Yapay Zeka — Sıfırdan Python programlama ve metin işleme dersleri.",
  },
  {
    id: "edu-yt-baris-yapay-zeka",
    title: "Yapay Zeka Sistemleri Nasıl Öğreniyor?",
    videoId: "NgAQ6syyMfI",
    year: 2025,
    rating: 8.7,
    description: "Yazılım & Yapay Zeka — Modern yapay zeka modelleri ve teknoloji analizi.",
  },
  {
    id: "edu-yt-evrim-isik-hizi",
    title: "Evrim Ağacı: Işık Hızını Neden Hala Ölçemedik?",
    videoId: "n3nYBLyDHVA",
    year: 2025,
    rating: 9.2,
    description: "Bilim & Uzay — Görelilik teorisi ve tek yönlü ışık hızı fiziği.",
  },
  {
    id: "edu-yt-evrim-riemann",
    title: "Evrim Ağacı: Riemann Hipotezi ve Matematik Dünyası",
    videoId: "SvrbLHFrWQ4",
    year: 2025,
    rating: 9.0,
    description: "Matematik & Bilim — Asal sayıların gizemi ve Riemann hipotezinin önemi.",
  },
  {
    id: "edu-yt-evrim-yesil-yildiz",
    title: "Evrim Ağacı: Astrofizik — Yeşil Yıldız Neden İmkansız?",
    videoId: "c6c0onwx7h4",
    year: 2025,
    rating: 8.9,
    description: "Bilim & Uzay — Yıldız spektrumları, kara cisim ışıması ve optik fizik.",
  },
  {
    id: "edu-yt-tubitak-plastik",
    title: "TÜBİTAK Bilim Genç: Çevre Bilimi ve Ekoloji",
    videoId: "OF5ea-q28o4",
    year: 2024,
    rating: 8.5,
    description: "Bilim & Uzay — 21. yüzyıl çevre sorunları, mikroplastikler ve bilimsel çözümler.",
  },
  {
    id: "edu-yt-eba-tyt-mat",
    title: "TRT EBA Akademi: TYT Matematik Soru Çözümleri",
    videoId: "EzrW6VHmgVE",
    year: 2024,
    rating: 8.8,
    description: "Matematik & Geometri — Üniversite hazırlık TYT matematik kapsamlı soru çözümleri.",
  },
  {
    id: "edu-yt-tarih-osmanli",
    title: "Osmanlı İmparatorluğu Tarihi: Kuruluşundan Yıkılışına",
    videoId: "czIS3zSrRao",
    year: 2024,
    rating: 8.7,
    description: "Tarih & Kültür — Kronolojik Osmanlı tarihi ve medeniyet dönüm noktaları.",
  },
  {
    id: "edu-yt-ingilizce-baslangic",
    title: "Sıfırdan İngilizce Dil Eğitimi: Ders 1",
    videoId: "2i5SUFDozgg",
    year: 2024,
    rating: 8.6,
    description: "İngilizce & Dil — Temel gramer, telaffuz ve günlük konuşma kalıpları.",
  },
];

const VERIFIED_YOUTUBE_DOCUMENTARY_ITEMS: Array<{
  id: string;
  title: string;
  videoId: string;
  year: number;
  rating: number;
  isForeign: boolean;
  description: string;
}> = [
  {
    id: "doc-yt-gobeklitepe",
    title: "Tarihin Sıfır Noktası: Göbeklitepe",
    videoId: "4mdM2xA65CU",
    year: 2024,
    rating: 9.1,
    isForeign: false,
    description: "Tarih & Bilim — İnsanlık tarihini değiştiren Şanlıurfa Göbeklitepe keşif belgeseli.",
  },
  {
    id: "doc-yt-miryokefalon",
    title: "Savaşın Efsaneleri: Miryokefalon Savaşı (TRT Belgesel)",
    videoId: "Si9CKF_p80s",
    year: 2024,
    rating: 8.9,
    isForeign: false,
    description: "TRT Belgesel & Kuşaklar — Anadolu'nun kapılarını kesin olarak açan tarihi mücadele.",
  },
  {
    id: "doc-yt-tomris-hatun",
    title: "Savaşın Efsaneleri: Tomris Hatun (TRT Belgesel)",
    videoId: "ej51b_Dvx5Q",
    year: 2024,
    rating: 8.8,
    isForeign: false,
    description: "TRT Belgesel & Kuşaklar — Bozkırın ilk kadın hükümdarlarından Tomris Hatun belgeseli.",
  },
  {
    id: "doc-yt-selahaddin-eyyubi",
    title: "Savaşın Efsaneleri: Selahaddin Eyyubi (TRT Belgesel)",
    videoId: "CsGpRU40PNw",
    year: 2024,
    rating: 9.0,
    isForeign: false,
    description: "TRT Belgesel & Kuşaklar — Kudüs fatihi Selahaddin Eyyubi ve Hıttin Savaşı belgeseli.",
  },
  {
    id: "doc-yt-turlerin-izinde",
    title: "Türlerin İzinde: Doğa Belgeseli (TRT Belgesel)",
    videoId: "H6xWot79kKs",
    year: 2024,
    rating: 8.8,
    isForeign: false,
    description: "Doğa & Vahşi Yaşam — Yaban hayatı ve nesli korunan türlerin izinde saha belgeseli.",
  },
  {
    id: "doc-yt-benim-sakin-dunyam",
    title: "Benim Sakin Dünyam: Doğa ve Yaşam (TRT Belgesel)",
    videoId: "-n3aQSsSK6c",
    year: 2024,
    rating: 8.7,
    isForeign: false,
    description: "Türk Belgeselleri — Doğayla iç içe sürdürülebilir yaşam hikayeleri.",
  },
  {
    id: "doc-yt-insan-eli",
    title: "İnsan Eli: Zanaat ve Medeniyet (TRT Belgesel)",
    videoId: "kVzX5sq9y4M",
    year: 2024,
    rating: 8.6,
    isForeign: false,
    description: "TRT Belgesel & Kuşaklar — Yüzyıllardır yaşayan el sanatları ve Anadolu ustaları.",
  },
  {
    id: "doc-yt-ailenin-yeni-uyesi",
    title: "Ailenin Yeni Üyesi: Nepal (TRT Belgesel)",
    videoId: "Mjcc8azyB1A",
    year: 2024,
    rating: 8.9,
    isForeign: false,
    description: "TRT Belgesel & Kuşaklar — Himalayalar'ın eteğindeki yerel aile yaşamına yolculuk.",
  },
  {
    id: "doc-yt-dunya-olusum",
    title: "Dünya: Bir Gezegenin Oluşumu (Türkçe Belgesel)",
    videoId: "EyAYnfC8FB8",
    year: 2024,
    rating: 9.1,
    isForeign: true,
    description: "Yabancı Belgeseller — Milyarlarca yıllık jeolojik tarih ve gezegenimizin doğuşu.",
  },
  {
    id: "doc-yt-bbc-nasil-insa",
    title: "Nasıl İnşa Edildi? (BBC Earth Türkçe Dublaj)",
    videoId: "Anf17ERd_tc",
    year: 2024,
    rating: 8.9,
    isForeign: true,
    description: "Yabancı Belgeseller — Mühendislik harikaları ve dev yapıların inşa belgeseli.",
  },
  {
    id: "doc-yt-bbc-firtinalar",
    title: "Ölümcül Fırtınalar & Kasırgalar (BBC Earth Türkçe Dublaj)",
    videoId: "5Wu8GYx6Xdk",
    year: 2024,
    rating: 8.8,
    isForeign: true,
    description: "Doğa & Vahşi Yaşam — Atmosfer olayları ve doğanın en güçlü fırtınaları.",
  },
  {
    id: "edu-yt-trt2-likya",
    title: "TRT 2 Kültür: Anadolu Arkeolojisi ve Likya",
    videoId: "krkUkXthDGM",
    year: 2024,
    rating: 8.9,
    isForeign: false,
    description: "Tarih & Bilim — Antik Likya uygarlığı, yazıtlar ve Anadolu arkeoloji belgeseli.",
  },
];

const DOC_MOVED_FROM_EDU_IDS = new Set([
  "edu-film-isik-zaman",
  "edu-film-beyin-algi",
  "edu-film-nikola-tesla",
  "edu-film-osman-bey",
  "edu-film-malazgirt",
  "edu-film-dunya-denge",
  "edu-film-anadolu-arkeoloji",
  "edu-yt-trt2-likya",
]);

const SERIES_VIDEO_REPAIRS: Record<string, string> = {
  "series-tod-sarmasik-zamani": "https://www.youtube.com/watch?v=pTM9xwJ7vn4",
  "series-tod-zehirli-sarmasik": "https://www.youtube.com/watch?v=Q9qgGzgJ2po",
  "series-tabii-sebeke": "https://www.youtube.com/watch?v=wrz-bCqBYfQ",
  "series-blutv-deneme-cekimi": "https://www.youtube.com/watch?v=QRJ98J69a64",
};

export async function normalizeCatalogAndRepairs(syncSql = false): Promise<{
  movedLiveCinema: number;
  strippedSvg: number;
  repairedChannels: number;
}> {
  const store = loadStore(true);
  if (!Array.isArray(store.user_streams)) store.user_streams = [];
  if (!Array.isArray(store.home_rows)) store.home_rows = [];

  let changed = false;
  let movedLiveCinema = 0;
  let strippedSvg = 0;
  let repairedChannels = 0;
  const touched: any[] = [];
  const retiredIds: string[] = [];
  const now = new Date().toISOString();

  // 1. Ensure "Yeni Eklenen İçerikler" home row exists and strictly includes ONLY Series & Movies
  const recentRow = store.home_rows.find((r: any) => r && r.id === "row-recent-m3u");
  if (!recentRow) {
    store.home_rows.splice(1, 0, {
      id: "row-recent-m3u",
      title: "Yeni Eklenen İçerikler",
      kind: "row",
      mode: "rule",
      display: "poster",
      rule: { categories: ["Series", "Movies"], sort: "newest" },
      max_items: 40,
      position: 1,
      enabled: true,
    });
    changed = true;
  } else {
    const rRule = recentRow.rule || {};
    const cats = Array.isArray(rRule.categories) ? rRule.categories : [];
    const hasOnlyVod =
      cats.length === 2 && cats.includes("Series") && cats.includes("Movies") && !rRule.category;
    if (!hasOnlyVod || rRule.sort !== "newest") {
      recentRow.rule = { categories: ["Series", "Movies"], sort: "newest" };
      recentRow.display = "poster";
      recentRow.updated_at = now;
      changed = true;
    }
  }

  for (const s of store.user_streams) {
    if (!s || s.deleted_at) continue;
    let streamChanged = false;

    // 2. Strip external or placeholder .svg URLs only (preserve genuine local /assets/channel-logos/*.svg badges)
    const isUnsafeSvg = (val: unknown) => {
      if (typeof val !== "string" || !/\.svg(\?|$)/i.test(val)) return false;
      if (/radyo-d\.svg|world-radio\.svg/i.test(val)) return true;
      return !val.trim().startsWith("/assets/channel-logos/");
    };
    if (isUnsafeSvg(s.logo_url)) {
      s.logo_url = null;
      strippedSvg++;
      streamChanged = true;
    }
    if (isUnsafeSvg(s.poster_url)) {
      s.poster_url = null;
      strippedSvg++;
      streamChanged = true;
    }

    // 3. Move linear .m3u8 live cinema & linear series channels out of Movies/Series -> Live TV (skip manual_lock)
    const url = String(s.source_url || "").toLowerCase();
    const title = String(s.title || "");
    const isHlsOrRawLive = /\.m3u8(\?|$)/i.test(url) || /:\d{2,5}\/stream\//i.test(url);
    const isCuratedVodId = typeof s.id === "string" && (s.id.startsWith("tr-dizi-") || s.id.startsWith("series-"));
    if (
      !s.manual_lock &&
      (s.category === "Movies" || s.category === "Series") &&
      (isHlsOrRawLive || LINEAR_CINEMA_RE.test(title)) &&
      !isCuratedVodId &&
      !/youtube\.com|youtu\.be|\.mp4(\?|$)/i.test(url)
    ) {
      const isForeign = Boolean(s.is_foreign) || FOREIGN_CINEMA_RE.test(title);
      const isLinearCinema = LINEAR_CINEMA_RE.test(title) || s.category === "Movies";
      const subCat = isLinearCinema ? (isForeign ? "Yabancı Sinema" : "Sinema") : isForeign ? "Yabancı TV" : "Ulusal";
      s.category = "Live TV";
      s.sub_category = subCat;
      s.channel_group = subCat;
      s.stream_type = "HLS";
      s.is_foreign = isForeign;
      s.updated_at = now;
      movedLiveCinema++;
      streamChanged = true;
    }

    // 4. Restore & repair TRT 1 (1440p) and standard TRT 1 channels to verified 200 OK 1080p stream
    if (s.id === "tr-ver-1796509315647-lal972") {
      const trtPrimary = "https://trt.daioncdn.net/trt-1/master.m3u8?app=web";
      const trtBackups = [
        "https://trt.daioncdn.net/trt-1/master_720.m3u8?app=clean",
        "https://tv-trt1.medya.trt.com.tr/master_720.m3u8",
        "https://tv-trt1.medya.trt.com.tr/master.m3u8",
      ];
      if (
        s.source_url !== trtPrimary ||
        s.is_active === false ||
        s.status !== "active" ||
        s.quarantine_reason ||
        !Array.isArray(s.backup_urls) ||
        s.backup_urls.length === 0
      ) {
        s.source_url = trtPrimary;
        s.backup_urls = trtBackups;
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.last_error = null;
        s.sub_category = "Ulusal";
        s.channel_group = "Ulusal";
        s.country = "Türkiye";
        s.is_foreign = false;
        s.manual_lock = true;
        s.sort_order = 0;
        s.updated_at = now;
        repairedChannels++;
        streamChanged = true;
      }
    } else if (
      s.id === "2727e473-5107-440b-bc8f-2c63e26c522b" ||
      (/^trt\s*1$/i.test(title.trim()) &&
        s.category === "Live TV" &&
        !s.is_foreign &&
        s.source_url !== "https://trt.daioncdn.net/trt-1/master.m3u8?app=web")
    ) {
      if (
        s.source_url !== "https://trt.daioncdn.net/trt-1/master.m3u8?app=web" ||
        s.is_active === false ||
        !Array.isArray(s.backup_urls) ||
        s.backup_urls.length === 0
      ) {
        s.source_url = "https://trt.daioncdn.net/trt-1/master.m3u8?app=web";
        s.backup_urls = [
          "https://trt.daioncdn.net/trt-1/master_720.m3u8?app=clean",
          "https://tv-trt1.medya.trt.com.tr/master_720.m3u8",
          "https://tv-trt1.medya.trt.com.tr/master.m3u8",
        ];
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.last_error = null;
        s.sub_category = "Ulusal";
        s.channel_group = "Ulusal";
        s.country = "Türkiye";
        s.is_foreign = false;
        s.sort_order = 0;
        s.updated_at = now;
        repairedChannels++;
        streamChanged = true;
      }
    }

    // 4a. Repair confirmed broken primary URLs for Turkish channels with verified 200 OK sources
    const verifiedStreamFixes: Array<{
      match: boolean;
      primary: string;
      backups?: string[];
      subCategory?: string;
    }> = [
      {
        match:
          s.id === "tr-ver-1796509312679-f0tbgl" ||
          (/^bloomberg\s*ht$/i.test(title.trim()) && /193\.123\.61\.120/i.test(url)),
        primary: "https://ciner.daioncdn.net/bloomberght/bloomberght.m3u8?app=web",
        backups: ["https://tv.ensonhaber.com/bloomberght/bloomberght.m3u8"],
        subCategory: "Haber",
      },
      {
        match:
          s.id === "2c319894-f389-4a6a-95bb-d43551f8d519" ||
          (/^tv\s*8\.5\b/i.test(title.trim()) && /tv8bucuk_1080p\.m3u8/i.test(url)),
        primary: "https://rkhubpaomb.turknet.ercdn.net/fwjkgpasof/tv8bucuk/tv8bucuk.m3u8",
        subCategory: "Spor",
      },
      {
        match:
          s.id === "tr-ver-1796509316212-zmwprc" ||
          (/^now\b/i.test(title.trim()) && /nowtv_720p\.m3u8/i.test(url)),
        primary: "https://uycyyuuzyh.turknet.ercdn.net/nphindgytw/nowtv/nowtv.m3u8",
        subCategory: "Ulusal",
      },
      {
        match:
          s.id === "tr-ver-1796509311233-8tco2o" ||
          (/^atv\b/i.test(title.trim()) && /atv_1080p\.m3u8/i.test(url)),
        primary: "https://rnttwmjcin.turknet.ercdn.net/lcpmvefbyo/atv/atv.m3u8",
        subCategory: "Ulusal",
      },
      {
        match:
          s.id === "85cac016-d52e-4034-b2fe-9b4011d66c97" ||
          s.id === "e98ad898-f7ac-4d93-8810-3b004fdca221" ||
          /turkmedya-live\.ercdn\.net\/tv360/i.test(url),
        primary: "https://tv.ensonhaber.com/tv360/tv360.m3u8",
        subCategory: "Ulusal",
      },
      {
        match:
          s.id === "84d683aa-22be-415f-a876-92b9e645bbe1" ||
          s.id === "8617f9ab-01e6-4f2c-add7-3aec9dbbd621" ||
          /turkmedya-live\.ercdn\.net\/tv24/i.test(url),
        primary: "https://tv.ensonhaber.com/tv24/tv24.m3u8",
        subCategory: "Haber",
      },
      {
        match:
          s.id === "362716d1-91f5-4c1e-9bbb-5af252b20d4b" ||
          /api-tv3\.yayin\.com\.tr\/alanyatv/i.test(url),
        primary: "https://cdn-alanyatv.yayin.com.tr/alanyatv/alanyatv/playlist.m3u8",
      },
      {
        match:
          s.id === "966dcd9b-2ab5-407c-a7f0-a749358a7039" ||
          /erzurumwebtv\/iptvdelisi\.m3u8/i.test(url),
        primary: "http://win29.yayin.com.tr/erzurumwebtv/erzurumwebtv/playlist.m3u8",
      },
    ];
    for (const fix of verifiedStreamFixes) {
      if (!fix.match || s.manual_lock) continue;
      if (s.source_url !== fix.primary || s.is_active === false || s.status !== "active") {
        s.source_url = fix.primary;
        if (fix.backups) s.backup_urls = fix.backups;
        if (fix.subCategory) {
          s.sub_category = fix.subCategory;
          s.channel_group = fix.subCategory;
        }
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.last_error = null;
        s.country = "Türkiye";
        s.is_foreign = false;
        s.updated_at = now;
        repairedChannels++;
        streamChanged = true;
      }
      break;
    }

    // 4b. Never keep working streams quarantined solely because of lower resolution (e.g., Anadolu Sinema 478p)
    if (
      typeof s.quarantine_reason === "string" &&
      s.quarantine_reason.startsWith("low_quality")
    ) {
      s.is_active = true;
      s.status = "active";
      s.quarantine_reason = null;
      s.failure_count = 0;
      s.last_error = null;
      s.updated_at = now;
      repairedChannels++;
      streamChanged = true;
    }

    // 4c. Fill missing subcategories & verified local/cinema logos on unlocked Turkish Live TV channels
    if (!s.manual_lock && s.category === "Live TV" && !s.is_foreign) {
      if (!s.sub_category && /^360\b/i.test(title.trim())) {
        s.sub_category = "Ulusal";
        s.channel_group = "Ulusal";
        s.country = "Türkiye";
        streamChanged = true;
      } else if (!s.sub_category && /^24\b/i.test(title.trim())) {
        s.sub_category = "Haber";
        s.channel_group = "Haber";
        s.country = "Türkiye";
        streamChanged = true;
      } else if (LINEAR_CINEMA_RE.test(title) && s.sub_category !== "Sinema" && s.sub_category !== "Yabancı Sinema") {
        const subCat = FOREIGN_CINEMA_RE.test(title) ? "Yabancı Sinema" : "Sinema";
        s.sub_category = subCat;
        s.channel_group = subCat;
        s.country = FOREIGN_CINEMA_RE.test(title) ? s.country : "Türkiye";
        streamChanged = true;
      }

      const verifiedLogo = getChannelLogo(title, s.logo_url || s.poster_url, false);
      if (
        verifiedLogo &&
        ((!s.logo_url && !s.poster_url) || (verifiedLogo.startsWith("/assets/aistudio/") && s.logo_url !== verifiedLogo))
      ) {
        s.logo_url = verifiedLogo;
        s.poster_url = verifiedLogo;
        s.updated_at = now;
        streamChanged = true;
      }
    }

    // 5. Repair beIN Sports 1 Türk broken Cloudflare worker URL -> Amagi + Turkish sports backups
    if (
      s.id === "tr-live-bein-sports-1" ||
      (/bein\s*sports?\s*1\s*(t[üu]rk|hd)?/i.test(title) && /yaskar661\.workers\.dev/i.test(url))
    ) {
      if (
        s.source_url !== "https://bein-xtra-bein.amagi.tv/playlist.m3u8" ||
        s.is_active === false ||
        !Array.isArray(s.backup_urls) ||
        s.backup_urls.length === 0
      ) {
        s.source_url = "https://bein-xtra-bein.amagi.tv/playlist.m3u8";
        s.backup_urls = [
          "https://trt.daioncdn.net/trtspor/master.m3u8?app=web&platform=trtspor",
          "https://ciner.daioncdn.net/ht-spor/ht-spor.m3u8?app=web",
          "https://rnttwmjcin.turknet.ercdn.net/lcpmvefbyo/aspor/aspor.m3u8",
        ];
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.sub_category = "Spor";
        s.channel_group = "Spor";
        s.country = "Türkiye";
        s.is_foreign = false;
        s.updated_at = now;
        repairedChannels++;
        streamChanged = true;
      }
    }

    // 6. Replace vertical YouTube Shorts URLs in Series platforms with verified 16:9 horizontal full episodes/trailers
    if (s.id && SERIES_VIDEO_REPAIRS[s.id]) {
      const targetUrl = SERIES_VIDEO_REPAIRS[s.id];
      if (s.source_url !== targetUrl || s.is_active === false || s.quarantine_reason) {
        s.source_url = targetUrl;
        s.is_active = true;
        s.status = "active";
        s.quarantine_reason = null;
        s.failure_count = 0;
        s.last_error = null;
        s.updated_at = now;
        repairedChannels++;
        streamChanged = true;
      }
    }

    // Retire obsolete #shorts stub (replaced by series-tod-zamanin-kapilari) instead of leaving it stuck in Quarantine
    if (s.id === "series-tod-ask-kumardir" && !s.manual_lock) {
      retiredIds.push(s.id);
      continue;
    }

    // 7. Retire legacy fake Live TV education stubs (tr-edu-*) replaced by edu-yt-* YouTube VOD lessons
    if (!s.manual_lock && typeof s.id === "string" && s.id.startsWith("tr-edu-") && s.category === "Live TV") {
      retiredIds.push(s.id);
      continue;
    }

    // 7b. Move TRT Belgesel / TRT 2 documentary items out of Eğitim into Belgesel (skip manual_lock)
    const eduHay = `${title} ${String(s.description || "")}`.toLowerCase();
    const isActuallyDocInEdu =
      !s.manual_lock &&
      ((s.id && DOC_MOVED_FROM_EDU_IDS.has(s.id)) ||
        ((s.sub_category === "Eğitim" || s.channel_group === "Eğitim") &&
          s.category !== "Live TV" &&
          /\b(trt\s*belgesel|belgesel|bbc\s*earth|national\s*geographic|documentary|trt\s*2)\b/i.test(eduHay)));
    if (isActuallyDocInEdu) {
      if (s.sub_category !== "Belgesel" || s.channel_group !== "Belgesel") {
        s.sub_category = "Belgesel";
        s.channel_group = "Belgesel";
        s.updated_at = now;
        repairedChannels++;
        streamChanged = true;
      }
    }

    if (streamChanged) {
      touched.push(s);
      changed = true;
    }
  }

  if (retiredIds.length > 0) {
    const retiredSet = new Set(retiredIds);
    store.user_streams = store.user_streams.filter((x: any) => !x || !retiredSet.has(x.id));
    if (Array.isArray(store.home_row_items)) {
      store.home_row_items = store.home_row_items.filter((x: any) => !x || !retiredSet.has(x.stream_id));
    }
    repairedChannels += retiredIds.length;
    changed = true;
  }

  // 8. Ensure TOD Original "Zamanın Kapıları" horizontal 16:9 full first episode exists (unless permanently deleted)
  const todZamanIdx = store.user_streams.findIndex((x: any) => x && x.id === "series-tod-zamanin-kapilari");
  const todZamanRecord = {
    id: "series-tod-zamanin-kapilari",
    title: "Zamanın Kapıları",
    category: "Series",
    sub_category: "TOD",
    channel_group: "TOD",
    source_url: "https://www.youtube.com/watch?v=spsAEOlWu9c",
    poster_url: "/assets/posters/series-tod-zamanin-kapilari.jpg",
    backdrop_url: "/assets/posters/series-tod-zamanin-kapilari.jpg",
    description: "TOD Orijinal Dizisi — Birkan Sokullu ve Esra Bilgiç ile Zamanın Kapıları 1. Bölüm.",
    stream_type: "MP4",
    country: "Türkiye",
    is_foreign: false,
    release_year: 2024,
    imdb_rating: 8.1,
    is_active: true,
    status: "active",
    quarantine_reason: null,
    failure_count: 0,
    last_error: null,
    published_at: now,
    updated_at: now,
  };
  if (todZamanIdx < 0) {
    if (
      !isStreamPermanentlyDeleted({
        id: todZamanRecord.id,
        title: todZamanRecord.title,
        source_url: todZamanRecord.source_url,
        category: todZamanRecord.category,
      })
    ) {
      store.user_streams.push(todZamanRecord);
      touched.push(todZamanRecord);
      repairedChannels++;
      changed = true;
    }
  } else {
    const existing = store.user_streams[todZamanIdx];
    if (
      !existing.deleted_at &&
      (existing.source_url !== todZamanRecord.source_url ||
        existing.poster_url !== todZamanRecord.poster_url ||
        existing.is_active === false ||
        existing.quarantine_reason)
    ) {
      store.user_streams[todZamanIdx] = { ...existing, ...todZamanRecord };
      touched.push(store.user_streams[todZamanIdx]);
      repairedChannels++;
      changed = true;
    }
  }

  // 9. Upsert verified 16:9 YouTube Education VOD items
  for (const edu of VERIFIED_YOUTUBE_EDUCATION_ITEMS) {
    const targetUrl = `https://www.youtube.com/watch?v=${edu.videoId}`;
    const targetPoster = `/assets/posters/${edu.id}.jpg`;
    const idx = store.user_streams.findIndex((x: any) => x && x.id === edu.id);
    if (idx < 0) {
      if (isStreamPermanentlyDeleted({ id: edu.id, title: edu.title, source_url: targetUrl, category: "Movies" })) {
        continue;
      }
      const rec = {
        id: edu.id,
        title: edu.title,
        category: "Movies",
        sub_category: "Eğitim",
        channel_group: "Eğitim",
        source_url: targetUrl,
        poster_url: targetPoster,
        backdrop_url: targetPoster,
        description: edu.description,
        stream_type: "MP4",
        country: "Türkiye",
        is_foreign: false,
        release_year: edu.year,
        imdb_rating: edu.rating,
        is_active: true,
        status: "active",
        quarantine_reason: null,
        failure_count: 0,
        last_error: null,
        published_at: now,
        updated_at: now,
      };
      store.user_streams.push(rec);
      touched.push(rec);
      changed = true;
    } else {
      const cur = store.user_streams[idx];
      if (
        !cur.deleted_at &&
        (cur.category !== "Movies" ||
          cur.sub_category !== "Eğitim" ||
          cur.source_url !== targetUrl ||
          cur.poster_url !== targetPoster ||
          cur.is_active === false ||
          cur.quarantine_reason)
      ) {
        cur.category = "Movies";
        cur.sub_category = "Eğitim";
        cur.channel_group = "Eğitim";
        cur.source_url = targetUrl;
        cur.poster_url = targetPoster;
        cur.backdrop_url = targetPoster;
        cur.is_active = true;
        cur.status = "active";
        cur.quarantine_reason = null;
        cur.failure_count = 0;
        cur.last_error = null;
        cur.updated_at = now;
        touched.push(cur);
        changed = true;
      }
    }
  }

  // 10. Upsert verified 16:9 YouTube Documentary VOD items (no Live TV!)
  for (const doc of VERIFIED_YOUTUBE_DOCUMENTARY_ITEMS) {
    const targetUrl = `https://www.youtube.com/watch?v=${doc.videoId}`;
    const targetPoster = `/assets/posters/${doc.id}.jpg`;
    const subCat = doc.isForeign ? "Yabancı Belgesel" : "Belgesel";
    const idx = store.user_streams.findIndex((x: any) => x && x.id === doc.id);
    if (idx < 0) {
      if (isStreamPermanentlyDeleted({ id: doc.id, title: doc.title, source_url: targetUrl, category: "Movies" })) {
        continue;
      }
      const rec = {
        id: doc.id,
        title: doc.title,
        category: "Movies",
        sub_category: subCat,
        channel_group: subCat,
        source_url: targetUrl,
        poster_url: targetPoster,
        backdrop_url: targetPoster,
        description: doc.description,
        stream_type: "MP4",
        country: doc.isForeign ? "Dünya" : "Türkiye",
        is_foreign: doc.isForeign,
        release_year: doc.year,
        imdb_rating: doc.rating,
        is_active: true,
        status: "active",
        quarantine_reason: null,
        failure_count: 0,
        last_error: null,
        published_at: now,
        updated_at: now,
      };
      store.user_streams.push(rec);
      touched.push(rec);
      changed = true;
    } else {
      const cur = store.user_streams[idx];
      if (
        !cur.deleted_at &&
        (cur.category !== "Movies" ||
          cur.sub_category !== subCat ||
          cur.source_url !== targetUrl ||
          cur.poster_url !== targetPoster ||
          cur.is_active === false ||
          cur.quarantine_reason)
      ) {
        cur.category = "Movies";
        cur.sub_category = subCat;
        cur.channel_group = subCat;
        cur.source_url = targetUrl;
        cur.poster_url = targetPoster;
        cur.backdrop_url = targetPoster;
        cur.is_active = true;
        cur.status = "active";
        cur.quarantine_reason = null;
        cur.failure_count = 0;
        cur.last_error = null;
        cur.updated_at = now;
        touched.push(cur);
        changed = true;
      }
    }
  }

  // 11. Remove any stale documentary items from tgtv-egitim schedule
  if (Array.isArray(store.tg_tv_schedule)) {
    const prevLen = store.tg_tv_schedule.length;
    store.tg_tv_schedule = store.tg_tv_schedule.filter(
      (p: any) =>
        !(
          p?.channel_id === "tgtv-egitim" &&
          (/belgesel/i.test(`${p.title || ""} ${p.description || ""}`) || /4dB45RrbqXY/i.test(p.stream_url || ""))
        ),
    );
    if (store.tg_tv_schedule.length !== prevLen) changed = true;
  }

  // 12. Restore curated full Movies (Classic Foreign MP4, Modern Yerli Sinema, Yeşilçam Classics) if missing or falsely blocked
  const moviePools = [
    ...getChannelPool("tgtv-sinema").map((m, i) => ({
      ...m,
      id: `movie-classic-${m.poster_url.split("/").pop()?.replace(/\.[a-z0-9]+$/i, "") || i}`,
      subCategory: "Klasik Yabancı",
      country: "ABD",
      isForeign: true,
      year: 1940 + i,
      rating: 8.1,
    })),
    ...getChannelPool("tgtv-sinema2").map((m, i) => ({
      ...m,
      id: `movie-yerli-${m.poster_url.split("/").pop()?.replace(/\.[a-z0-9]+$/i, "") || i}`,
      subCategory: "Yerli Sinema",
      country: "Türkiye",
      isForeign: false,
      year: 2005 + (i % 15),
      rating: 8.4,
    })),
    ...getChannelPool("tgtv-yesilcam").map((m, i) => ({
      ...m,
      id: `movie-yesilcam-${m.poster_url.split("/").pop()?.replace(/\.[a-z0-9]+$/i, "") || i}`,
      subCategory: "Yeşilçam Klasikleri",
      country: "Türkiye",
      isForeign: false,
      year: 1975 + i,
      rating: 8.9,
    })),
  ];

  for (const m of moviePools) {
    if (!m.stream_url) continue;
    const cleanTitle = m.title.replace(/^Yeşilçam Klasikleri:\s*/i, "").trim();
    const existing = store.user_streams.find(
      (x: any) =>
        x &&
        !x.deleted_at &&
        (x.id === m.id ||
          (x.category === "Movies" &&
            (x.poster_url === m.poster_url || String(x.title || "").toLowerCase() === cleanTitle.toLowerCase()))),
    );
    if (!existing) {
      if (isStreamPermanentlyDeleted({ id: m.id, title: cleanTitle, source_url: m.stream_url, category: "Movies" })) {
        continue;
      }
      const rec = {
        id: m.id,
        title: cleanTitle,
        category: "Movies",
        sub_category: m.subCategory,
        channel_group: m.subCategory,
        source_url: m.stream_url,
        poster_url: m.poster_url,
        backdrop_url: m.poster_url,
        description: m.description,
        stream_type: "MP4",
        country: m.country,
        is_foreign: m.isForeign,
        release_year: m.year,
        imdb_rating: m.rating,
        is_active: true,
        status: "active",
        quarantine_reason: null,
        failure_count: 0,
        last_error: null,
        published_at: now,
        updated_at: now,
      };
      store.user_streams.push(rec);
      touched.push(rec);
      repairedChannels++;
      changed = true;
    } else if (!existing.manual_lock && (existing.is_active === false || existing.quarantine_reason === "youtube_embed_blocked")) {
      existing.is_active = true;
      existing.status = "active";
      existing.quarantine_reason = null;
      existing.failure_count = 0;
      existing.last_error = null;
      existing.updated_at = now;
      touched.push(existing);
      repairedChannels++;
      changed = true;
    }
  }

  // 13. Restore curated Turkish Series catalog from src/data/seriesEpisodesFull.json (62+ series)
  try {
    const fullEpisodesPath = path.resolve(process.cwd(), "src/data/seriesEpisodesFull.json");
    if (fs.existsSync(fullEpisodesPath)) {
      const fullEpisodes = JSON.parse(fs.readFileSync(fullEpisodesPath, "utf-8")) as Record<
        string,
        Array<{ n: number; v: string; t: string; m: number }>
      >;
      const SERIES_SUBCAT_BY_ID: Record<string, { title: string; sub: string; year: number }> = {
        "tr-dizi-arka-sokaklar": { title: "Arka Sokaklar", sub: "Kanal D", year: 2006 },
        "tr-dizi-yargi": { title: "Yargı", sub: "Kanal D", year: 2021 },
        "tr-dizi-inci-taneleri": { title: "İnci Taneleri", sub: "Kanal D", year: 2024 },
        "series-kuzey-guney": { title: "Kuzey Güney", sub: "Kanal D", year: 2011 },
        "tr-dizi-vatanim-sensin": { title: "Vatanım Sensin", sub: "Kanal D", year: 2016 },
        "tr-dizi-oyle-bir-gecer-zaman-ki": { title: "Öyle Bir Geçer Zaman Ki", sub: "Kanal D", year: 2010 },
        "tr-dizi-hekimoglu": { title: "Hekimoğlu", sub: "Kanal D", year: 2019 },
        "tr-dizi-gunesin-kizlari": { title: "Güneşin Kızları", sub: "Kanal D", year: 2015 },
        "tr-dizi-afili-ask": { title: "Afili Aşk", sub: "Kanal D", year: 2019 },
        "tr-dizi-esref-ruya": { title: "Eşref Rüya", sub: "Kanal D", year: 2025 },
        "tr-dizi-annem-ankara": { title: "Annem Ankara", sub: "Kanal D", year: 2024 },
        "tr-dizi-uzak-sehir": { title: "Uzak Şehir", sub: "Kanal D", year: 2024 },
        "tr-dizi-kizilcik-serbeti": { title: "Kızılcık Şerbeti", sub: "Show TV", year: 2022 },
        "tr-dizi-icerde": { title: "İçerde", sub: "Show TV", year: 2016 },
        "tr-dizi-cukur": { title: "Çukur", sub: "Show TV", year: 2017 },
        "tr-dizi-deha": { title: "Deha", sub: "Show TV", year: 2024 },
        "tr-dizi-sandik-kokusu": { title: "Sandık Kokusu", sub: "Show TV", year: 2023 },
        "tr-dizi-aile": { title: "Aile", sub: "Show TV", year: 2023 },
        "tr-dizi-ramo": { title: "Ramo", sub: "Show TV", year: 2020 },
        "tr-dizi-siyah-kalp": { title: "Siyah Kalp", sub: "Show TV", year: 2024 },
        "tr-dizi-yali-capkini": { title: "Yalı Çapkını", sub: "Star TV", year: 2022 },
        "tr-dizi-kiralik-ask": { title: "Kiralık Aşk", sub: "Star TV", year: 2015 },
        "tr-dizi-sana-soz": { title: "Sana Söz", sub: "Star TV", year: 2021 },
        "tr-dizi-sefirin-kizi": { title: "Sefirin Kızı", sub: "Star TV", year: 2019 },
        "tr-dizi-medcezir": { title: "Medcezir", sub: "Star TV", year: 2013 },
        "tr-dizi-istanbullu-gelin": { title: "İstanbullu Gelin", sub: "Star TV", year: 2017 },
        "tr-dizi-fazilet-hanim": { title: "Fazilet Hanım ve Kızları", sub: "Star TV", year: 2017 },
        "tr-dizi-ada-masali": { title: "Ada Masalı", sub: "Star TV", year: 2021 },
        "tr-dizi-kral-kaybederse": { title: "Kral Kaybederse", sub: "Star TV", year: 2025 },
        "tr-dizi-sahipsizler": { title: "Sahipsizler", sub: "Star TV", year: 2024 },
        "tr-dizi-kurulus-osman": { title: "Kuruluş Osman", sub: "ATV", year: 2019 },
        "tr-dizi-edho": { title: "Eşkıya Dünyaya Hükümdar Olmaz", sub: "ATV", year: 2015 },
        "tr-dizi-kardeslerim": { title: "Kardeşlerim", sub: "ATV", year: 2021 },
        "series-bir-zamanlar-cukurova": { title: "Bir Zamanlar Çukurova", sub: "ATV", year: 2018 },
        "tr-dizi-bir-gece-masali": { title: "Bir Gece Masalı", sub: "ATV", year: 2024 },
        "tr-dizi-hercai": { title: "Hercai", sub: "ATV", year: 2019 },
        "tr-dizi-destan": { title: "Destan", sub: "ATV", year: 2021 },
        "tr-dizi-marasli": { title: "Maraşlı", sub: "ATV", year: 2021 },
        "tr-dizi-ates-kuslari": { title: "Ateş Kuşları", sub: "ATV", year: 2023 },
        "tr-dizi-can-borcu": { title: "Can Borcu", sub: "ATV", year: 2024 },
        "tr-dizi-kardelenler": { title: "Kardelenler", sub: "ATV", year: 2025 },
        "tr-dizi-gonul-dagi": { title: "Gönül Dağı", sub: "TRT 1", year: 2020 },
        "tr-dizi-teskilat": { title: "Teşkilat", sub: "TRT 1", year: 2021 },
        "tr-dizi-dirilis-ertugrul": { title: "Diriliş Ertuğrul", sub: "TRT 1", year: 2014 },
        "series-leyla-ile-mecnun": { title: "Leyla ile Mecnun", sub: "TRT 1", year: 2011 },
        "tr-dizi-mehmed-fetihler-sultani": { title: "Mehmed: Fetihler Sultanı", sub: "TRT 1", year: 2024 },
        "tr-dizi-kudus-fatihi": { title: "Kudüs Fatihi Selahaddin Eyyubi", sub: "TRT 1", year: 2023 },
        "tr-dizi-masumlar-apartmani": { title: "Masumlar Apartmanı", sub: "TRT 1", year: 2020 },
        "tr-dizi-seksenler": { title: "Seksenler", sub: "TRT 1", year: 2012 },
        "tr-dizi-bir-zamanlar-istanbul": { title: "Bir Zamanlar İstanbul", sub: "TRT 1", year: 2025 },
        "tr-dizi-kizil-goncalar": { title: "Kızıl Goncalar", sub: "NOW", year: 2023 },
        "tr-dizi-son-yaz": { title: "Son Yaz", sub: "NOW", year: 2021 },
        "tr-dizi-savasci": { title: "Savaşçı", sub: "NOW", year: 2017 },
        "tr-dizi-ask-yeniden": { title: "Aşk Yeniden", sub: "NOW", year: 2015 },
        "tr-dizi-inadina-ask": { title: "İnadına Aşk", sub: "NOW", year: 2015 },
        "tr-dizi-kefaret": { title: "Kefaret", sub: "NOW", year: 2020 },
        "tr-dizi-leyla": { title: "Leyla: Hayat… Aşk… Adalet…", sub: "NOW", year: 2024 },
        "tr-dizi-kurtlar-vadisi": { title: "Kurtlar Vadisi", sub: "Efsaneler", year: 2003 },
        "tr-dizi-ezel": { title: "Ezel", sub: "Efsaneler", year: 2009 },
        "tr-dizi-poyraz-karayel": { title: "Poyraz Karayel", sub: "Efsaneler", year: 2015 },
        "tr-dizi-behzat-c": { title: "Behzat Ç.", sub: "Efsaneler", year: 2010 },
        "tr-dizi-avrupa-yakasi": { title: "Avrupa Yakası", sub: "Efsaneler", year: 2004 },
      };

      for (const [seriesId, eps] of Object.entries(fullEpisodes)) {
        if (!Array.isArray(eps) || eps.length === 0 || !eps[0]?.v) continue;
        const meta = SERIES_SUBCAT_BY_ID[seriesId];
        if (!meta) continue;
        const sourceUrl = `https://www.youtube.com/watch?v=${eps[0].v}`;
        const posterPath = `/assets/posters/${seriesId}.jpg`;
        const existing = store.user_streams.find(
          (x: any) =>
            x &&
            !x.deleted_at &&
            (x.id === seriesId || (x.category === "Series" && String(x.title || "").toLowerCase() === meta.title.toLowerCase())),
        );
        if (!existing) {
          if (isStreamPermanentlyDeleted({ id: seriesId, title: meta.title, source_url: sourceUrl, category: "Series" })) {
            continue;
          }
          const rec = {
            id: seriesId,
            title: meta.title,
            category: "Series",
            sub_category: meta.sub,
            channel_group: meta.sub,
            source_url: sourceUrl,
            poster_url: posterPath,
            backdrop_url: posterPath,
            description: `${meta.sub} · ${eps.length} bölüm tam arşiv — ${eps[0].t}`,
            stream_type: "MP4",
            country: "Türkiye",
            is_foreign: false,
            release_year: meta.year,
            imdb_rating: 8.5,
            is_active: true,
            status: "active",
            quarantine_reason: null,
            failure_count: 0,
            last_error: null,
            published_at: now,
            updated_at: now,
          };
          store.user_streams.push(rec);
          touched.push(rec);
          repairedChannels++;
          changed = true;
        } else if (!existing.manual_lock && (existing.is_active === false || existing.quarantine_reason === "youtube_embed_blocked")) {
          existing.is_active = true;
          existing.status = "active";
          existing.quarantine_reason = null;
          existing.failure_count = 0;
          existing.last_error = null;
          existing.updated_at = now;
          touched.push(existing);
          repairedChannels++;
          changed = true;
        }
      }
    }
  } catch (err) {
    console.warn("[CatalogRepair] series restore warning:", (err as Error)?.message || err);
  }

  // 14. Restore curated TV Programs from src/data/tvProgramEpisodes.ts
  const TV_PROGRAM_META: Record<string, { title: string; sub: string; year: number }> = {
    "tvprog-masterchef-turkiye": { title: "MasterChef Türkiye", sub: "Yarışma", year: 2024 },
    "tvprog-survivor-turkiye": { title: "Survivor Türkiye", sub: "Yarışma", year: 2024 },
    "tvprog-kim-milyoner": { title: "Kim Milyoner Olmak İster?", sub: "Yarışma", year: 2024 },
    "tvprog-guldur-guldur": { title: "Güldür Güldür Show", sub: "Komedi & Talk Show", year: 2024 },
    "tvprog-cghb-2": { title: "Çok Güzel Hareketler 2", sub: "Komedi & Talk Show", year: 2024 },
    "tvprog-konusanlar": { title: "Konuşanlar", sub: "Komedi & Talk Show", year: 2024 },
    "tvprog-beyaz-show": { title: "Beyaz Show", sub: "Komedi & Talk Show", year: 2018 },
    "tvprog-ibrahim-selim": { title: "İbrahim Selim ile Bu Gece", sub: "Komedi & Talk Show", year: 2024 },
    "tvprog-gel-konusalim": { title: "Gel Konuşalım", sub: "Gündüz Kuşağı", year: 2024 },
    "tvprog-muge-anli": { title: "Müge Anlı ile Tatlı Sert", sub: "Gündüz Kuşağı", year: 2024 },
    "tvprog-esra-erol": { title: "Esra Erol'da", sub: "Gündüz Kuşağı", year: 2024 },
    "tvprog-yemekteyiz": { title: "Zuhal Topal'la Yemekteyiz", sub: "Gündüz Kuşağı", year: 2024 },
    "tvprog-gelinim-mutfakta": { title: "Gelinim Mutfakta", sub: "Gündüz Kuşağı", year: 2024 },
    "tvprog-arda-mutfagi": { title: "Arda'nın Mutfağı", sub: "Yaşam & Mutfak", year: 2024 },
    "tvprog-teke-tek": { title: "Teke Tek", sub: "Haber & Tartışma", year: 2024 },
    "tvprog-tarafsiz-bolge": { title: "Tarafsız Bölge", sub: "Haber & Tartışma", year: 2024 },
    "tvprog-pelinin-ciftligi": { title: "Pelin Çift ile Gündem Ötesi", sub: "Kültür & Tarih", year: 2024 },
    "tvprog-o-ses-turkiye": { title: "O Ses Türkiye", sub: "Yarışma", year: 2024 },
    "tvprog-sarkilar-bizi-soyler": { title: "Şarkılar Bizi Söyler", sub: "Müzik & Eğlence", year: 2024 },
    "tvprog-acik-ekran": { title: "Açık Ekran", sub: "Haber & Tartışma", year: 2024 },
  };
  for (const [progId, eps] of Object.entries(TV_PROGRAM_EPISODES)) {
    if (!Array.isArray(eps) || eps.length === 0 || !eps[0]?.videoUrl) continue;
    const ep0 = eps[0];
    const meta = TV_PROGRAM_META[progId] || {
      title: ep0.title.split("|")[0]?.trim() || progId,
      sub: "TV Programları",
      year: 2024,
    };
    const existing = store.user_streams.find((x: any) => x && !x.deleted_at && x.id === progId);
    if (!existing) {
      if (isStreamPermanentlyDeleted({ id: progId, title: meta.title, source_url: ep0.videoUrl, category: "TV Programs" })) {
        continue;
      }
      const rec = {
        id: progId,
        title: meta.title,
        category: "TV Programs",
        sub_category: meta.sub,
        channel_group: meta.sub,
        source_url: ep0.videoUrl,
        poster_url: ep0.thumbnailUrl || "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png",
        backdrop_url: ep0.thumbnailUrl || "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png",
        description: `${meta.sub} · ${eps.length} bölüm arşiv`,
        stream_type: "MP4",
        country: "Türkiye",
        is_foreign: false,
        release_year: meta.year,
        imdb_rating: 8.2,
        is_active: true,
        status: "active",
        quarantine_reason: null,
        failure_count: 0,
        last_error: null,
        published_at: now,
        updated_at: now,
      };
      store.user_streams.push(rec);
      touched.push(rec);
      repairedChannels++;
      changed = true;
    } else if (!existing.manual_lock && (existing.is_active === false || existing.quarantine_reason === "youtube_embed_blocked")) {
      existing.is_active = true;
      existing.status = "active";
      existing.quarantine_reason = null;
      existing.failure_count = 0;
      existing.last_error = null;
      existing.updated_at = now;
      touched.push(existing);
      repairedChannels++;
      changed = true;
    }
  }

  // 15. Ensure core Turkish & Global Live TV channels from EPG_CHANNEL_CATALOG exist
  //     (protects clean installs or wiped stores so TRT 1, ATV, Kanal D, Haber, Spor, Belgesel, Çocuk are always available)
  const inferLiveSubCategory = (ch: { key: string; name: string; badge: string; category: "local" | "foreign" }): string => {
    const text = `${ch.key} ${ch.name} ${ch.badge}`.toLowerCase();
    if (ch.category === "foreign") {
      if (text.includes("news") || text.includes("finance")) return "Yabancı Haber";
      return "Yabancı TV";
    }
    if (text.includes("spor")) return "Spor";
    if (text.includes("çocuk") || text.includes("cocuk")) return "Çocuk";
    if (text.includes("belgesel") || text === "tlc" || text === "dmax" || text.includes("tlc ") || text.includes("dmax ")) return "Belgesel";
    if (text.includes("sinema") || text.includes("film screen")) return "Sinema";
    if (text.includes("haber") || text.includes("ntv") || text.includes("cnn") || text.includes("halk") || text.includes("24") || text.includes("bloomberg") || text.includes("cnbc")) {
      return "Haber";
    }
    return "Ulusal";
  };

  for (const ch of EPG_CHANNEL_CATALOG) {
    if (!ch.fallbackUrl) continue;
    const isForeign = ch.category === "foreign";
    const normTarget = ch.name.trim().toLowerCase();
    const existing = store.user_streams.find((x: any) => {
      if (!x || x.deleted_at || x.category !== "Live TV") return false;
      const t = String(x.title || "").trim().toLowerCase();
      if (t === normTarget || x.id === `epg-live-${ch.key}`) return true;
      return ch.streamMatch.some((m) => t === m || t === `${m} hd`);
    });
    if (existing) continue;

    const primaryUrl =
      ch.key === "trt1" ? "https://trt.daioncdn.net/trt-1/master.m3u8?app=web" : ch.fallbackUrl;
    const subCategory = inferLiveSubCategory(ch);
    if (isStreamPermanentlyDeleted({ id: `epg-live-${ch.key}`, title: ch.name, source_url: primaryUrl, category: "Live TV" })) {
      continue;
    }
    const localLogo = getChannelLogo(ch.name, null, isForeign) || "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
    const rec = {
      id: `epg-live-${ch.key}`,
      title: ch.name,
      category: "Live TV",
      sub_category: subCategory,
      channel_group: subCategory,
      source_url: primaryUrl,
      backup_urls: ch.key === "trt1" ? ["https://trt.daioncdn.net/trt-1/master_720.m3u8?app=clean"] : [],
      poster_url: localLogo,
      logo_url: localLogo,
      backdrop_url: localLogo,
      description: `${ch.name} canlı yayını · ${ch.badge}`,
      stream_type: "HLS",
      country: isForeign ? "Global" : "Türkiye",
      is_foreign: isForeign,
      is_active: true,
      status: "active",
      quarantine_reason: null,
      failure_count: 0,
      last_error: null,
      sort_order: ch.rank,
      published_at: now,
      updated_at: now,
    };
    store.user_streams.push(rec);
    touched.push(rec);
    repairedChannels++;
    changed = true;
  }

  if (changed) {
    saveStore(store);
    if (syncSql) {
      if (retiredIds.length > 0) {
        await deleteStreamsFromSql(retiredIds).catch(() => 0);
      }
      if (touched.length > 0) {
        await upsertStreamsBatchToSql(touched).catch(() => 0);
      }
    }
  }

  return { movedLiveCinema, strippedSvg, repairedChannels };
}
