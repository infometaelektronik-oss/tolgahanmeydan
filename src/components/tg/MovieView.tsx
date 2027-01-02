import { useEffect, useMemo, useState } from "react";
import { streamToMedia } from "@/lib/stream-client";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { PosterCard } from "./PosterCard";
import { Film } from "lucide-react";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
  getEnrichment?: (title: string) => { posterUrl?: string; backdropUrl?: string } | null | undefined;
};

const MAIN_CATEGORIES = [
  "Tüm Filmler",
  "Yerli Sinema",
  "Yeşilçam Klasikleri",
  "Yabancı Sinema",
  "Klasik Yabancı Filmler",
  "Dijital Platformlar",
] as const;

const PLATFORM_SUBCATEGORIES = [
  "Tümü",
  "Netflix",
  "Disney+",
  "Prime Video",
  "HBO",
  "Tabii TV",
  "BluTV",
  "Gain",
  "TOD",
  "Exxen",
  "PuhuTV",
] as const;

const FOREIGN_SUBCATEGORIES = [
  "Tümü",
  "Aksiyon",
  "Bilim Kurgu",
  "Dram",
  "Suç",
  "Macera",
  "Gerilim",
  "Komedi",
  "Korku",
  "Fantastik",
  "Animasyon",
  "Tarih & Savaş",
  "Gizem",
] as const;

const YERLI_SUBCATEGORIES = [
  "Tümü",
  "Komedi",
  "Dram",
  "Aksiyon",
  "Romantik",
  "Macera",
  "Tarih",
  "Polisiye",
  "Bilim Kurgu",
] as const;

function isPlatformMovie(m: Media): boolean {
  return /netflix|hbo|tabii|blutv|disney|gain|gaİn|\btod\b|prime\s*video|exxen|puhu\s*tv/i.test(
    `${m.subCategory || ""} ${m.channelGroup || ""}`,
  );
}

function isForeignMovie(m: Media): boolean {
  if (m.isForeign) return true;
  const sub = (m.subCategory || "").toLowerCase();
  if (sub.includes("yabancı")) return true;
  if (/^baba(\s*2|\s*\(1972\))?$/i.test(m.title.trim()) && (m.year === 1972 || m.year === 1974 || /fastplay\.mom/i.test(m.video || ""))) {
    return true;
  }
  return /interstellar|inception|dark knight|gladiator|matrix|shawshank|godfather|pulp fiction|fight club|general|nosferatu|sherlock|stranger|detour|carnival|scarlet|cyrano|bunny|sintel|metropolis|night of the living dead|charade|his girl friday|39 steps|haunted hill|little shop|my man godfrey|plan 9|last man on earth|doa|tears of steel|gulliver|popeye|ingress|attraction|drinkwater|cemetery junction|soldiers of fortune|point of entry|ten inch hero|5th passenger|tara road|lower learning|expat|transmission|lost bus|kayıp otobüs|takip 2|şeytan marka giyer 2|humint|elizabeth smart|mortal kombat|heartstopper|elize:|kâinatın hâkimleri|is god is|korkunç bir film|toksik bir aşk|nasil katil olunur|kış ortası tatili|bir mil: ikinci/i.test(
    m.title,
  );
}

function isClassicForeignMovie(m: Media): boolean {
  if (!isForeignMovie(m)) return false;
  const sub = `${m.subCategory || ""} ${m.genre || ""}`.toLowerCase();
  if (sub.includes("klasik")) return true;
  if (
    /jungle book|sobibor|abraham lincoln|kansas city confidential|pied piper|fareli köyün|mclintock|ölüme giden yol|dressed to kill|fast and the furious \(1955\)/i.test(
      m.title,
    )
  ) {
    return true;
  }
  return Boolean(m.year && m.year < 1990);
}

