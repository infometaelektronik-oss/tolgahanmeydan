import { useEffect, useMemo, useState } from "react";
import { streamToMedia } from "@/lib/stream-client";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { PosterCard } from "./PosterCard";
import { Globe2 } from "lucide-react";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
  getEnrichment?: (title: string) => { posterUrl?: string; backdropUrl?: string } | null | undefined;
};

const DOC_FILTERS = [
  "Tümü",
  "Türk Belgeselleri",
  "Yabancı Belgeseller",
  "Doğa & Vahşi Yaşam",
  "Tarih & Bilim",
  "TRT Belgesel & Kuşaklar",
] as const;

export function BelgeselView({ focusedKey, registerRef, onPick, streams, getEnrichment }: Props) {
  const [filter, setFilter] = useState<(typeof DOC_FILTERS)[number]>("Tümü");
  const [shown, setShown] = useState(60);

  useEffect(() => {
    setShown(60);
  }, [filter]);

  const docs = useMemo(() => {
    return streams
      .filter((s) => {
        if (s.isActive === false) return false;
        // Strict rule: NO Live TV broadcasts or Radio inside Belgesel VOD view
        if (s.category === "Live TV" || s.category === "Radio") return false;
        if (/\.m3u8(\?|$)/i.test(s.sourceUrl || "")) return false;
        if (/\/shorts\//i.test(s.sourceUrl || "")) return false;

        const id = (s.id || "").toLowerCase();
        const sub = (s.subCategory || "").toLowerCase().trim();
        const grp = (s.channelGroup || "").toLowerCase().trim();
        const title = (s.title || "").toLowerCase();

        // Never leak fiction movies/series like "A Discovery of Witches"
        if (/discovery of witches/i.test(title)) return false;

        return (
          id.startsWith("doc-yt-") ||
          sub === "belgesel" ||
          sub === "yabancı belgesel" ||
          grp === "belgesel" ||
          grp === "yabancı belgesel" ||
          /\b(belgesel|documentary|bbc\s*earth|national\s*geographic|trt\s*belgesel|göbeklitepe)\b/i.test(
            `${title} ${sub}`,
          )
        );
      })
      .map(streamToMedia);
  }, [streams]);

  const filteredDocs = useMemo(() => {
    if (filter === "Tümü") return docs;
    return docs.filter((m) => {
      const hay = `${m.title} ${m.subCategory || ""} ${m.description || ""}`.toLowerCase();
      if (filter === "Türk Belgeselleri") return !m.isForeign && !hay.includes("yabancı");
      if (filter === "Yabancı Belgeseller") {
        return Boolean(m.isForeign) || hay.includes("yabancı") || /\b(bbc\s*earth|national\s*geographic)\b/i.test(hay);
      }
      if (filter === "Doğa & Vahşi Yaşam") {
        return /\b(doğa|doga|vahşi|yaban\s*hayat|türlerin|fırtına|kasırga|gezegen|ekosistem|wildlife|nature)\b/i.test(
          hay,
        );
      }
      if (filter === "Tarih & Bilim") {
        return /\b(tarih|bilim|göbeklitepe|savaşın\s*efsaneleri|arkeoloji|medeniyet|tesla|miryokefalon|tomris|selahaddin)\b/i.test(
          hay,
        );
      }
      if (filter === "TRT Belgesel & Kuşaklar") {
        return /\b(trt\s*belgesel|savaşın\s*efsaneleri|türlerin\s*izinde|ailenin\s*yeni\s*üyesi|benim\s*sakin\s*dünyam|insan\s*eli|bilimin\s*ev\s*hali)\b/i.test(
          hay,
        );
      }
      return true;
    });
  }, [docs, filter]);

  const visible = filteredDocs.slice(0, shown);

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-3xl border border-teal-500/30 bg-gradient-to-r from-teal-950/70 via-emerald-950/40 to-black p-6 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-gradient-to-br from-teal-500 via-emerald-600 to-cyan-600">
              <Globe2 className="h-7 w-7 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">Belgeseller</h1>
                <span className="text-xs font-semibold text-teal-300">
                  {filteredDocs.length} Belgesel
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                Doğa, tarih, bilim, arkeoloji ve dünya belgeselleri seçkisi (16:9 YouTube VOD arşivi).
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          {DOC_FILTERS.map((cat, idx) => {
            const active = filter === cat;
            const fk = `belgesel-cat-${idx}`;
            return (
              <button
                key={cat}
                type="button"
                ref={(el) => registerRef(fk, el)}
                data-focus-key={fk}
                tabIndex={-1}
                onClick={() => setFilter(cat)}
                className={`whitespace-nowrap shrink-0 rounded-xl border px-4 py-2 text-xs font-bold transition ${
                  active
                    ? "border-teal-300 bg-teal-500 text-black"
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

      {visible.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-12 text-center text-white/60">
          Bu filtrede henüz belgesel içeriği bulunamadı.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((m, idx) => {
            const fk = `belgesel-${idx}`;
            const enr = getEnrichment?.(m.title);
            const enriched = enr
              ? { ...m, poster: enr.posterUrl || m.poster, backdrop: enr.backdropUrl || m.backdrop }
              : m;
            return (
              <PosterCard
                key={m.id}
                media={enriched}
                aspect="landscape"
                focused={focusedKey === fk}
                focusKey={fk}
                registerRef={(el) => registerRef(fk, el)}
                onPick={onPick}
              />
            );
          })}
        </div>
      )}

      {filteredDocs.length > shown && (
        <div className="flex justify-center pt-4">
          <button
            type="button"
            onClick={() => setShown((s) => s + 60)}
            className="rounded-xl border border-white/15 bg-white/10 px-6 py-2.5 text-xs font-bold text-white hover:bg-white/20"
          >
            Daha Fazla Göster ({filteredDocs.length - shown} kaldı)
          </button>
        </div>
      )}
    </div>
  );
}
