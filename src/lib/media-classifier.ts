export type StreamCategory = "Live TV" | "Series" | "Movies" | "Radio" | "TV Programs";
export type StreamType = "HLS" | "MP4" | "AUDIO";
export type StreamStatus = "unknown" | "active" | "degraded" | "dead";
export type SubCategory =
  | "Ulusal"
  | "Haber"
  | "Yabancı Haber"
  | "Yabancı TV"
  | "Sinema"
  | "Yabancı Sinema"
  | "Dizi"
  | "Belgesel"
  | "Yabancı Belgesel"
  | "Eğitim / EBA TV"
  | "Spor"
  | "Yabancı Spor"
  | "Çocuk"
  | "Yabancı Çocuk"
  | "Müzik"
  | "Diğer";

const RADIO_HINTS =
  /\b(radyo|radio|fm|am\b|podcast|kral pop|kral fm|kral world|power fm|metro fm|virgin|joy|alem|slow|jazz|klasik|haber\s*radyo|trtfm|trt radyo)\b/i;
const AUDIO_EXT = /\.(aac|mp3|ogg|m4a)(?:\?|$)/i;
const VOD_EXT = /\.(mp4|mkv|avi|mov|webm)(?:\?|$)/i;

/** Turkish National & General Broadcasters */
export const TR_NATIONAL_HINTS =
  /(?:^|[^a-z0-9ğüşöçı])(trt\s*1|trt\s*2|trt\s*avaz|trt\s*t[uü]rk|trt\s*diyanet|trt\s*world|brt\s*1|kanal\s*d|beyaz\s*tv|kanal\s*7|teve2|tg\s*tv|vizon\s*show|kdc\s*tv|trabzon\s*b[uü]y[uü]k[şs]ehir|rize\s*t[uü]rk|bi\s*kanal|deniz\s*postas[iı](?:\s*tv)?|etv\s*kayseri|hunat\s*tv|cnbc-?e|semerkand|dost\s*tv|meltem\s*tv|vav\s*tv|aksu\s*tv|edessa\s*tv|laleg[uü]l|mercan\s*tv|tv\s*264|kocaeli\s*tv|yol\s*tv|tv\s*den|tivi\s*6|es\s*tv|brtv|tempo\s*tv|diyar\s*tv|mavi\s*karadeniz|[çc]ift[çc]i\s*tv|erzurum\s*web|rehber\s*tv|ordu\s*bel|ktv\s*konya|tokat\s*tv|tv\s*41|tv\s*42|fortuna\s*tv|sat-?7\s*t[uü]rk|kent\s*t[uü]rk|ton\s*tv|er\s*tv|sun\s*rtv|kay\s*tv|aras\s*tv|urfa\s*nat[iı]k|haber\s*61|gurbet\s*24|time\s*35|alanya\s*posta|kanal\s*avrupa|olay\s*tv|bursa\s*as|finans\s*t[uü]rk|tbmm\s*tv|van\s*65|sercem\s*tv|anadolu\s*net|ilke\s*tv|der[iı]n\s*tv|bir\s*tv|em6\s*tv|vrt\s*hd|br[uü]ksel\s*t[uü]rk|kanal\s*(?:3|5|12|15|16|19|23|26|32|33|34|35|38|42|53|58|60|65|port)|4u\s*tv|luys\s*tv|qaf\s*tv|moj\s*tv|be[iı]n\s*gurme|bbc\s*first(?:\s*t[uü]rk(?:iye)?)?|tv\s*8\b(?!(\.5|sports)))(?=$|[^a-z0-9ğüşöçı])|^(?:atv(?:\s+(?:avrupa|alanya|hd|t[uü]rkiye))*|alanya\s*atv|star(?:\s*(?:tv|hd|avrupa))*|show(?:\s*(?:tv|t[uü]rk|max|hd))*|(?:now|fox)(?:\s*(?:tv|hd|[sş]imdi))*|tv\s*360|360(?:\s*tv)?|tv\s*4)(?=$|\s*[\(\[])/i;

/** Turkish News Broadcasters */
export const TR_NEWS_HINTS =
  /\b(trt\s*haber|habert[uü]rk|haber\s*t[uü]rk|cnn\s*t[uü]rk|a\s*haber|halk\s*tv|s[oö]zc[uü]\s*tv|tele\s*1|tv\s*100|tgrt\s*haber|bloomberg\s*ht|beng[uü]\s*t[uü]rk|[uü]lke\s*tv|flash\s*haber|krt\b|a\s*para|ekot[uü]rk|haber\s*global|haber\s*caddesi|gold\s*medya|dha)\b|^(?:ntv|tv\s*24|tr\s*24|24(?:\s*tv)?)(?=$|\s*[\(\[]|\s*hd)/i;

/** Turkish Sports Broadcasters */
export const TR_SPORTS_HINTS =
  /\b(trt\s*spor|a\s*spor|tv\s*8\.5|s\s*sport|fb\s*tv|gs\s*tv|bjk\s*tv|tivibu\s*spor|tjk\s*tv|vizon\s*spor|ht\s*spor|(?:bein\s*sports?|eurosport)(?:\s*\d+)?\s*(?:tr|t[uü]rk(?:iye)?|haber))\b|^sports\s*tv(?=$|\s*[\(\[])/i;

/** Turkish Kids Broadcasters */
export const TR_KIDS_HINTS =
  /\b(trt\s*[cç]ocuk|trt\s*diyanet\s*[cç]ocuk|minika\s*[cç]ocuk|minika\s*go|cartoon\s*network\s*(tr|t[uü]rk(?:iye)?)|zarok\s*tv|spacetoon\s*t[uü]rk(?:iye)?)\b/i;

/** Turkish Documentary & Nature Broadcasters */
export const TR_DOC_HINTS =
  /\b(trt\s*belgesel|habitat\s*tv|yaban\s*tv|tgrt\s*belgesel|tarih\s*tv|vizon\s*wild|bbc\s*life|be[iı]n\s*[iı]z)\b|^(?:tlc|dmax)(?=$|\s*[\(\[])/i;

/** Turkish Education / EBA TV Broadcasters */
export const TR_EDU_HINTS =
  /\b(trt\s*eba|eba\s*tv|satran[çc]\s*tv|e[gğ]itim\s*tv|a[öo]f)\b/i;

/** Turkish Music Broadcasters */
export const TR_MUSIC_HINTS =
  /\b(kral\s*pop|kral\s*tv|power\s*t[uü]rk|power\s*(tv|love|dance)|dream\s*t[uü]rk|number\s*(one|1)|nr\s*1|med\s*m[uü]zik|trt\s*m[uü]zik)\b/i;

/** Turkish Radio Stations */
export const TR_RADIO_HINTS =
  /(?:^|[^a-z0-9ğüşöçı])(kral\s*(?:fm|pop|world)|best\s*fm|show\s*radyo|radyo\s*(?:d|viva|turkuvaz|fenomen|eksen|voyage|arabesk|alaturka|45lik|seymen|mydonose|spor|trafik)|alem\s*fm|s[uü]per\s*fm|joy\s*(?:fm|t[uü]rk)|metro\s*fm|pal\s*(?:fm|station|nostalji|do[gğ]a)|power\s*(?:fm|t[uü]rk|love|pop)|trt\s*(?:fm|radyo|t[uü]rk[uü]|na[gğ]me)|fenomen|slow\s*t[uü]rk|virgin\s*radio\s*t[uü]rkiye|ntv\s*radyo|cnn\s*t[uü]rk\s*radyo|a\s*haber\s*radyo|habert[uü]rk\s*radyo|ekot[uü]rk\s*radyo)(?=$|[^a-z0-9ğüşöçı])/i;

/** Turkish Linear Cinema Channels */
export const TR_CINEMA_CHANNEL_HINTS =
  /\b(vizon(\s*(action|komedi|dizi|aile|prime|west|gold|4k))?|movie\s*(action|platin|yerli|vizyon|smart|t[uü]rk)|klam\s*tv(\s*2)?|omaro\s*klam(\s*tv)?|sony\s*(t[uü]rk|sinema|pembe|mutfak)|[şs]aban\s*tv|anadolu\s*sinema|dizi\s*tv|cine\s*[16]|filmbox\s*premier|tabii\s*tv)\b/i;

/** General Turkish Signals (never match 'Turkmenistan' or generic group 'Ulusal') */
export const TR_GENERAL_HINTS =
  /(?:^|[^a-z0-9])(t[uü]rkiye|turkey|turkce|türkçe|t[uü]rk(?!men)|yerli|istanbul|ankara|izmir|kayseri|antalya|alanya|bursa|konya|erzurum|trabzon|rize|urfa|karab[uü]k|eski[şs]ehir)(?=$|[^a-z0-9])|\.tr\//i;

/** Foreign News Broadcasters (MUST NOT mix with Turkish News) */
export const FOREIGN_NEWS_HINTS =
  /\b(bbc\s*(?:news|world)?|cnn\s*(?!t[uü]rk)|sky\s*news|france\s*24|al\s*jazeera|deutsche\s*welle|dw\b|euronews|rt\s*news|fox\s*news|msnbc|abc\s*news|cbs\s*news|cnbc(?!-?e)|bloomberg(?!\s*ht)|reuters|nhk\s*world|cgtn|i24\s*news|cnews|rai\s*news)\b/i;

/** Foreign Sports Broadcasters */
export const FOREIGN_SPORTS_HINTS =
  /\b(sky\s*sports?|espn|eurosport(?!(?:\s*\d+)?\s*(?:tr|t[uü]rk))|bein\s*sports?(?!(?:\s*\d+)?\s*(?:tr|t[uü]rk|haber))|supersport|bt\s*sport|tsn\b|dazn|fox\s*sports?|star\s*sports?|nbc\s*sports?)\b/i;

/** Non-country groups from playlist metadata */
const NON_COUNTRY_GROUPS = new Set([
  "news", "music", "movies", "sports", "series", "kids", "general", "genel", "undefined",
  "movies;series", "animation;kids", "classic;series", "documentary", "entertainment",
  "vod movies (en)", "bilinmiyor", "auto", "channels", "live", "tv", "stream",
  "ulusal", "dizi kanalları", "haber", "spor", "sinema", "belgesel", "çocuk", "müzik",
  "yabancı tv", "yabancı çocuk", "yabancı sinema", "yabancı spor", "yabancı belgesel", "yabancı haber",
  "türk ulusal radyoları",
]);

/** English → Turkish country labels */
export const COUNTRY_TR: Record<string, string> = {
  Italy: "İtalya", UK: "İngiltere", "United Kingdom": "İngiltere", USA: "ABD",
  "United States": "ABD", Germany: "Almanya", France: "Fransa", Spain: "İspanya",
  Greece: "Yunanistan", Russia: "Rusya", Ukraine: "Ukrayna", Hungary: "Macaristan",
  "Czech Republic": "Çekya", Poland: "Polonya", Romania: "Romanya", Bulgaria: "Bulgaristan",
  Netherlands: "Hollanda", Belgium: "Belçika", Portugal: "Portekiz", Sweden: "İsveç",
  Norway: "Norveç", Finland: "Finlandiya", Denmark: "Danimarka", Austria: "Avusturya",
  Switzerland: "İsviçre", Canada: "Kanada", Brazil: "Brezilya", Argentina: "Arjantin",
  Chile: "Şili", Mexico: "Meksika", India: "Hindistan", China: "Çin", Korea: "Kore",
  "South Korea": "Güney Kore", Japan: "Japonya", "日本 / Japan": "Japonya",
  "United Arab Emirates": "BAE", Egypt: "Mısır", "Saudi Arabia": "Suudi Arabistan",
  Azerbaijan: "Azerbaycan", "North Macedonia": "Kuzey Makedonya", Albania: "Arnavutluk",
  Serbia: "Sırbistan", Croatia: "Hırvatistan", Bosnia: "Bosna", Mongolia: "Moğolistan",
  Iran: "İran", Iraq: "Irak", Israel: "İsrail", Australia: "Avustralya",
  Türkiye: "Türkiye", Turkey: "Türkiye", TR: "Türkiye",
};

export function countryLabel(country?: string | null): string {
  if (!country) return "Diğer Ülkeler";
  return COUNTRY_TR[country] || country;
}

/** Detects whether the item is genuinely Turkish or Foreign */
export function detectOriginAndSubCategory(
  title: string,
  sourceUrl: string,
  groupTitle?: string | null,
): { country: string | null; isForeign: boolean; subCategory: SubCategory } {
  const t = (title || "").trim().toLowerCase().replace(/\u0307/g, "");
  const rawG = (groupTitle || "").trim();
  const g = NON_COUNTRY_GROUPS.has(rawG.toLowerCase().replace(/\u0307/g, "")) ? "" : rawG;
  const u = (sourceUrl || "").trim();
  const titleAndUrl = `${t} ${u}`.toLowerCase().replace(/\u0307/g, "");
  const haystack = `${t} ${rawG} ${u}`.toLowerCase().replace(/\u0307/g, "");

  // Explicit Foreign News Check (exempt BBC First / BBC Life / CNN Türk)
  if (
    FOREIGN_NEWS_HINTS.test(titleAndUrl) &&
    !/cnn\s*t[uü]rk|bbc\s*(?:first|life)/i.test(t)
  ) {
    return { country: detectForeignCountry(g), isForeign: true, subCategory: "Yabancı Haber" };
  }

  // Explicit Foreign Sports Check
  if (FOREIGN_SPORTS_HINTS.test(titleAndUrl) && !TR_SPORTS_HINTS.test(t)) {
    return { country: detectForeignCountry(g), isForeign: true, subCategory: "Yabancı Spor" };
  }

  // Turkish Kids Check (before general/doc checks so Spacetoon / TRT Diyanet Çocuk stay Çocuk)
  if (TR_KIDS_HINTS.test(t)) {
    return { country: "Türkiye", isForeign: false, subCategory: "Çocuk" };
  }

  // Turkish Education / EBA TV Check (explicitly exclude Documentary channels)
  if (
    !TR_DOC_HINTS.test(t) &&
    (TR_EDU_HINTS.test(t) || (TR_GENERAL_HINTS.test(titleAndUrl) && /\b(e[gğ]itim|eba|ders|akademi)\b/i.test(titleAndUrl)))
  ) {
    return { country: "Türkiye", isForeign: false, subCategory: "Eğitim / EBA TV" };
  }

  // Turkish Documentary Check
  if (TR_DOC_HINTS.test(t) || (TR_GENERAL_HINTS.test(titleAndUrl) && /\b(belgesel|do[gğ]a|av)\b/i.test(titleAndUrl))) {
    return { country: "Türkiye", isForeign: false, subCategory: "Belgesel" };
  }

  // Turkish News Check
  if (TR_NEWS_HINTS.test(t)) {
    return { country: "Türkiye", isForeign: false, subCategory: "Haber" };
  }

  // Turkish Sports Check
  if (TR_SPORTS_HINTS.test(t) || (TR_GENERAL_HINTS.test(titleAndUrl) && /\b(spor|lig|futbol)\b/i.test(titleAndUrl))) {
    return { country: "Türkiye", isForeign: false, subCategory: "Spor" };
  }

  // Turkish Linear Cinema Check (must run BEFORE general national check)
  if (TR_CINEMA_CHANNEL_HINTS.test(t)) {
    return { country: "Türkiye", isForeign: false, subCategory: "Sinema" };
  }

  // Turkish National Check
  if (TR_NATIONAL_HINTS.test(t) || (TR_GENERAL_HINTS.test(titleAndUrl) && /\b(ulusal|genel|ana)\b/i.test(titleAndUrl))) {
    return { country: "Türkiye", isForeign: false, subCategory: "Ulusal" };
  }

  // Turkish Music Check
  if (TR_MUSIC_HINTS.test(t) || (TR_GENERAL_HINTS.test(titleAndUrl) && /\b(m[uü]zik|pop|t[uü]rk[uü])\b/i.test(titleAndUrl))) {
    return { country: "Türkiye", isForeign: false, subCategory: "Müzik" };
  }

  // Turkish Radio Check
  if (TR_RADIO_HINTS.test(t) || /t[uü]rk\s*ulusal\s*radyolar[iı]/i.test(rawG)) {
    return { country: "Türkiye", isForeign: false, subCategory: "Müzik" };
  }

  // General Turkish match (strictly avoid matching 'Turkmenistan' or 'Culture')
  if (TR_GENERAL_HINTS.test(titleAndUrl) || /^(t[uü]rkiye|turkey|tr|tur)$/i.test(g)) {
    const subCategory: SubCategory = /\b(sinema|film|movie|cinema)\b/i.test(titleAndUrl) ? "Sinema" : "Ulusal";
    return { country: "Türkiye", isForeign: false, subCategory };
  }

  // Otherwise, it is Foreign
  const foreignCountry = detectForeignCountry(g);
  let subCategory: SubCategory = "Yabancı TV";
  if (/\b(news|haber|noticias|nachrichten|actualit[eé])\b/i.test(haystack)) {
    subCategory = "Yabancı Haber";
  } else if (/\b(sport|spor|deportes|calcio|football)\b/i.test(haystack)) {
    subCategory = "Yabancı Spor";
  } else if (/\b(documentary|belgesel|nat\s*geo|discovery|history|animal\s*planet|science|earth)\b/i.test(haystack)) {
    subCategory = "Yabancı Belgesel";
  } else if (/\b(movie|cinema|film|kino|pelicula)\b/i.test(haystack)) {
    subCategory = "Yabancı Sinema";
  } else if (/\b(kids|enfant|kinder|infantil|cocuk|çocuk|nick|cartoon|disney|baby\s*tv|boomerang|pbs\s*kids|cbbc|cbeebies|kika|gulli|super\s*rtl|tiji|clan\s*tv|animation)\b/i.test(haystack)) {
    subCategory = "Yabancı Çocuk";
  } else if (/\b(music|musique|musik)\b/i.test(haystack)) {
    subCategory = "Müzik";
  }

  return { country: foreignCountry, isForeign: true, subCategory };
}

function detectForeignCountry(groupTitle?: string | null): string | null {
  const group = (groupTitle || "").trim();
  if (!group) return null;
  const normalized = group.replace(/^VOD\s+/i, "").trim();
  if (NON_COUNTRY_GROUPS.has(normalized.toLowerCase())) return null;
  return normalized;
}

export function detectCountry(
  title: string,
  sourceUrl: string,
  groupTitle?: string | null,
): { country: string | null; isForeign: boolean } {
  const { country, isForeign } = detectOriginAndSubCategory(title, sourceUrl, groupTitle);
  return { country, isForeign };
}

export function classify(
  title: string,
  sourceUrl: string,
  groupTitle?: string,
): {
  category: StreamCategory;
  subCategory: SubCategory;
  streamType: StreamType;
  tags: string[];
  country: string | null;
  isForeign: boolean;
} {
  const haystack = `${title} ${sourceUrl} ${groupTitle || ""}`.toLowerCase().replace(/\u0307/g, "");
  const path = (() => {
    try {
      return new URL(sourceUrl).pathname.toLowerCase();
    } catch {
      return sourceUrl.toLowerCase();
    }
  })();
  const isAudioExt = AUDIO_EXT.test(path);
  const isVodFile = VOD_EXT.test(path);
  const isHlsPlaylist = path.endsWith(".m3u8") || /\/hls\/|\/live\//i.test(path) || /:\d{2,5}\/stream\//i.test(sourceUrl);
  const isYouTube = /youtube\.com|youtu\.be|archive\.org/i.test(sourceUrl);
  const streamType: StreamType = isAudioExt
    ? "AUDIO"
    : path.endsWith(".m3u8")
      ? "HLS"
      : "MP4";

  const seriesHints = ["sezon", "season", "episode", "bölüm", "bolum", "s01e", "s02e", "s03e", "s04e", "dizi", "dizileri", "dizisi"];
  const movieHints = ["film", "filmi", "movies", "sinema", "cinema", "vod", "pelicula", "kino", "movie"];
  const isRadio = isAudioExt || RADIO_HINTS.test(haystack);
  const looksSeries = !isHlsPlaylist && seriesHints.some((h) => haystack.includes(h)) && !/vizon\s*dizi/i.test(haystack);
  const looksMovie = isVodFile || ((isYouTube || !isHlsPlaylist) && movieHints.some((h) => haystack.includes(h)));

  let category: StreamCategory = "Live TV";
  if (isRadio) {
    category = "Radio";
  } else if (looksSeries && !isHlsPlaylist) {
    category = "Series";
  } else if (looksMovie && !isHlsPlaylist) {
    // Linear .m3u8 broadcasts remain in Live TV (Sinema / Yabancı Sinema), reserving Movies for true VOD assets
    category = "Movies";
  }

  const { country, isForeign, subCategory } = detectOriginAndSubCategory(title, sourceUrl, groupTitle);

  const tags = [
    streamType,
    category,
    subCategory,
    ...(country ? [country] : []),
    ...haystack
      .split(/[^a-z0-9ğüşöçıİĞÜŞÖÇ]+/i)
      .filter((x) => x.length > 3)
      .slice(0, 6),
  ];
  return {
    category,
    subCategory,
    streamType,
    tags: Array.from(new Set(tags)),
    country,
    isForeign,
  };
}
