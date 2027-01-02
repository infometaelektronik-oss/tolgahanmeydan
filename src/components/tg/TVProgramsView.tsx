import { useMemo, useState } from "react";
import { streamToMedia } from "@/lib/stream-client";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { getChannelLogo } from "@/lib/turkishChannelLogos";
import { Tv2, Play, X, Clock, CheckCircle2 } from "lucide-react";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
};

const PROGRAM_CATEGORIES = [
  "Tümü",
  "Haber",
  "Yarışma",
  "Gündüz Kuşağı",
  "Komedi & Show",
  "Sohbet & Yemek",
] as const;

const SERIES_EXCLUSION_RE =
  /çukur|kurtlar vadisi|ezel|arka sokaklar|yargı|bahar|yalı çapkını|kızılcık şerbeti|kuruluş osman|teşkilat|gönül dağı|inci taneleri|aşk-ı memnu|kuzey güney|muhteşem yüzyıl|behzat ç|vatanım sensin|medcezir|sefirin kızı|savaşçı|hercai/i;

type GroupedProgram = {
  key: string;
  title: string;
  subLabel: string;
  channelLabel: string;
  poster: string;
  backdrop: string | null;
  description: string;
  episodes: { stream: UserStream; media: Media; label: string; isDirect: boolean }[];
};

function isRawChannelLogoUrl(url?: string | null): boolean {
  if (!url) return true;
  return /\/assets\/channel-logos\//i.test(url) || /puhutv_logo_300x300/i.test(url);
}

