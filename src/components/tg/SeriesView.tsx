import { useEffect, useMemo, useState } from "react";
import { streamToMedia } from "@/lib/stream-client";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { PosterCard } from "./PosterCard";
import { Clapperboard, Play, X, Clock, Calendar, CheckCircle2, Tv, Globe, Sparkles } from "lucide-react";
import { getEpisodesForSeries, preloadFullEpisodes, type SeriesEpisode } from "@/data/seriesEpisodes";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
  getEnrichment?: (title: string) => { posterUrl?: string; backdropUrl?: string } | null | undefined;
  initialOrigin?: "all" | "local" | "foreign" | "platform";
  initialSubFilter?: ChannelFilter;
};

type OriginFilter = "all" | "local" | "foreign" | "platform";

type ChannelFilter =
  | "Tümü"
  | "Kanal D"
  | "Show TV"
  | "Star TV"
  | "ATV"
  | "TRT 1"
  | "NOW"
  | "Efsaneler"
  | "Yabancı Dizi"
  | "Netflix"
  | "HBO"
  | "Tabii TV"
  | "BluTV"
  | "Disney+"
  | "Gain"
  | "TOD";

const SERIES_GROUP_SECTIONS: { id: string; subFilterTarget: ChannelFilter; title: string; match: (s: UserStream) => boolean }[] = [
  { id: "kanald", subFilterTarget: "Kanal D", title: "Kanal D Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("kanal d") },
  { id: "show", subFilterTarget: "Show TV", title: "Show TV Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("show") },
  { id: "atv", subFilterTarget: "ATV", title: "ATV Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("atv") },
  { id: "now", subFilterTarget: "NOW", title: "NOW TV Dizileri", match: (s) => /now|fox/i.test(`${s.channelGroup || ""} ${s.subCategory || ""}`) },
  { id: "star", subFilterTarget: "Star TV", title: "Star TV Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("star") },
  { id: "trt1", subFilterTarget: "TRT 1", title: "TRT 1 Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("trt 1") },
  { id: "efsaneler", subFilterTarget: "Efsaneler", title: "Efsane Diziler", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("efsane") },
  { id: "yabanci", subFilterTarget: "Yabancı Dizi", title: "Yabancı Diziler", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("yabancı") },
  { id: "netflix", subFilterTarget: "Netflix", title: "Netflix Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("netflix") },
  { id: "hbo", subFilterTarget: "HBO", title: "HBO Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("hbo") },
  { id: "tabii", subFilterTarget: "Tabii TV", title: "Tabii TV Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("tabii") },
  { id: "blutv", subFilterTarget: "BluTV", title: "BluTV Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("blutv") },
  { id: "disney", subFilterTarget: "Disney+", title: "Disney+ Dizileri", match: (s) => `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase().includes("disney") },
  { id: "gain", subFilterTarget: "Gain", title: "Gain Dizileri", match: (s) => /gain|gaİn/i.test(`${s.channelGroup || ""} ${s.subCategory || ""}`) },
  { id: "tod", subFilterTarget: "TOD", title: "TOD Dizileri", match: (s) => /\btod\b/i.test(`${s.channelGroup || ""} ${s.subCategory || ""}`) },
];

function normalizeSeriesKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s*[-–—:]?\s*s\d{1,2}\s*e\d{1,3}.*$/i, "")
    .replace(/\s*[-–—:]?\s*\d{1,2}\s*\.\s*sezon.*$/i, "")
    .replace(/\s*[-–—:]?\s*\d{1,3}\s*\.\s*bölüm.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getStreamSeriesTitle(s: UserStream): string {
  if (s.seriesTitle && s.seriesTitle.trim()) return s.seriesTitle.trim();
  return s.title
    .replace(/\s*[-–—:]?\s*s\d{1,2}\s*e\d{1,3}.*$/i, "")
    .replace(/\s*[-–—:]?\s*\d{1,2}\s*\.\s*sezon.*$/i, "")
    .replace(/\s*[-–—:]?\s*\d{1,3}\s*\.\s*bölüm.*$/i, "")
    .trim();
}

function groupSeriesStreams(items: UserStream[]): { representative: UserStream; title: string; key: string; episodes: UserStream[] }[] {
  const map = new Map<string, { title: string; episodes: UserStream[] }>();
  for (const s of items) {
    const title = getStreamSeriesTitle(s) || s.title;
    const key = normalizeSeriesKey(title);
    if (!key) continue;
    const existing = map.get(key);
    if (existing) {
      existing.episodes.push(s);
    } else {
      map.set(key, { title, episodes: [s] });
    }
  }
  return Array.from(map.entries()).map(([key, bucket]) => {
    const sorted = [...bucket.episodes].sort((a, b) => {
      const sa = Number(a.season || 1);
      const sb = Number(b.season || 1);
      if (sa !== sb) return sa - sb;
      return Number(a.episode || 1) - Number(b.episode || 1);
    });
    const bestPoster = sorted.find((e) => e.posterUrl && !e.posterUrl.includes("Neon_Krom")) || sorted[0];
    const rep: UserStream = {
      ...sorted[0],
      title: bucket.title,
      seriesTitle: bucket.title,
      posterUrl: bestPoster?.posterUrl || sorted[0].posterUrl,
      description: sorted.find((e) => e.description && e.description.length > 20)?.description || sorted[0].description,
    };
    return { representative: rep, title: bucket.title, key, episodes: sorted };
  });
}

function toGroupedMedia(group: { representative: UserStream; title: string; episodes: UserStream[] }): Media {
  const base = streamToMedia(group.representative);
  return {
    ...base,
    title: group.title,
    seriesTitle: group.title,
    duration: group.episodes.length > 1 ? `${group.episodes.length} Bölüm` : base.duration,
  };
}

export function SeriesView({ focusedKey, registerRef, onPick, streams, getEnrichment, initialOrigin = "all", initialSubFilter = "Tümü" }: Props) {
  const [origin, setOrigin] = useState<OriginFilter>(initialOrigin);
  const [selectedSubFilter, setSelectedSubFilter] = useState<ChannelFilter>(initialSubFilter);
  const [activeSeriesModal, setActiveSeriesModal] = useState<Media | null>(null);
  const [episodePage, setEpisodePage] = useState(0);
  const [shown, setShown] = useState(60);
  const [episodesVersion, setEpisodesVersion] = useState(0);

  useEffect(() => {
    preloadFullEpisodes().then((loaded) => {
      if (loaded) setEpisodesVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    setOrigin(initialOrigin);
    setSelectedSubFilter(initialSubFilter || "Tümü");
    setShown(60);
  }, [initialOrigin, initialSubFilter]);

  // Get all playable items in category === "Series" (hide dead external preview proxies)
  const seriesStreams = useMemo(() => {
    return streams.filter(
      (s) =>
        s.category === "Series" &&
        !(s.sourceUrl || "").includes("ais-dev-huuxdzemgo7ekmtcd74fbq"),
    );
  }, [streams]);

  // Index all real episodes by normalized series key so the modal always shows real episodes
  const realEpisodesByKey = useMemo(() => {
    const map = new Map<string, UserStream[]>();
    for (const s of seriesStreams) {
      const key = normalizeSeriesKey(getStreamSeriesTitle(s));
      if (!key) continue;
      const list = map.get(key) || [];
      list.push(s);
      map.set(key, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => {
        const sa = Number(a.season || 1);
        const sb = Number(b.season || 1);
        if (sa !== sb) return sa - sb;
        return Number(a.episode || 1) - Number(b.episode || 1);
      });
    }
    return map;
  }, [seriesStreams]);

  // Filter by origin: all, local (Turkish), foreign, platform
  const originFiltered = useMemo(() => {
    return seriesStreams.filter((s) => {
      const isFor = s.isForeign || s.country === "ABD" || (s.country && s.country !== "Türkiye" && s.country !== "Turkey");
      const hayPlat = `${s.channelGroup || ""} ${s.subCategory || ""}`.toLowerCase();
      const isPlat = /netflix|hbo|tabii|blutv|disney|gain|gaİn|\btod\b/i.test(hayPlat);

      if (origin === "local") return !isFor;
      if (origin === "foreign") return isFor;
      if (origin === "platform") return isPlat;
      return true;
    });
  }, [seriesStreams, origin]);

  // Sub-filter by specific channel / network / platform and group episodes into unique series cards
  const finalFiltered = useMemo(() => {
    const matching =
      selectedSubFilter === "Tümü"
        ? originFiltered
        : originFiltered.filter((s) => {
            const grp = (s.channelGroup || "").toLowerCase();
            const sub = (s.subCategory || "").toLowerCase();
            const target = selectedSubFilter.toLowerCase();

            if (target === "now") {
              return grp.includes("now") || grp.includes("fox") || sub.includes("now") || sub.includes("fox");
            }
            if (target === "efsaneler") {
              return grp.includes("efsane") || sub.includes("efsane");
            }
            if (target === "yabancı dizi") {
              return grp.includes("yabancı") || sub.includes("yabancı") || Boolean(s.isForeign && !/netflix|hbo|disney/i.test(`${grp} ${sub}`));
            }
            if (target === "netflix") {
              return grp.includes("netflix") || sub.includes("netflix");
            }
            if (target === "hbo") {
              return grp.includes("hbo") || sub.includes("hbo");
            }
            if (target === "tabii tv" || target === "tabii") {
              return grp.includes("tabii") || sub.includes("tabii");
            }
            if (target === "blutv") {
              return grp.includes("blutv") || sub.includes("blutv");
            }
            if (target === "disney+" || target === "disney") {
              return grp.includes("disney") || sub.includes("disney");
            }
            if (target === "gain") {
              return grp.includes("gain") || sub.includes("gain") || grp.includes("gaİn") || sub.includes("gaİn");
            }
            if (target === "tod") {
              return /\btod\b/i.test(grp) || /\btod\b/i.test(sub);
            }
            return grp.includes(target) || sub.includes(target);
          });

    return groupSeriesStreams(matching).map(toGroupedMedia);
  }, [originFiltered, selectedSubFilter]);

  const groupedSections = useMemo(() => {
    const usedIds = new Set<string>();
    const sections = SERIES_GROUP_SECTIONS.map((sec) => {
      const matched = originFiltered.filter((s) => {
        if (usedIds.has(s.id)) return false;
        if (sec.match(s)) {
          usedIds.add(s.id);
          return true;
        }
        return false;
      });
      return { id: sec.id, subFilterTarget: sec.subFilterTarget, title: sec.title, items: groupSeriesStreams(matched).map(toGroupedMedia) };
    }).filter((sec) => sec.items.length > 0);

    const remaining = originFiltered.filter((s) => !usedIds.has(s.id));
    if (remaining.length > 0) {
      sections.push({ id: "diger", subFilterTarget: "Tümü" as ChannelFilter, title: "Diğer Diziler", items: groupSeriesStreams(remaining).map(toGroupedMedia) });
    }
    return sections;
  }, [originFiltered]);

  // When a series card is clicked, open the episode selector modal
  const handleSeriesCardClick = (m: Media) => {
    setEpisodePage(0);
    setActiveSeriesModal(m);
  };

  const handlePlayEpisode = (series: Media, episode: SeriesEpisode & { streamId?: string }) => {
    const episodeMedia: Media = {
      ...series,
      streamId: episode.streamId || series.streamId,
      title: `${series.title} — ${episode.title}`,
      description: episode.description,
      video: episode.videoUrl,
      poster: episode.thumbnailUrl || series.poster,
      backdrop: episode.thumbnailUrl || series.backdrop,
      year: parseInt(episode.airDate || "2024", 10) || series.year,
      seriesTitle: series.title,
      episodeTitle: episode.title,
    };
    setActiveSeriesModal(null);
    onPick(episodeMedia);
  };

  if (seriesStreams.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-12 text-center text-white/60">
        Henüz hiç dizi eklenmemiş.
      </div>
    );
  }

  // Sub-filter buttons based on active origin
  const subFilterOptions: ChannelFilter[] =
    origin === "local"
      ? ["Tümü", "Kanal D", "Show TV", "Star TV", "ATV", "TRT 1", "NOW", "Efsaneler"]
      : origin === "foreign"
        ? ["Tümü", "Yabancı Dizi", "HBO", "Netflix", "Disney+"]
        : origin === "platform"
          ? ["Tümü", "Netflix", "HBO", "Tabii TV", "BluTV", "Disney+", "Gain", "TOD"]
          : ["Tümü", "Kanal D", "Show TV", "Star TV", "ATV", "TRT 1", "NOW", "Efsaneler", "Yabancı Dizi", "Netflix", "HBO", "Tabii TV", "BluTV", "Disney+", "Gain", "TOD"];

  let cardCounter = 0;

  return (
    <div className="space-y-6 pb-12">
      {/* Banner Bar with Network Pills & Origin Switch */}
      <div className="rounded-3xl border border-blue-500/30 bg-gradient-to-r from-blue-950/80 via-indigo-950/60 to-black p-6 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 via-indigo-600 to-cyan-500 shadow-[0_0_25px_rgba(59,130,246,0.7),inset_0_1px_2px_rgba(255,255,255,0.4)] shrink-0 border border-white/20">
              <Clapperboard className="h-7 w-7 text-white drop-shadow" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-black text-white sm:text-3xl tracking-tight drop-shadow-md">
                  {origin === "local" ? "Yerli Türk Dizileri" : origin === "foreign" ? "Yabancı Diziler" : origin === "platform" ? "Dijital Platformlar" : "Dizi Dünyası"}
                </h1>
                <span className="rounded-full bg-blue-500/20 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-blue-300 border border-blue-500/40 shadow-[0_0_12px_rgba(59,130,246,0.3)]">
                  {finalFiltered.length} Dizi
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                Kanal D, Show TV, ATV, NOW TV, Star TV, TRT 1, yabancı diziler ve dijital platform yapımları.
              </p>
            </div>
          </div>

          {/* Origin Switcher (Dizi Dünyası, Yerli, Yabancı, Platform) */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "all" as const, label: "Dizi Dünyası", icon: Clapperboard },
              { id: "local" as const, label: "Yerli Diziler", icon: Tv },
              { id: "foreign" as const, label: "Yabancı Diziler", icon: Globe },
              { id: "platform" as const, label: "Dijital Platformlar", icon: Sparkles },
            ].map((item) => {
              const active = origin === item.id;
              const Icon = item.icon;
              const fk = `series-origin-${item.id}`;
              return (
                <button
                  key={item.id}
                  ref={(el) => registerRef(fk, el)}
                  data-focus-key={fk}
                  tabIndex={-1}
                  onClick={() => {
                    setOrigin(item.id);
                    setSelectedSubFilter("Tümü");
                  }}
                  className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-black uppercase tracking-wider outline-none transition active:scale-95 border ${
                    active
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[0_0_20px_rgba(59,130,246,0.6)] border-cyan-400/50"
                      : focusedKey === fk
                        ? "neon-ring scale-105 bg-blue-600/30 text-white border-white/30"
                        : "bg-white/10 text-white/70 hover:bg-white/15 border-white/10"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Kanal / Ağ Filtreleri Barı */}
        <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center gap-2">
          {subFilterOptions.map((opt, i) => {
            const active = selectedSubFilter === opt;
            const fk = `series-sub-${i}`;
            return (
              <button
                key={opt}
                ref={(el) => registerRef(fk, el)}
                data-focus-key={fk}
                tabIndex={-1}
                onClick={() => setSelectedSubFilter(opt)}
                className={`relative rounded-xl px-4 py-2 text-xs font-black tracking-wide outline-none transition-all duration-200 border ${
                  active
                    ? "bg-gradient-to-r from-blue-500 to-cyan-500 text-white font-black shadow-[0_4px_15px_rgba(6,182,212,0.5),inset_0_1px_1px_rgba(255,255,255,0.4)] border-cyan-300 scale-105"
                    : focusedKey === fk
                      ? "neon-ring bg-white/20 text-white border-white/30"
                      : "bg-white/5 text-white/80 hover:bg-white/15 hover:text-white border-white/10 shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)]"
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      </div>

      {/* Series Sections (grouped when Tümü is selected, or filtered grid) */}
      <section>
        <div className="mb-4 flex items-center justify-between text-xs font-bold text-white/60">
          <span>{finalFiltered.length} Dizi Listeleniyor</span>
          <span>Bölüm seçmek için diziye tıklayın</span>
        </div>

        {selectedSubFilter === "Tümü" ? (
          <div className="space-y-10">
            {groupedSections.map((sec) => {
              const preview = sec.items.slice(0, 12);
              return (
                <div key={sec.id} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-7 w-1.5 rounded-full bg-gradient-to-b from-blue-400 to-cyan-500" />
                      <h2 className="text-lg font-black tracking-tight text-white md:text-xl">
                        {sec.title}
                      </h2>
                      <span className="rounded-full border border-blue-500/30 bg-blue-500/15 px-2.5 py-0.5 text-[11px] font-black text-blue-300">
                        {sec.items.length} Dizi
                      </span>
                    </div>
                    {sec.items.length > preview.length && sec.subFilterTarget !== "Tümü" && (
                      <button
                        type="button"
                        onClick={() => setSelectedSubFilter(sec.subFilterTarget)}
                        className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-cyan-300 transition hover:bg-white/10"
                      >
                        Tümünü Gör ({sec.items.length}) →
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {preview.map((media) => {
                      const fk = `series-card-${cardCounter++}`;
                      const isFocused = focusedKey === fk;
                      const en = getEnrichment ? getEnrichment(media.title) : null;
                      return (
                        <div key={media.id} className="relative group">
                          <PosterCard
                            media={media}
                            focused={isFocused}
                            registerRef={(el) => registerRef(fk, el)}
                            focusKey={fk}
                            onPick={() => handleSeriesCardClick(media)}
                            posterOverride={en?.posterUrl}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {finalFiltered.slice(0, shown).map((media, idx) => {
                const fk = `series-card-${idx}`;
                const isFocused = focusedKey === fk;
                const en = getEnrichment ? getEnrichment(media.title) : null;

                return (
                  <div key={media.id} className="relative group">
                    <PosterCard
                      media={media}
                      focused={isFocused}
                      registerRef={(el) => registerRef(fk, el)}
                      focusKey={fk}
                      onPick={() => handleSeriesCardClick(media)}
                      posterOverride={en?.posterUrl}
                    />
                  </div>
                );
              })}
            </div>
            {finalFiltered.length > shown && (
              <button
                onClick={() => setShown((n) => n + 60)}
                className="mt-6 w-full rounded-2xl bg-white/10 px-5 py-3.5 text-sm font-black text-white transition hover:bg-white/15"
              >
                Daha fazla göster ({finalFiltered.length - shown} dizi daha)
              </button>
            )}
          </>
        )}

        {finalFiltered.length === 0 && (
          <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-12 text-center text-white/60">
            Bu filtreye uygun dizi bulunamadı.
          </div>
        )}
      </section>

      {/* EPISODE SELECTOR MODAL */}
      {activeSeriesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => setActiveSeriesModal(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-4xl overflow-hidden rounded-3xl border border-purple-500/40 bg-gradient-to-b from-[#181124] to-[#0c0814] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div className="flex items-center gap-4">
                <img
                  src={activeSeriesModal.poster || "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"}
                  alt={activeSeriesModal.title}
                  onError={(e) => {
                    if (!e.currentTarget.src.includes("/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png")) {
                      e.currentTarget.src = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
                    }
                  }}
                  className="h-20 w-14 shrink-0 rounded-xl object-cover border border-purple-500/30"
                />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-black text-white md:text-2xl">
                      {activeSeriesModal.title}
                    </h2>
                    {activeSeriesModal.rating && (
                      <span className="rounded-lg bg-yellow-500/20 px-2 py-0.5 text-xs font-black text-yellow-300 border border-yellow-500/30">
                        ★ {activeSeriesModal.rating}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-white/70 md:text-sm">
                    {activeSeriesModal.description}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveSeriesModal(null)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-white/80 hover:bg-white/20 transition"
                title="Kapat"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Episode List */}
            {(() => {
              void episodesVersion;
              const modalKey = normalizeSeriesKey(activeSeriesModal.seriesTitle || activeSeriesModal.title);
              const realRows = realEpisodesByKey.get(modalKey) || [];
              const realEpisodes: (SeriesEpisode & { streamId?: string })[] = realRows.map((row, idx) => {
                const sNum = Number(row.season || 1);
                const eNum = Number(row.episode || idx + 1);
                const cleanedTitle = (row.title || "").replace(activeSeriesModal.title, "").replace(/^[\s\-–—:]+/, "").trim();
                const epTitle = cleanedTitle || `${sNum}. Sezon ${eNum}. Bölüm`;
                return {
                  id: row.id,
                  seriesId: activeSeriesModal.id,
                  streamId: row.id,
                  episodeNumber: eNum,
                  seasonNumber: sNum,
                  title: epTitle,
                  description: row.description || `${activeSeriesModal.title} — ${epTitle}`,
                  durationMinutes: 45,
                  videoUrl: row.sourceUrl,
                  thumbnailUrl: row.posterUrl || activeSeriesModal.poster,
                  airDate: row.releaseYear ? String(row.releaseYear) : undefined,
                };
              });
              const staticEpisodes = getEpisodesForSeries(
                activeSeriesModal.id,
                activeSeriesModal.title,
                activeSeriesModal.video,
                activeSeriesModal.poster
              );
              const seenUrls = new Set(realEpisodes.map((e) => e.videoUrl));
              const allEpisodes: (SeriesEpisode & { streamId?: string })[] = [
                ...realEpisodes,
                ...staticEpisodes.filter((e) => e.videoUrl && !seenUrls.has(e.videoUrl)),
              ];
              const pageSize = 30;
              const totalPages = Math.max(1, Math.ceil(allEpisodes.length / pageSize));
              const safePage = Math.min(episodePage, totalPages - 1);
              const visibleEpisodes = allEpisodes.slice(safePage * pageSize, (safePage + 1) * pageSize);

              return (
                <div className="mt-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-purple-300">
                    <span>BÖLÜMLER ({allEpisodes.length} Bölüm)</span>
                    <span>İzlemek istediğiniz bölüme tıklayın</span>
                  </div>

                  {totalPages > 1 && (
                    <div className="mb-3 flex flex-wrap items-center gap-1.5">
                      {Array.from({ length: totalPages }, (_, pageIdx) => {
                        const startEp = pageIdx * pageSize + 1;
                        const endEp = Math.min((pageIdx + 1) * pageSize, allEpisodes.length);
                        const active = safePage === pageIdx;
                        return (
                          <button
                            key={pageIdx}
                            onClick={() => setEpisodePage(pageIdx)}
                            className={`rounded-lg px-2.5 py-1 text-xs font-black transition ${
                              active
                                ? "bg-purple-500 text-white shadow"
                                : "bg-white/10 text-white/70 hover:bg-white/20 hover:text-white"
                            }`}
                          >
                            {startEp}-{endEp}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="max-h-[50vh] space-y-2.5 overflow-y-auto pr-1 scrollbar-hide">
                    {visibleEpisodes.map((ep) => (
                      <button
                        key={ep.id}
                        onClick={() => handlePlayEpisode(activeSeriesModal, ep)}
                        className="group flex w-full items-center gap-4 rounded-2xl border border-white/10 bg-white/5 p-3 text-left transition hover:border-purple-500/50 hover:bg-purple-950/30 active:scale-[0.99]"
                      >
                        <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl bg-black border border-white/10">
                          <img
                            src={ep.thumbnailUrl || activeSeriesModal.poster || "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"}
                            alt={ep.title}
                            loading="lazy"
                            onError={(e) => {
                              if (!e.currentTarget.src.includes("/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png")) {
                                e.currentTarget.src = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
                              }
                            }}
                            className="h-full w-full object-cover group-hover:scale-105 transition duration-300"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/40 group-hover:bg-purple-900/40 transition">
                            <Play className="h-6 w-6 fill-white text-white drop-shadow-md" />
                          </div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-black text-white group-hover:text-purple-200 transition">
                              {ep.title}
                            </span>
                            {ep.airDate && (
                              <span className="text-[10px] text-white/40">({ep.airDate})</span>
                            )}
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-white/60">
                            {ep.description}
                          </p>
                          <div className="mt-1 flex items-center gap-3 text-[10px] font-bold text-white/40">
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3" /> {ep.durationMinutes} dk
                            </span>
                            <span className="flex items-center gap-1 text-purple-400">
                              <CheckCircle2 className="h-3 w-3" /> Full HD
                            </span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