function isYesilcamMovie(m: Media): boolean {
  if (isForeignMovie(m)) return false;
  const titleLower = m.title.toLowerCase();
  const hay = [m.subCategory || "", m.genre || "", ...(m.genres || []), m.description || ""]
    .join(" ")
    .toLowerCase();
  return (
    hay.includes("yeşilçam") ||
    hay.includes("yesilcam") ||
    /hababam|tosun|süt|şaban|kibar|çöpçü|neşeli|şekerpare|selvi boylum|kapıcılar|davaro|dokunmayın|züğürt|dütdüt/i.test(
      titleLower,
    ) ||
    Boolean(m.year && m.year < 1990)
  );
}

function isEducationMovie(m: Media): boolean {
  if (m.subCategory === "Eğitim" || m.subCategory === "Belgesel" || m.subCategory === "Yabancı Belgesel") {
    return true;
  }
  if (m.streamId && (m.streamId.startsWith("edu-film-") || m.streamId.startsWith("edu-yt-") || m.streamId.startsWith("doc-yt-"))) {
    return true;
  }
  return false;
}

function moviePlayabilityRank(m: Media): number {
  const u = (m.video || "").toLowerCase();
  if (/archive\.org|rumble\.com|rumble\.cloud/.test(u)) return 0;
  if (/fastplay\.mom/.test(u) && m.playbackUrl && /^https?:\/\//i.test(m.playbackUrl)) return 0;
  if (/youtube\.com|youtu\.be/.test(u)) return 1;
  if (/fastplay\.mom|pilavyerplay\.top|puhu-p3\.mncdn\.com|hotstream\.club/.test(u)) return 3;
  return 2;
}

const PLATFORM_ROW_DEFS = [
  { id: "netflix", label: "Netflix Filmleri", target: "Netflix" as const, re: /netflix/i, badge: "text-red-300 border-red-500/30 bg-red-500/15" },
  { id: "hbo", label: "Max / HBO Filmleri", target: "HBO" as const, re: /hbo|max\s*\/\s*hbo/i, badge: "text-indigo-300 border-indigo-500/30 bg-indigo-500/15" },
  { id: "disney", label: "Disney+ Filmleri", target: "Disney+" as const, re: /disney/i, badge: "text-sky-300 border-sky-500/30 bg-sky-500/15" },
  { id: "prime", label: "Prime Video Filmleri", target: "Prime Video" as const, re: /prime\s*video|amazon/i, badge: "text-cyan-300 border-cyan-500/30 bg-cyan-500/15" },
  { id: "tabii", label: "Tabii TV Filmleri", target: "Tabii TV" as const, re: /tabii/i, badge: "text-emerald-300 border-emerald-500/30 bg-emerald-500/15" },
  { id: "blutv", label: "BluTV Filmleri", target: "BluTV" as const, re: /blutv/i, badge: "text-blue-300 border-blue-500/30 bg-blue-500/15" },
  { id: "gain", label: "Gain Filmleri", target: "Gain" as const, re: /gain|gaİn/i, badge: "text-fuchsia-300 border-fuchsia-500/30 bg-fuchsia-500/15" },
  { id: "tod", label: "TOD / beIN Filmleri", target: "TOD" as const, re: /\btod\b/i, badge: "text-violet-300 border-violet-500/30 bg-violet-500/15" },
  { id: "exxen", label: "Exxen Filmleri", target: "Exxen" as const, re: /exxen/i, badge: "text-amber-300 border-amber-500/30 bg-amber-500/15" },
  { id: "puhu", label: "PuhuTV Filmleri", target: "PuhuTV" as const, re: /puhu\s*tv/i, badge: "text-pink-300 border-pink-500/30 bg-pink-500/15" },
];

export function MovieView({ focusedKey, registerRef, onPick, streams, getEnrichment }: Props) {
  const [mainCat, setMainCat] = useState<(typeof MAIN_CATEGORIES)[number]>("Tüm Filmler");
  const [yerliSubCat, setYerliSubCat] = useState<(typeof YERLI_SUBCATEGORIES)[number]>("Tümü");
  const [foreignSubCat, setForeignSubCat] = useState<(typeof FOREIGN_SUBCATEGORIES)[number]>("Tümü");
  const [platformSubCat, setPlatformSubCat] = useState<(typeof PLATFORM_SUBCATEGORIES)[number]>("Tümü");
  const [shown, setShown] = useState(60);

  useEffect(() => {
    setShown(60);
  }, [mainCat, yerliSubCat, foreignSubCat, platformSubCat]);

  // Filter movies: strictly VOD movies (exclude live .m3u8 channels, trailers/snippets, TGTV, and Education/Doc content) + deduplicate identical titles
  const movies = useMemo(() => {
    const snippetRe = /fragman|trailer|teaser|\bkesit\b|\bklip\b|özel videosu/i;
    const dedup = new Map<string, Media>();
    for (const s of streams) {
      if (s.category !== "Movies") continue;
      if (s.id === "tgtv-official-channel") continue;
      if (/^tg\s*nexora\s*tv$/i.test((s.title || "").trim())) continue;
      if (/\.m3u8(\?|$)/i.test(s.sourceUrl || "")) continue;
      if (snippetRe.test(s.title)) continue;
      const m = streamToMedia(s);
      if (isEducationMovie(m)) continue;
      const normTitle = m.title
        .toLowerCase()
        .replace(/ı/g, "i")
        .replace(/ğ/g, "g")
        .replace(/ü/g, "u")
        .replace(/ş/g, "s")
        .replace(/ö/g, "o")
        .replace(/ç/g, "c")
        .replace(/[^a-z0-9]+/g, "")
        .trim();
      const key = `${normTitle}:${m.year || ""}`;
      const existing = dedup.get(key);
      if (!existing) {
        dedup.set(key, m);
      } else {
        const existingScore = (isPlatformMovie(existing) ? 2 : 0) + (existing.poster ? 1 : 0);
        const curScore = (isPlatformMovie(m) ? 2 : 0) + (m.poster ? 1 : 0);
        if (curScore > existingScore) dedup.set(key, m);
      }
    }
    return Array.from(dedup.values());
  }, [streams]);

  const categorizedSections = useMemo(() => {
    const sortByPlayable = (list: Media[]) =>
      list.slice().sort((a, b) => moviePlayabilityRank(a) - moviePlayabilityRank(b));

    const platform = sortByPlayable(movies.filter((m) => isPlatformMovie(m)));
    const nonPlatform = movies.filter((m) => !isPlatformMovie(m));
    const yerli = sortByPlayable(nonPlatform.filter((m) => !isForeignMovie(m) && !isYesilcamMovie(m)));
    const yesilcam = nonPlatform
      .filter((m) => isYesilcamMovie(m))
      .sort((a, b) => moviePlayabilityRank(a) - moviePlayabilityRank(b) || (a.year || 1975) - (b.year || 1975));
    const modernForeign = nonPlatform
      .filter((m) => isForeignMovie(m) && !isClassicForeignMovie(m))
      .sort((a, b) => moviePlayabilityRank(a) - moviePlayabilityRank(b) || (b.year || 2020) - (a.year || 2020));
    const classicForeign = nonPlatform
      .filter((m) => isClassicForeignMovie(m))
      .sort((a, b) => moviePlayabilityRank(a) - moviePlayabilityRank(b) || (a.year || 1950) - (b.year || 1950));

    const platformRows = PLATFORM_ROW_DEFS.map((p) => ({
      id: `plat-${p.id}`,
      mainCatTarget: "Dijital Platformlar" as const,
      platformSubTarget: p.target,
      title: p.label,
      badgeColor: p.badge,
      items: platform.filter((m) => p.re.test(`${m.subCategory || ""} ${m.channelGroup || ""} ${m.genre || ""}`)),
    })).filter((row) => row.items.length > 0);

    return [
      { id: "yerli", mainCatTarget: "Yerli Sinema" as const, platformSubTarget: undefined, title: "Yerli Sinema", badgeColor: "text-amber-300 border-amber-500/30 bg-amber-500/15", items: yerli },
      { id: "yesilcam", mainCatTarget: "Yeşilçam Klasikleri" as const, platformSubTarget: undefined, title: "Yeşilçam Klasikleri", badgeColor: "text-emerald-300 border-emerald-500/30 bg-emerald-500/15", items: yesilcam },
      ...platformRows,
      { id: "yabanci", mainCatTarget: "Yabancı Sinema" as const, platformSubTarget: undefined, title: "Yabancı Sinema", badgeColor: "text-rose-300 border-rose-500/30 bg-rose-500/15", items: modernForeign },
      { id: "klasik-yabanci", mainCatTarget: "Klasik Yabancı Filmler" as const, platformSubTarget: undefined, title: "Klasik Yabancı Filmler", badgeColor: "text-sky-300 border-sky-500/30 bg-sky-500/15", items: classicForeign },
    ];
  }, [movies]);

  const sectionById = (id: string) => categorizedSections.find((s) => s.id === id)?.items || [];

  const filteredMovies = useMemo(() => {
    if (mainCat === "Tüm Filmler") return movies;

    if (mainCat === "Yeşilçam Klasikleri") {
      return sectionById("yesilcam");
    }

    if (mainCat === "Klasik Yabancı Filmler") {
      return sectionById("klasik-yabanci");
    }

    if (mainCat === "Yerli Sinema") {
      const yerliList = sectionById("yerli");
      if (yerliSubCat === "Tümü") return yerliList;

      return yerliList.filter((m) => {
        const text = [m.title, m.genre || "", ...(m.genres || []), m.subCategory || "", m.description || ""].join(" ").toLowerCase();
        if (yerliSubCat === "Komedi") return /komedi|güldürü|kolpaçino|gora|arog|yahşi|düğün|çalgı|vizontele|hokkabaz/i.test(text);
        if (yerliSubCat === "Dram") return /dram|drama|ağlatan|babam|kış uykusu|kelebeğin|masumiyet|ayla/i.test(text);
        if (yerliSubCat === "Aksiyon") return /aksiyon|action|vadi|dağ|nefes|av|panzehir|börü/i.test(text);
        if (yerliSubCat === "Romantik") return /romantik|aşk|sevgi|incir|ıssız/i.test(text);
        if (yerliSubCat === "Macera") return /macera|yolculuk|hazine|av/i.test(text);
        if (yerliSubCat === "Tarih") return /tarih|osmanlı|fetih|çanakkale|1453|cumhuriyet/i.test(text);
        if (yerliSubCat === "Polisiye") return /polisiye|cinayet|behzat|suç|komiser/i.test(text);
        if (yerliSubCat === "Bilim Kurgu") return /bilim|kurgu|uzay|gora|arog/i.test(text);
        return true;
      });
    }

    if (mainCat === "Yabancı Sinema") {
      const foreignList = sectionById("yabanci");
      if (foreignSubCat === "Tümü") return foreignList;

      return foreignList.filter((m) => {
        const text = [m.title, m.genre || "", ...(m.genres || []), m.subCategory || "", m.description || ""].join(" ").toLowerCase();
        if (foreignSubCat === "Aksiyon") return /aksiyon|action|knight|matrix|gladiator|soldiers|attraction|expat|transmission/i.test(text);
        if (foreignSubCat === "Bilim Kurgu") return /bilim|kurgu|sci-fi|uzay|interstellar|inception|matrix|ingress|first contact|attraction|passenger|being/i.test(text);
        if (foreignSubCat === "Dram") return /dram|drama|shawshank|cemetery|drinkwater|tara road|ten inch/i.test(text);
        if (foreignSubCat === "Suç") return /suç|crime|point of entry|expat|godfather/i.test(text);
        if (foreignSubCat === "Macera") return /macera|adventure|yolculuk|gladiator|soldiers|attraction/i.test(text);
        if (foreignSubCat === "Gerilim") return /gerilim|thriller|point of entry|passenger|transmission|expat|ingress/i.test(text);
        if (foreignSubCat === "Komedi") return /komedi|comedy|cemetery|drinkwater|ten inch|lower learning/i.test(text);
        if (foreignSubCat === "Korku") return /korku|horror|first contact|passenger/i.test(text);
        if (foreignSubCat === "Fantastik") return /fantastik|fantasy|sintel/i.test(text);
        if (foreignSubCat === "Animasyon") return /animasyon|animation|big buck bunny|sintel/i.test(text);
        if (foreignSubCat === "Tarih & Savaş") return /tarih|savaş|war|history|gladiator/i.test(text);
        if (foreignSubCat === "Gizem") return /gizem|mystery|ingress|point of entry|being/i.test(text);
        return true;
      });
    }

    if (mainCat === "Dijital Platformlar") {
      const platMovies = movies
        .filter((m) => isPlatformMovie(m))
        .sort((a, b) => moviePlayabilityRank(a) - moviePlayabilityRank(b));
      if (platformSubCat === "Tümü") return platMovies;
      const target = platformSubCat.toLowerCase();
      return platMovies.filter((m) => {
        const sub = `${m.subCategory || ""} ${m.channelGroup || ""} ${m.genre || ""}`.toLowerCase();
        if (target === "tod") return /\btod\b/i.test(sub);
        if (target === "tabii tv") return sub.includes("tabii");
        if (target === "prime video") return /prime\s*video|amazon/i.test(sub);
        if (target === "hbo") return /hbo|max\s*\/\s*hbo/i.test(sub);
        if (target === "puhutv") return /puhu\s*tv/i.test(sub);
        return sub.includes(target);
      });
    }

    return movies;
  }, [movies, categorizedSections, mainCat, yerliSubCat, foreignSubCat, platformSubCat]);

  let cardCounter = 0;

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Main Categories Bar */}
      <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-r from-amber-950/40 via-neutral-900/80 to-black p-5 md:p-6 backdrop-blur shadow-[0_10px_35px_rgba(0,0,0,0.6)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 shadow-lg shadow-amber-900/40 border border-amber-300/40">
              <Film className="h-6 w-6 text-black stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-xl md:text-2xl font-black uppercase tracking-wider text-white">
                  Film Dünyası
                </h1>
                <span className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-black uppercase tracking-wider text-amber-300 border border-amber-500/30">
                  {filteredMovies.length} Film
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 md:text-sm">
                Yerli sinema yapımları, Yeşilçam klasikleri ve yabancı sinema filmleri kategorilere ayrılmış halde.
              </p>
            </div>
          </div>
        </div>

        {/* Main Category Tabs */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {MAIN_CATEGORIES.map((cat) => {
            const active = mainCat === cat;
            return (
              <button
                key={cat}
                onClick={() => setMainCat(cat)}
                className={`rounded-xl px-4 py-2.5 text-xs font-black transition-all md:text-sm tracking-wide ${
                  active
                    ? "bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 text-black shadow-[0_4px_20px_rgba(245,158,11,0.5)] ring-2 ring-white/30 scale-105"
                    : "bg-white/5 text-white/80 hover:bg-white/15 hover:text-white border border-white/10 hover:border-amber-500/30"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* Yerli Sinema Subcategories */}
        {mainCat === "Yerli Sinema" && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
            <span className="text-xs font-bold text-amber-400/90 mr-1 uppercase tracking-wider">Yerli Türler:</span>
            {YERLI_SUBCATEGORIES.map((sub) => {
              const active = yerliSubCat === sub;
              return (
                <button
                  key={sub}
                  onClick={() => setYerliSubCat(sub)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-amber-500 text-black shadow-md shadow-amber-900/40"
                      : "bg-white/5 text-white/70 hover:bg-white/15 hover:text-white border border-white/10"
                  }`}
                >
                  {sub}
                </button>
              );
            })}
          </div>
        )}

        {/* Foreign Cinema Subcategories */}
        {mainCat === "Yabancı Sinema" && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
            <span className="text-xs font-bold text-rose-400/90 mr-1 uppercase tracking-wider">Yabancı Türler:</span>
            {FOREIGN_SUBCATEGORIES.map((sub) => {
              const active = foreignSubCat === sub;
              return (
                <button
                  key={sub}
                  onClick={() => setForeignSubCat(sub)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-rose-600 text-white shadow-md shadow-rose-900/40"
                      : "bg-white/5 text-white/70 hover:bg-white/15 hover:text-white border border-white/10"
                  }`}
                >
                  {sub}
                </button>
              );
            })}
          </div>
        )}

        {/* Digital Platform Subcategories */}
        {mainCat === "Dijital Platformlar" && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
            <span className="text-xs font-bold text-purple-400/90 mr-1 uppercase tracking-wider">Platformlar:</span>
            {PLATFORM_SUBCATEGORIES.map((sub) => {
              const active = platformSubCat === sub;
              return (
                <button
                  key={sub}
                  onClick={() => setPlatformSubCat(sub)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-purple-600 text-white shadow-md shadow-purple-900/40"
                      : "bg-white/5 text-white/70 hover:bg-white/15 hover:text-white border border-white/10"
                  }`}
                >
                  {sub}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Categorized Sections when "Tüm Filmler" is selected, or filtered Grid */}
      {mainCat === "Tüm Filmler" ? (
        <div className="space-y-10">
          {categorizedSections.map((sec) => {
            if (sec.items.length === 0) return null;
            const preview = sec.items.slice(0, 14);
            return (
              <section key={sec.id} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-7 w-1.5 rounded-full bg-gradient-to-b from-amber-400 to-orange-600" />
                    <h2 className="text-lg font-black tracking-tight text-white md:text-xl">
                      {sec.title}
                    </h2>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black ${sec.badgeColor}`}>
                      {sec.items.length} İçerik
                    </span>
                  </div>
                  {sec.items.length > preview.length && (
                    <button
                      type="button"
                      onClick={() => {
                        if (sec.platformSubTarget) {
                          setPlatformSubCat(sec.platformSubTarget);
                        }
                        setMainCat(sec.mainCatTarget);
                      }}
                      className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-amber-300 transition hover:bg-white/10"
                    >
                      Tümünü Gör ({sec.items.length}) →
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7">
                  {preview.map((m) => {
                    const fk = `movie-card-${cardCounter++}`;
                    const en = getEnrichment ? getEnrichment(m.title) : null;
                    return (
                      <PosterCard
                        key={m.id}
                        media={m}
                        focused={focusedKey === fk}
                        registerRef={(el) => registerRef(fk, el)}
                        focusKey={fk}
                        onPick={onPick}
                        posterOverride={en?.posterUrl}
                      />
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : filteredMovies.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-12 text-center text-white/60">
          Bu kategoride henüz film bulunmuyor.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7">
            {filteredMovies.slice(0, shown).map((m) => {
              const fk = `movie-card-${cardCounter++}`;
              const en = getEnrichment ? getEnrichment(m.title) : null;
              return (
                <PosterCard
                  key={m.id}
                  media={m}
                  focused={focusedKey === fk}
                  registerRef={(el) => registerRef(fk, el)}
                  focusKey={fk}
                  onPick={onPick}
                  posterOverride={en?.posterUrl}
                />
              );
            })}
          </div>
          {filteredMovies.length > shown && (
            <button
              onClick={() => setShown((n) => n + 60)}
              className="mt-6 w-full rounded-2xl bg-white/10 px-5 py-3.5 text-sm font-black text-white transition hover:bg-white/15"
            >
              Daha fazla göster ({filteredMovies.length - shown} film daha)
            </button>
          )}
        </>
      )}
    </div>
  );
}
