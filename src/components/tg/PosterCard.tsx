import { memo } from "react";
import { Star, Play, Sparkles } from "lucide-react";
import type { Media } from "./data";
import { isRecentlyPublished } from "./v2-helpers";

type Props = {
  media: Media;
  focused: boolean;
  registerRef: (el: HTMLElement | null) => void;
  focusKey: string;
  onPick?: (media: Media) => void;
  posterOverride?: string;
  airDate?: string;
  network?: string;
  aspect?: "poster" | "landscape";
};

export const PosterCard = memo(function PosterCard({
  media,
  focused,
  registerRef,
  focusKey,
  onPick,
  posterOverride,
  airDate,
  network,
  aspect = "poster",
}: Props) {
  const isNew = isRecentlyPublished(media.publishedAt);
  const sizeClass =
    aspect === "landscape"
      ? "aspect-video w-full"
      : "aspect-[2/3] w-[130px] shrink-0 sm:w-[160px] md:w-[200px]";
  return (
    <button
      ref={registerRef}
      data-focus-key={focusKey}
      tabIndex={-1}
      onClick={() => onPick?.(media)}
      className={`cv-auto group relative ${sizeClass} overflow-hidden rounded-xl bg-[#121212] outline-none transition-all duration-200 active:scale-95 md:rounded-2xl ${
        focused ? "neon-ring z-10 scale-105" : "ring-1 ring-white/5"
      }`}
    >
      <img
        src={posterOverride || media.poster || "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"}
        alt={media.title}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={(e) => {
          const t = e.currentTarget;
          if (!t.src.includes("/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png")) {
            t.src = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
          }
        }}
        className={`h-full w-full transition-transform duration-200 group-hover:scale-105 ${
          media.isLive || media.genre === "Canlı TV" || media.genre === "Radyo"
            ? "bg-black object-contain p-2"
            : "object-cover"
        }`}
      />

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

      {isNew && (
        <div className="badge-new-pulse absolute left-2 top-2 z-10 rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-white">
          YENİ
        </div>
      )}

      <div className="absolute left-0 right-0 top-0 flex items-center justify-between p-3">
        <span className="flex items-center gap-1 rounded-md bg-black/80 px-2 py-1 text-xs font-semibold text-yellow-400">
          <Star className="h-3 w-3 fill-yellow-400" /> {media.rating}
        </span>
        <div className="flex items-center gap-1">
          {posterOverride && (
            <span
              title="Yapay zeka ile zenginleştirildi"
              className="flex items-center rounded-md bg-purple-600/90 p-1 text-white shadow-[0_0_10px_rgba(168,85,247,0.7)]"
            >
              <Sparkles className="h-3 w-3" />
            </span>
          )}
          <span className="rounded-md bg-purple-600/90 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-white">
            HD
          </span>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 p-3">
        <h3 className="line-clamp-1 text-sm font-bold text-white">{media.title}</h3>
        <p className="mt-0.5 line-clamp-1 text-[11px] text-white/60">
          {media.season && media.episode
            ? `S${media.season}E${media.episode}`
            : `${media.year} · ${media.genre}`}
        </p>
        {(airDate || network) && (
          <p className="mt-1 line-clamp-1 text-[10px] font-semibold text-purple-300">
            {[network, airDate].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>

      {focused && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-purple-600 text-white shadow-[0_0_30px_rgba(168,85,247,0.9)]">
            <Play className="h-6 w-6 fill-white" />
          </div>
        </div>
      )}
    </button>
  );
});

