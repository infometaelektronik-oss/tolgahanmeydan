import { useEffect, useMemo, useState } from "react";
import { streamToMedia } from "@/lib/stream-client";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { PosterCard } from "./PosterCard";
import { GraduationCap } from "lucide-react";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
  getEnrichment?: (title: string) => { posterUrl?: string; backdropUrl?: string } | null | undefined;
};

const EDU_FILTERS = [
  "Tümü",
  "Matematik & Geometri",
  "Fizik & Kimya",
  "Bilim & Uzay",
  "Yazılım & Yapay Zeka",
  "Tarih & Kültür",
  "İngilizce & Dil",
] as const;

export function EgitimView({ focusedKey, registerRef, onPick, streams, getEnrichment }: Props) {
  const [filter, setFilter] = useState<(typeof EDU_FILTERS)[number]>("Tümü");
  const [shown, setShown] = useState(60);

  useEffect(() => {
    setShown(60);
  }, [filter]);

  const eduItems = useMemo(() => {
    return streams
      .filter((s) => {
        if (s.isActive === false) return false;
        // Strict rule: NO Live TV broadcasts or Radio inside Eğitim VOD view
        if (s.category === "Live TV" || s.category === "Radio") return false;
        if (/\.m3u8(\?|$)/i.test(s.sourceUrl || "")) return false;
        if (/\/shorts\//i.test(s.sourceUrl || "")) return false;

        const sub = (s.subCategory || "").toLowerCase().trim();
        const grp = (s.channelGroup || "").toLowerCase().trim();
        const id = (s.id || "").toLowerCase();
        const docHay = `${s.title || ""} ${s.description || ""} ${sub} ${grp}`.toLowerCase();

        // Strictly reject documentary channels/programs (TRT Belgesel, BBC Earth, etc.)
        if (
          sub.includes("belgesel") ||
          grp.includes("belgesel") ||
          /\b(belgesel|documentary|trt\s*belgesel|tgrt\s*belgesel|trt\s*2|bbc\s*earth|national\s*geographic|nat\s*geo|discovery|history\s*channel|animal\s*planet|habitat|yaban)\b/i.test(
            docHay,
          )
        ) {
          return false;
        }

        return (
          sub === "eğitim" ||
          sub === "egitim" ||
          grp === "eğitim" ||
          grp === "egitim"
        );
      })
      .map(streamToMedia);
  }, [streams]);

  const filteredItems = useMemo(() => {
    if (filter === "Tümü") return eduItems;
    return eduItems.filter((m) => {
      const hay = `${m.title} ${m.subCategory || ""} ${m.description || ""}`.toLowerCase();
      if (filter === "Matematik & Geometri") {
        return /\b(matematik|geometri|türev|integral|doğal sayı|riemann|kalkülüs|lgs|yks|tyt)\b/i.test(hay);
      }
      if (filter === "Fizik & Kimya") {
        return /\b(fizik|kimya|elektrodinamik|tepkime|vektör|mekanik|kuantum|ışık|isik)\b/i.test(hay);
      }
      if (filter === "Bilim & Uzay") {
        return /\b(evren|karadelik|kuantum|bilim|yıldız|astrofizik|gezegen|dünya|beyin|çevre|ekoloji)\b/i.test(hay);
      }
      if (filter === "Yazılım & Yapay Zeka") {
        return /\b(python|yapay zeka|yazılım|yazilim|programlama|kodlama|veri tipleri)\b/i.test(hay);
      }
      if (filter === "Tarih & Kültür") {
        return /\b(tarih|osmanlı|osman bey|malazgirt|arkeoloji|likya|tesla|kültür)\b/i.test(hay);
      }
      if (filter === "İngilizce & Dil") {
        return /\b(ingilizce|dil eğitimi|gramer|telaffuz)\b/i.test(hay);
      }
      return true;
    });
  }, [eduItems, filter]);

  const visible = filteredItems.slice(0, shown);

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-3xl border border-cyan-500/30 bg-gradient-to-r from-cyan-950/70 via-sky-950/40 to-black p-6 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src="/assets/aistudio/image_50ac06d0.png"
              alt="TG TV Eğitim Logo"
              className="h-14 w-14 shrink-0 rounded-2xl object-contain bg-black/50 p-1 border border-cyan-400/30"
            />
            <div>
              <div className="flex items-center gap-3">
                <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight text-white sm:text-3xl">
                  <GraduationCap className="h-7 w-7 text-cyan-400" />
                  Eğitim & Akademi
                </h1>
                <span className="text-xs font-semibold text-cyan-300">
                  {filteredItems.length} Ders
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                Khan Academy Türkçe, ODTÜ, Evrim Ağacı, Python, matematik, fizik, kimya, İngilizce ve tarih YouTube dersleri.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          {EDU_FILTERS.map((cat, idx) => {
            const active = filter === cat;
            const fk = `egitim-cat-${idx}`;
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
                    ? "border-cyan-300 bg-cyan-500 text-black"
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
          Bu filtrede henüz eğitim dersi bulunamadı.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((m, idx) => {
            const fk = `egitim-${idx}`;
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

      {filteredItems.length > shown && (
        <div className="flex justify-center pt-4">
          <button
            type="button"
            onClick={() => setShown((s) => s + 60)}
            className="rounded-xl border border-white/15 bg-white/10 px-6 py-2.5 text-xs font-bold text-white hover:bg-white/20"
          >
            Daha Fazla Göster ({filteredItems.length - shown} kaldı)
          </button>
        </div>
      )}
    </div>
  );
}
