import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { Grid2X2, Maximize2, Radio, Tv } from "lucide-react";
import type { Media } from "./data";
import { streamToMedia } from "@/lib/stream-client";
import type { UserStream } from "@/lib/streams.functions";
import { prewarmStreamUrl, proxiedStreamUrl } from "./v2-helpers";
import { getChannelLogo } from "@/lib/turkishChannelLogos";
import {
  hasCustomerFeature,
  isCustomerSubCategoryAllowed,
  type CustomerEntitlement,
} from "@/lib/customer-session.client";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
  onNavigate?: (navIdx: number) => void;
  customer?: CustomerEntitlement | null;
};

const SUB_CATEGORIES = [
  "Tümü",
  "Ulusal",
  "Haber",
  "Sinema",
  "Belgesel",
  "Spor",
  "Çocuk",
  "Eğitim / EBA TV",
  "Müzik",
] as const;
type SubCat = (typeof SUB_CATEGORIES)[number];

// Strict National Channel Order requested by user:
// 1. TRT 1, 2. ATV, 3. Kanal D, 4. Star TV, 5. Show TV, 6. Beyaz TV, 7. TV8, 8. NOW TV, 9. Kanal 7
function getNationalRank(title: string): number {
  const t = title.toLowerCase().trim();
  if (/^trt\s*1\b/i.test(t)) return 1;
  if (/^atv\b/i.test(t) && !t.includes("avrupa") && !t.includes("alanya")) return 2;
  if (/^kanal\s*d\b/i.test(t) && !t.includes("euro") && !t.includes("drama")) return 3;
  if (/^star(\s*tv)?\b/i.test(t) && !t.includes("family") && !t.includes("international") && !t.includes("sinema")) return 4;
  if (/^show(\s*tv)?\b/i.test(t) && !t.includes("türk")) return 5;
  if (/^beyaz(\s*tv)?\b/i.test(t)) return 6;
  if (/^tv8(\s*hd)?$/i.test(t) || /^tv\s*8$/i.test(t)) return 7;
  if (/^(now|fox)(\s*tv)?\b/i.test(t)) return 8;
  if (/^kanal\s*7\b/i.test(t) && !t.includes("avrupa")) return 9;
  if (/^trt\s*2\b/i.test(t)) return 10;
  if (/^teve2\b/i.test(t)) return 11;
  if (/^(tv\s*)?360\b/i.test(t)) return 12;
  if (/^trt\s*haber\b/i.test(t)) return 13;
  if (/^ntv(\s*hd)?$/i.test(t)) return 14;
  if (/^haber\s*türk\b/i.test(t)) return 15;
  if (/^sözcü\b/i.test(t)) return 16;
  if (/^halk\s*tv\b/i.test(t)) return 17;
  if (/^tele1\b/i.test(t)) return 18;
  return 100;
}