function normalizeShowBaseTitle(raw: string): string {
  let t = (raw || "").trim();
  t = t.replace(/\s*\(Sadece YouTube'da!\)\s*/gi, "");
  t = t.replace(/\s*[-–—|:]\s*(İzle|izle|Tek Parça|Full|HD|Canlı|Bölüm).*$/i, "");
  t = t.replace(/\s+\d+\.\s*Sezon.*$/i, "");
  t = t.replace(/\s+\d+\.\s*Bölüm.*$/i, "");
  t = t.replace(/\s+Bölüm\s*\d+.*$/i, "");
  t = t.replace(/\s+\d{1,2}[./-]\d{1,2}[./-]\d{2,4}.*$/i, "");
  t = t.replace(/\s*\?\s*$/, "").trim();
  // Group "Son dakika haberleri - Ekonomi - Siyaset - Gündem" cleanly
  if (/son dakika haber/i.test(t)) return "Son Dakika Haberleri";
  if (/kanal d ana haber/i.test(t)) return "Kanal D Ana Haber";
  if (/kanal d haber hafta sonu/i.test(t)) return "Kanal D Haber Hafta Sonu";
  if (/kim milyoner olmak [iıİI]ster/i.test(t)) return "Kim Milyoner Olmak İster";
  if (/çok güzel hareketler\s*2/i.test(t)) return "Çok Güzel Hareketler 2";
  if (/çok güzel hareketler/i.test(t)) return "Çok Güzel Hareketler";
  if (/güldür güldür/i.test(t)) return "Güldür Güldür Show";
  if (/masterchef/i.test(t)) return "MasterChef Türkiye";
  if (/survivor/i.test(t)) return "Survivor";
  if (/beyaz show/i.test(t)) return "Beyaz Show";
  if (/konuşanlar/i.test(t)) return "Konuşanlar";
  return t || raw;
}

function foldKey(s: string): string {
  return s
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function resolveProgramVisual(
  title: string,
  channelLabel: string,
  posterCandidate?: string | null,
  backdropCandidate?: string | null,
): { poster: string; backdrop: string | null } {
  const realBackdrop = backdropCandidate && !isRawChannelLogoUrl(backdropCandidate) ? backdropCandidate : null;
  const realPoster = posterCandidate && !isRawChannelLogoUrl(posterCandidate) ? posterCandidate : null;
  const brandLogo =
    getChannelLogo(channelLabel, null, false) ||
    getChannelLogo(title, null, false) ||
    posterCandidate ||
    "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
  return {
    poster: realPoster || brandLogo,
    backdrop: realBackdrop || realPoster,
  };
}

export function TVProgramsView({ focusedKey, registerRef, onPick, streams }: Props) {
  const [selectedCat, setSelectedCat] = useState<(typeof PROGRAM_CATEGORIES)[number]>("Tümü");
  const [activeGroup, setActiveGroup] = useState<GroupedProgram | null>(null);

  // Group multiple episodes of the SAME show into ONE clean card (direct MP4/HLS prioritized over YouTube)
  const groupedPrograms = useMemo<GroupedProgram[]>(() => {
    const map = new Map<string, GroupedProgram>();
    for (const s of streams) {
      if (s.category !== "TV Programs") continue;
      if (SERIES_EXCLUSION_RE.test(s.title)) continue;
      const m = streamToMedia(s);
      const baseTitle = normalizeShowBaseTitle(s.title);
      const key = foldKey(baseTitle) || s.id;
      const isDirect = !/youtube\.com|youtu\.be/i.test(s.sourceUrl || "");
      const subLabel = s.subCategory || "TV Programı";
      const channelLabel = s.channelGroup || (subLabel === "Haberler" ? "Haber" : "TV");
      const visual = resolveProgramVisual(baseTitle, channelLabel, s.posterUrl || s.logoUrl, s.backdropUrl);

      let g = map.get(key);
      if (!g) {
        g = {
          key,
          title: baseTitle,
          subLabel,
          channelLabel,
          poster: visual.poster,
          backdrop: visual.backdrop,
          description: m.description || `${channelLabel} · ${subLabel}`,
          episodes: [],
        };
        map.set(key, g);
      } else {
        // Upgrade card image if a later episode has a real program preview image
        if (!g.backdrop && visual.backdrop) {
          g.backdrop = visual.backdrop;
          g.poster = visual.poster;
        }
      }

      // Deduplicate identical URLs within the same show
      if (!g.episodes.some((e) => e.media.video === m.video)) {
        const epLabel = s.title && s.title !== baseTitle ? s.title : `${baseTitle} — Bölüm ${g.episodes.length + 1}`;
        g.episodes.push({ stream: s, media: m, label: epLabel, isDirect });
      }
    }

    // Sort episodes: direct MP4/HLS streams first (so YouTube embed-blocks never sit at the top)
    const groups = Array.from(map.values()).map((g) => {
      g.episodes.sort((a, b) => Number(b.isDirect) - Number(a.isDirect));
      return g;
    });

    // Multi-episode & direct-playable shows appear first
    groups.sort((a, b) => {
      const aDirect = a.episodes.some((e) => e.isDirect) ? 1 : 0;
      const bDirect = b.episodes.some((e) => e.isDirect) ? 1 : 0;
      if (aDirect !== bDirect) return bDirect - aDirect;
      if (a.episodes.length !== b.episodes.length) return b.episodes.length - a.episodes.length;
      return a.title.localeCompare(b.title, "tr");
    });

    return groups;
  }, [streams]);

  const filteredPrograms = useMemo(() => {
    if (selectedCat === "Tümü") return groupedPrograms;
    return groupedPrograms.filter((g) => {
      const hay = `${g.subLabel} ${g.title} ${g.description}`.toLowerCase();
      if (selectedCat === "Haber") return hay.includes("haber") || hay.includes("bülten") || hay.includes("bulten") || hay.includes("gündem");
      if (selectedCat === "Yarışma") return hay.includes("yarışma") || hay.includes("milyoner") || hay.includes("survivor") || hay.includes("masterchef");
      if (selectedCat === "Gündüz Kuşağı") return hay.includes("gündüz") || hay.includes("müge") || hay.includes("esra") || hay.includes("didem");
      if (selectedCat === "Komedi & Show") return hay.includes("komedi") || hay.includes("show") || hay.includes("skeç") || hay.includes("güzel hareketler") || hay.includes("güldür");
      if (selectedCat === "Sohbet & Yemek") return hay.includes("sohbet") || hay.includes("kültür") || hay.includes("yemek") || hay.includes("mutfa");
      return true;
    });
  }, [groupedPrograms, selectedCat]);

  const handlePlayEpisode = (group: GroupedProgram, ep: GroupedProgram["episodes"][number]) => {
    onPick({
      ...ep.media,
      title: ep.label,
      poster: ep.media.poster || group.poster,
      backdrop: ep.media.backdrop || group.backdrop || group.poster,
      seriesTitle: group.title,
      episodeTitle: ep.label,
    });
    setActiveGroup(null);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Program Category Filters */}
      <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-r from-emerald-950/70 via-teal-950/40 to-black p-6 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-500 shadow-[0_0_25px_rgba(16,185,129,0.55)]">
              <Tv2 className="h-7 w-7 text-white drop-shadow" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
                  TV Programları
                </h1>
                <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-emerald-300">
                  {filteredPrograms.length} Program
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                Aynı programa ait tüm bölümler tek kartta toplanmıştır; seçip istediğiniz bölümü doğrudan izleyebilirsiniz.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-4">
          {PROGRAM_CATEGORIES.map((cat, idx) => {
            const active = selectedCat === cat;
            const fk = `tvprog-cat-${idx}`;
            return (
              <button
                key={cat}
                ref={(el) => registerRef(fk, el)}
                data-focus-key={fk}
                tabIndex={-1}
                onClick={() => setSelectedCat(cat)}
                className={`rounded-xl border px-4 py-2 text-xs font-black tracking-wide outline-none transition-all duration-200 ${
                  active
                    ? "scale-105 border-emerald-300 bg-gradient-to-r from-emerald-500 to-teal-500 text-black shadow-[0_4px_15px_rgba(16,185,129,0.5)]"
                    : focusedKey === fk
                      ? "neon-ring border-white/30 bg-white/20 text-white"
                      : "border-white/10 bg-white/5 text-white/80 hover:bg-white/15 hover:text-white"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Grouped Program Cards with guaranteed preview visual */}
      {filteredPrograms.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-12 text-center text-white/60">
          Bu kategoride henüz TV programı bulunmuyor.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filteredPrograms.map((group, idx) => {
            const fk = `tvprog-${idx}`;
            const isFocus = focusedKey === fk;
            const bgImg = group.backdrop || group.poster;

            return (
              <button
                key={group.key}
                ref={(el) => registerRef(fk, el)}
                data-focus-key={fk}
                tabIndex={-1}
                onClick={() => {
                  if (group.episodes.length === 1) {
                    handlePlayEpisode(group, group.episodes[0]);
                  } else {
                    setActiveGroup(group);
                  }
                }}
                className={`group relative flex min-h-[235px] flex-col justify-between overflow-hidden rounded-3xl border-2 p-5 text-left outline-none transition-all duration-300 ${
                  isFocus
                    ? "neon-ring scale-[1.03] border-emerald-400 bg-gradient-to-b from-emerald-950/60 to-black"
                    : "border-white/15 bg-gradient-to-b from-[#0d1f1b] via-neutral-950 to-black hover:scale-[1.02] hover:border-emerald-400/60"
                }`}
              >
                {bgImg && (
                  <>
                    <img
                      src={bgImg}
                      alt={group.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                      className={`absolute inset-0 h-full w-full transition-transform duration-500 group-hover:scale-105 ${
                        group.backdrop ? "object-cover opacity-65" : "object-contain p-10 opacity-30"
                      }`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black via-black/65 to-black/30" />
                  </>
                )}

                <div className="relative z-10 flex w-full items-center justify-between gap-3">
                  <div className="flex h-11 max-w-[110px] items-center justify-center rounded-xl border border-white/15 bg-black/65 px-2.5 py-1 backdrop-blur-sm">
                    <img
                      src={group.poster}
                      alt={group.channelLabel}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                      className="h-full w-auto object-contain"
                    />
                  </div>
                  <span className="rounded-full border border-emerald-400/40 bg-black/75 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-300 backdrop-blur-sm">
                    {group.episodes.length} Bölüm
                  </span>
                </div>

                <div className="relative z-10 mt-10">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300/90 drop-shadow">
                    {group.channelLabel} · {group.subLabel}
                  </div>
                  <h2 className="mt-1 line-clamp-2 text-lg font-black text-white drop-shadow transition group-hover:text-emerald-200">
                    {group.title}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs text-white/75">
                    {group.description}
                  </p>
                </div>

                <div className="relative z-10 mt-4 flex items-center gap-2 border-t border-white/15 pt-3 text-xs font-bold text-emerald-300">
                  <Play className="h-4 w-4 fill-current" />
                  <span>{group.episodes.length > 1 ? "Bölümleri Seç ve İzle" : "Hemen İzle"}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Episode Selector Modal (real grouped database episodes) */}
      {activeGroup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
          onClick={() => setActiveGroup(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-4xl overflow-hidden rounded-3xl border border-emerald-500/40 bg-gradient-to-b from-[#0b1f1a] to-[#080c0b] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div className="flex items-center gap-4">
                <img
                  src={activeGroup.poster}
                  alt={activeGroup.title}
                  className="h-16 w-24 shrink-0 rounded-xl bg-black/40 object-contain p-1"
                />
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    {activeGroup.channelLabel} · {activeGroup.episodes.length} Bölüm
                  </div>
                  <h2 className="text-xl font-black text-white md:text-2xl">
                    {activeGroup.title}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs text-white/70 md:text-sm">
                    {activeGroup.description}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveGroup(null)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-white/80 transition hover:bg-white/20"
                title="Kapat"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4">
              <div className="mb-3 flex items-center justify-between text-xs font-bold text-emerald-300">
                <span>PROGRAM BÖLÜMLERİ</span>
                <span>Doğrudan açılan yayınlar en üstte listelenir</span>
              </div>

              <div className="max-h-[55vh] space-y-2.5 overflow-y-auto pr-1 scrollbar-hide">
                {activeGroup.episodes.map((ep, i) => (
                  <button
                    key={`${ep.stream.id}-${i}`}
                    onClick={() => handlePlayEpisode(activeGroup, ep)}
                    className="group flex w-full items-center gap-4 rounded-2xl border border-white/10 bg-white/5 p-3.5 text-left transition hover:border-emerald-400/50 hover:bg-emerald-950/30 active:scale-[0.99]"
                  >
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-600/25 text-emerald-300 transition group-hover:bg-emerald-500 group-hover:text-black">
                      <Play className="h-5 w-5 fill-current" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-1 text-sm font-black text-white transition group-hover:text-emerald-200">
                        {ep.label}
                      </div>
                      <div className="mt-1 flex items-center gap-3 text-[10px] font-bold text-white/50">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" /> Bölüm {i + 1}
                        </span>
                        <span className="flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" /> {ep.isDirect ? "Doğrudan Akış" : "YouTube"}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