// Clean channel display name (removes technical clutter like "NOW şimdi", "(1080p)", etc.)
function formatCleanChannelTitle(rawTitle: string, isForeign?: boolean): string {
  let t = rawTitle.trim();
  // NOW TV specific: clean Turkish "FOX (NOW)" / "NOW şimdi" to "NOW TV" (only for TR channels)
  if (!isForeign && /^(now|fox)\b/i.test(t)) {
    return "NOW TV";
  }
  // Remove technical suffixes and empty leftover brackets
  t = t
    .replace(/\s*[\(\[]?(1080p|720p|360p|4k|fhd|hd|geo-blocked|not 24\/7|Ⓨ|Ⓢ)[\)\]]?/gi, "")
    .replace(/\[\s*\]|\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return t;
}

function isTurkishStream(s: UserStream): boolean {
  if (s.isForeign) return false;

  const t = (s.title || "").toLowerCase().trim();
  const url = (s.sourceUrl || "").toLowerCase();

  // Exclude foreign / broken external servers and VOD/news clips masquerading under Turkish titles
  if (
    url.includes("c3921155.edmonst.net") ||
    url.includes("dvhp2vb5qxl7uc") ||
    url.includes("samsungspain") ||
    url.includes("vivekanald") ||
    url.includes("4utv.live") ||
    url.includes("stream8.cinerama.uz") ||
    /(vdocipher\.com\/blog|video\.piri\.net|takvim-vod|stargazetesi-vod|kanaldvod\.duhnet|samsun\.bel\.tr\/uploads|siyah_beyaz_ask_dizi|list\.iptvcat\.net\/my_list)/i.test(url) ||
    /(jmp2\.uk|tangotv\.in|pishow\.tv|smartplaytv\.in|ektv\.in|bozztv\.com|tubi\.video|klowdtv\.com|skygo\.mn|ngenix\.net|antik\.sk|amagi\.tv|wurl\.tv|rakuten\.tv|30a-tv\.com|alvetv\.com|olidigital\.in|mcquack\.net|sofast\.tv|telvue\.com|ottera\.tv|trace\.plus|tvkaista\.net|antenaplay\.ro|persiana\.live|yuppcdn\.net|cdnvideo\.ru|rttv\.com|itworkscdn\.net|gpcdn\.net|aurora\.enhanced|abnvideos\.com|whiplash\.cc|berosat\.live|zillarbarta|qazcdn\.net|wns\.live|onnethn\.com|tvstitch\.com|livebox\.co\.in|ottlive\.co\.in|livelegitpro\.in|thelegitpro\.in|we2live\.in|streamlock\.net|usastreams\.com|infomaniak\.com|3catdirectes\.cat|playoutcenter\.de|ard-mcdn\.de|medienasa|ok-stendal|augsburgtv|ecable\.tv|stingray\.com|streamhoster\.com|getpublica\.com|youtube\.com\/watch|youtu\.be\/)/i.test(url)
  ) {
    return false;
  }

  // Strictly reject foreign channels and non-live clips masquerading as Turkish
  if (
    /\bkanal\s*d\s*drama\b|\b4u\s*tv\b|star\s*(international|cinema|sinema|world|plus|gold|action|movies|channel|101|sports|trek|maa|kentrikis|central|family)|pluto|cinemax|fox\s*(life|live\s*now|sports|news|weather)|tvs\s*drive|ntv\s*(kenya|telugu|series)|abp\s*majha|first\s*india|mh\s*1|almahriah|mekameleen|rselvatv|360tunebox|kn\s*music|rock\s*now|now\s*(70s|80s|90s|tv\s*102)|atv\+\s*noticias|tlc\s*finland|elsharq|madinah|al-zahra|groovy\s*tv|classique\s*tv|epic\s*bhojpuri|maxcine|persiana|moviesphere|gravitas|filmrise|wedobigdocs|waterbear|rt\s*documentary|lds\s*timeline|safari\s*tv|lollywood|suriyan|sidebar\s*video\s*tv|mahalle\s*baskısı|fethiyespor.*düzcespor|siyah\s*beyaz\s*aşk/i.test(
      t
    )
  ) {
    return false;
  }

  const country = (s.country || "").toLowerCase();
  if (country === "türkiye" || country === "turkey" || country === "tr") {
    return true;
  }

  const subLower = (s.subCategory || "").toLowerCase();
  if (
    subLower.includes("eba") ||
    subLower.includes("eğitim") ||
    subLower.includes("digitürk") ||
    subLower.includes("d-smart")
  ) {
    return true;
  }

  return /trt\s*(1|2|haber|spor|çocuk|belgesel|türk|avaz|diyanet|müzik|eba|kurdî)|atv|kanal\s*d|star(\s*tv)?$|show(\s*tv)?$|beyaz(\s*tv)?|kanal\s*7|tv8(\.5)?(\s*hd)?|now(\s*tv)?$|teve2|360|tlc|dmax|a\s*haber|haber\s*(türk|global)|ntv|cnn\s*türk|sözcü|halk\s*tv|tele1|tv100|tgrt|tivibu|a\s*spor|ht\s*spor|sports\s*tv|s\s*sport|tjk\s*tv|fb\s*tv|gs\s*tv|bjk\s*tv|tarih\s*tv|habitat|yaban|[çc]ift[çc]i|bereket|ekot[uü]rk|a\s*para|tvnet|ulusal\s*kanal|krt|flash|vatan|diyanet|semerkand|minika|powertürk|kral|number\s*1|nr1|dream\s*(tv|türk)|spacetoon\s*t[uü]rk|bbc\s*first\s*t[uü]rk|bein\s*sports|eurosport\s*1\s*t[uü]rk|digit[uü]rk|d-?smart/i.test(
    t
  );
}

export function LiveTV({ focusedKey, registerRef, onPick, streams, onNavigate, customer }: Props) {
  const canForeign = !customer || hasCustomerFeature(customer, "foreign-channels");
  const visibleOriginOptions = useMemo(
    () => (canForeign ? (["local", "foreign"] as const) : (["local"] as const)),
    [canForeign],
  );
  const visibleSubCategories = useMemo(
    () => SUB_CATEGORIES.filter((item) => isCustomerSubCategoryAllowed(customer, item)),
    [customer],
  );

  const allUserLive = useMemo(
    () => streams.filter((s) => s.category === "Live TV"),
    [streams]
  );

  const [sub, setSub] = useState<SubCat>("Tümü");
  const [origin, setOrigin] = useState<"local" | "foreign">("local");
  const [country, setCountry] = useState<string>("Tümü");
  const [shown, setShown] = useState(48);

  useEffect(() => {
    if (!canForeign && origin !== "local") {
      setOrigin("local");
      setCountry("Tümü");
    }
  }, [canForeign, origin]);

  useEffect(() => {
    if (!visibleSubCategories.includes(sub)) {
      setSub("Tümü");
    }
  }, [visibleSubCategories, sub]);

  const foreignCountries = useMemo(() => {
    const counts = new Map<string, number>();
    allUserLive.forEach((s) => {
      if (s.isForeign && s.country) counts.set(s.country, (counts.get(s.country) ?? 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [allUserLive]);

  const userLive = useMemo(() => {
    return allUserLive.filter((s) => {
      // 1. Origin filter: Local (Strictly Turkish) vs Foreign
      if (origin === "local") {
        if (!isTurkishStream(s)) return false;
      } else {
        if (isTurkishStream(s)) return false;
        if (country !== "Tümü" && s.country !== country) return false;
      }

      // 2. Subcategory filter
      if (sub !== "Tümü") {
        const itemSub = (s.subCategory || "").toLowerCase();
        const itemGrp = (s.channelGroup || "").toLowerCase();
        const itemTitle = (s.title || "").toLowerCase();
        const target = sub.toLowerCase();

        if (target === "ulusal") {
          const excludedSpecialty = /\b(arabi|world|kurd[iî]|drama|film\s*screen|haber|spor|çocuk|cocuk|müzik|muzik|belgesel|avaz|diyanet|eb[aa]|a\s*para|ekot[uü]rk|satran[çc]|digit[uü]rk|d-?smart|4u\s*tv|chasse|moj\s*tv|thaqalayn|luys|qaf)\b/i.test(itemTitle);
          const isUlusal =
            !excludedSpecialty &&
            !itemSub.includes("eba") &&
            !itemSub.includes("eğitim") &&
            (itemSub === "ulusal" ||
              itemGrp === "ulusal" ||
              getNationalRank(s.title) < 100 ||
              /^(trt\s*[12]|atv|kanal\s*d|star|show|beyaz|kanal\s*7|tv8|now|fox|teve2|360)\b/i.test(itemTitle));
          if (!isUlusal) return false;
        } else if (target === "haber") {
          const isHaber =
            itemSub.includes("haber") ||
            itemGrp.includes("haber") ||
            /haber|ntv|cnn|sözcü|halk|tele1|tv100|tgrt\s*haber|bloomberg|dha|flash|beng[uü]|ekot[uü]rk|a\s*para|tvnet|ulusal\s*kanal|krt|\btv\s*24\b|\btr\s*24\b/i.test(itemTitle);
          if (!isHaber) return false;
        } else if (target === "sinema") {
          const isSinema =
            itemSub.includes("sinema") ||
            itemGrp.includes("sinema") ||
            /sinema|film|movie|cinema|cine\s*1|tabii\s*tv|tv\s*4\b|teve2|bbc\s*first|action|thriller|classique/i.test(itemTitle);
          if (!isSinema) return false;
        } else if (target === "belgesel") {
          const isBelgesel =
            itemSub.includes("belgesel") ||
            itemGrp.includes("belgesel") ||
            /belgesel|tlc|dmax|tarih\s*tv|[çc]ift[çc]i|bereket|habitat|yaban|documentary|nat\s*geo|discovery|viasat|history|earth|travel|atlas|crime\s*360|originals/i.test(itemTitle);
          if (!isBelgesel) return false;
        } else if (target === "spor") {
          const isYabanciSpor = itemSub.includes("yabancı");
          const isSpor =
            origin === "local"
              ? !isYabanciSpor &&
                (itemSub === "spor" ||
                  itemGrp === "spor" ||
                  /\b(a\s*spor|trt\s*spor|ht\s*spor|tivibu\s*spor|beinsports|bein\s*sports|eurosport|s\s*sport|fb\s*tv|gs\s*tv|bjk\s*tv|tjk\s*tv|sports\s*tv|tv\s*8\.5|cbcsport|idman)\b/i.test(
                    itemTitle
                  ))
              : itemSub.includes("spor") ||
                itemGrp.includes("spor") ||
                /spor|sport|futbol|basket|eurosport|golazo/i.test(itemTitle);
          if (!isSpor) return false;
        } else if (target === "çocuk") {
          const isCocuk =
            itemSub.includes("çocuk") ||
            itemSub.includes("cocuk") ||
            itemGrp.includes("çocuk") ||
            /çocuk|cocuk|minika|disney|cartoon|spacetoon|zarok|nickelodeon|kid|nick|minimax|spongebob|turtles/i.test(itemTitle);
          if (!isCocuk) return false;
        } else if (target === "eğitim / eba tv") {
          const isEba =
            !/belgesel|trt\s*belgesel|tgrt\s*belgesel|nat\s*geo|discovery|tarih\s*tv|yaban|habitat/i.test(itemTitle) &&
            (itemSub.includes("eba") ||
              itemSub.includes("eğitim") ||
              /\beba\b|e[gğ]itim|trt\s*eba|satran[çc]|akademi/i.test(itemTitle));
          if (!isEba) return false;
        } else if (target === "müzik") {
          const isMuzik =
            itemSub.includes("müzik") ||
            itemSub.includes("muzik") ||
            /müzik|muzik|power|kral|dream|music|mtv|nr\s*1|number|tmb|tatlıses/i.test(itemTitle);
          if (!isMuzik) return false;
        } else {
          if (itemSub !== target) return false;
        }
      }

      return true;
    }).sort((a, b) => {
      const rankHealth = (s: UserStream) => (s.status === "active" ? 0 : s.status === "degraded" ? 1 : 2);
      const healthDiff = rankHealth(a) - rankHealth(b);
      if (healthDiff !== 0) return healthDiff;
      const failDiff = (a.failureCount || 0) - (b.failureCount || 0);
      if (failDiff !== 0) return failDiff;
      if (origin === "local") {
        const rankA = getNationalRank(a.title);
        const rankB = getNationalRank(b.title);
        if (rankA !== rankB) return rankA - rankB;
      }
      const orderA = typeof a.sortOrder === "number" ? a.sortOrder : 999;
      const orderB = typeof b.sortOrder === "number" ? b.sortOrder : 999;
      if (orderA !== orderB) return orderA - orderB;
      const httpsA = String(a.sourceUrl || "").startsWith("https://") ? 0 : 1;
      const httpsB = String(b.sourceUrl || "").startsWith("https://") ? 0 : 1;
      return httpsA - httpsB;
    }).reduce<UserStream[]>((acc, s) => {
      if (origin !== "local") {
        acc.push(s);
        return acc;
      }
      const base = formatCleanChannelTitle(s.title, s.isForeign).toLowerCase();
      const existingIdx = acc.findIndex((x) => formatCleanChannelTitle(x.title, x.isForeign).toLowerCase() === base);
      if (existingIdx === -1) {
        acc.push({
          ...s,
          backupUrls: Array.isArray(s.backupUrls) ? [...s.backupUrls] : [],
        });
      } else {
        const keeper = acc[existingIdx];
        const mergedBackups = Array.from(
          new Set([
            ...(keeper.backupUrls || []),
            ...(s.sourceUrl && s.sourceUrl !== keeper.sourceUrl ? [s.sourceUrl] : []),
            ...(Array.isArray(s.backupUrls) ? s.backupUrls : []),
          ]),
        ).slice(0, 8);
        acc[existingIdx] = { ...keeper, backupUrls: mergedBackups };
      }
      return acc;
    }, []);
  }, [allUserLive, sub, origin, country]);

  useEffect(() => setShown(48), [sub, origin, country]);
  const liveMedia = useMemo(() => userLive.slice(0, 4).map(streamToMedia), [userLive]);
  const [mosaic, setMosaic] = useState(false);

  return (
    <div className="space-y-6 pb-10">
      {/* 1. VIP Cyber Category Title Banner Bar at the VERY TOP */}
      <div className="rounded-3xl border border-purple-500/30 bg-gradient-to-r from-purple-950/80 via-neutral-900/90 to-black p-6 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 via-fuchsia-600 to-purple-700 shadow-[0_0_25px_rgba(244,63,94,0.7),inset_0_1px_2px_rgba(255,255,255,0.4)] shrink-0 border border-white/20">
              <Tv className="h-7 w-7 text-white drop-shadow" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-black text-white sm:text-3xl tracking-tight drop-shadow-md">
                  {origin === "local"
                    ? sub === "Tümü"
                      ? "Türk TV Kanalları"
                      : `Türk TV ${sub} Kanalları`
                    : country === "Tümü"
                      ? "Yabancı TV Kanalları"
                      : `${country} TV Kanalları`}
                </h1>
                <span className="rounded-full bg-rose-500/20 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-rose-300 border border-rose-500/40 shadow-[0_0_12px_rgba(244,63,94,0.3)]">
                  {userLive.length} Kanal
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                {origin === "local"
                  ? "Ulusal ana akım yayınlar, haber, spor ve tematik Türk televizyon kanalları."
                  : "Dünya genelinden ulusal televizyon kanalları ve global canlı yayın akışları."}
              </p>
            </div>
          </div>

          {/* Top Controls: Origin Selector (Türk Kanalları vs Yabancı Kanallar) & Mozaik */}
          <div className="flex flex-wrap items-center gap-2">
            {visibleOriginOptions.map((o) => (
              <button
                key={o}
                ref={(el) => registerRef(`live-origin-${o}`, el)}
                data-focus-key={`live-origin-${o}`}
                tabIndex={-1}
                onClick={() => {
                  setOrigin(o);
                  setCountry("Tümü");
                }}
                className={`rounded-full px-5 py-2.5 text-xs font-black uppercase tracking-wider outline-none transition active:scale-95 border ${
                  origin === o
                    ? "bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow-[0_0_20px_rgba(168,85,247,0.6)] border-fuchsia-400/50"
                    : focusedKey === `live-origin-${o}`
                      ? "neon-ring bg-white/20 text-white border-white/30"
                      : "bg-white/10 text-white/70 hover:bg-white/15 border-white/10"
                }`}
              >
                {o === "local" ? "Türk Kanalları" : "Yabancı Kanallar"}
              </button>
            ))}

            {canForeign && origin === "foreign" && (
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="rounded-full border border-white/20 bg-black/80 px-4 py-2.5 text-xs font-bold text-white outline-none shadow-lg"
              >
                <option value="Tümü">Tüm ülkeler</option>
                {foreignCountries.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            )}

            <button
              ref={(el) => registerRef("live-mosaic", el)}
              data-focus-key="live-mosaic"
              tabIndex={-1}
              onClick={() => setMosaic((value) => !value)}
              className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-black outline-none transition active:scale-95 border ${
                focusedKey === "live-mosaic" ? "neon-ring scale-105 bg-purple-600 text-white border-purple-400" : "bg-white/10 text-white hover:bg-white/15 border-white/15"
              }`}
            >
              <Grid2X2 className="h-4 w-4" /> Mozaik
            </button>
          </div>
        </div>
      </div>

      {/* Subcategories (only allowed items for active customer package) */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-4">
        {visibleSubCategories.map((s, i) => {
          const active = sub === s;
          const fk = `live-sub-${i}`;
          return (
            <button
              key={s}
              ref={(el) => registerRef(fk, el)}
              data-focus-key={fk}
              tabIndex={-1}
              onClick={() => setSub(s)}
              className={`rounded-full px-4 py-2 text-xs font-black uppercase tracking-widest outline-none transition ${
                active
                  ? "bg-gradient-to-r from-purple-500 to-fuchsia-500 text-white font-black border border-white/30"
                  : focusedKey === fk
                    ? "neon-ring bg-purple-600/40 text-white"
                    : "bg-white/5 text-white/70 hover:bg-white/10 border border-white/5"
              }`}
            >
              {s}
            </button>
          );
        })}
      </div>

      {mosaic && <MosaicView items={liveMedia.slice(0, 4)} onPick={onPick} />}

      {/* Channels Grid */}
      <section>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4 sm:gap-5">
          {userLive.slice(0, shown).map((s, i) => {
            const fk = `live-mine-${i}`;
            const isFocus = focusedKey === fk;
            const logo = getChannelLogo(s.title, s.logoUrl || s.posterUrl, s.isForeign);
            return (
              <button
                key={s.id}
                ref={(el) => registerRef(fk, el)}
                data-focus-key={fk}
                tabIndex={-1}
                onPointerDown={() => prewarmStreamUrl(s.sourceUrl, s.referer)}
                onMouseEnter={() => prewarmStreamUrl(s.sourceUrl, s.referer)}
                onFocus={() => prewarmStreamUrl(s.sourceUrl, s.referer)}
                onClick={() => {
                  const media = streamToMedia(s);
                  if (logo) media.poster = logo;
                  onPick(media);
                }}
                className={`cv-auto group relative flex aspect-[4/3.4] flex-col items-center justify-between rounded-2xl border p-2.5 outline-none transition-colors duration-200 active:scale-95 ${
                  isFocus
                    ? "neon-ring border-fuchsia-400 bg-purple-950/80"
                    : "border-white/15 bg-white/5 hover:border-purple-400/60 hover:bg-white/10"
                }`}
              >
                {logo ? (
                  <div className="flex w-full min-h-0 flex-1 items-center justify-center p-0.5">
                    <img
                      src={logo}
                      alt={s.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const img = e.currentTarget;
                        const box = img.parentElement;
                        if (box) box.style.display = "none";
                        const fb = box?.nextElementSibling as HTMLElement | null;
                        if (fb) fb.style.display = "flex";
                      }}
                      className="h-full w-full object-contain rounded-lg"
                    />
                  </div>
                ) : null}
                <div
                  style={{ display: logo ? "none" : "flex" }}
                  className="h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 via-fuchsia-600 to-rose-600 text-xl font-black text-white"
                >
                  {formatCleanChannelTitle(s.title, s.isForeign).slice(0, 2).toUpperCase()}
                </div>

                <div className="mt-2 w-full text-center">
                  <div className="line-clamp-1 text-xs font-black text-white tracking-wide group-hover:text-fuchsia-300 transition">
                    {formatCleanChannelTitle(s.title, s.isForeign)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {userLive.length > shown && (
          <button
            ref={(el) => registerRef("live-more", el)}
            data-focus-key="live-more"
            tabIndex={-1}
            onClick={() => setShown((n) => n + 48)}
            className={`mt-6 w-full rounded-2xl px-5 py-4 text-sm font-black outline-none ${
              focusedKey === "live-more" ? "neon-ring bg-purple-600 text-white" : "bg-white/10 text-white"
            }`}
          >
            Daha fazla göster ({userLive.length - shown} kanal daha)
          </button>
        )}

        {userLive.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-white/60">
            Bu kategoride kanal bulunamadı.
          </div>
        )}
      </section>
    </div>
  );
}

function MosaicView({ items, onPick }: { items: Media[]; onPick: (media: Media) => void }) {
  return (
    <section className="grid gap-3 md:grid-cols-2">
      {items.map((item) => (
        <div key={item.id} className="group relative aspect-video overflow-hidden rounded-2xl border border-white/10 bg-black">
          <MiniLive media={item} />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/90 to-transparent p-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-black text-white">{item.title}</div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-purple-200">Canlı Mozaik</div>
            </div>
            <button onClick={() => onPick(item)} className="rounded-full bg-white/15 p-2 text-white transition hover:bg-purple-600">
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

function MiniLive({ media }: { media: Media }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    const raw = media.video || "";
    if (!video || !raw) return;
    const source = proxiedStreamUrl(raw, media.referer);
    let hls: Hls | null = null;
    if (/\.m3u8(?:\?|$)/i.test(raw) && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: true });
      hls.loadSource(source);
      hls.attachMedia(video);
    } else {
      video.src = source;
    }
    video.muted = true;
    video.play().catch(() => {});
    return () => hls?.destroy();
  }, [media.video, media.referer]);

  return <video ref={ref} poster={media.backdrop} muted playsInline className="h-full w-full object-cover opacity-90" />;
}
