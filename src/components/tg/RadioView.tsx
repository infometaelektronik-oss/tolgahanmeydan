import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { Radio, Play, Pause, Volume2, VolumeX } from "lucide-react";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { proxiedStreamUrl } from "./v2-helpers";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
};

export function RadioView({ focusedKey, registerRef, onPick, streams }: Props) {
  const allRadios = useMemo(() => streams.filter((s) => s.category === "Radio"), [streams]);
  const [tab, setTab] = useState<"all" | "local" | "foreign">("local");
  const [nowPlaying, setNowPlaying] = useState<UserStream | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [shown, setShown] = useState(60);

  useEffect(() => {
    setShown(60);
  }, [tab]);

  const radios = useMemo(() => {
    const trRe = /türk|turk|power|kral|alem|süper|super|slow|trt|best|radyo\s*d|show|viva|joy|turkuvaz|ntv|akra|baba|fenomen|metro|pal|virgin|dinamo|lokum|90lar|damar|ankara|şiran|siran|radyo\s*7|voyage|altın/i;
    return allRadios.filter((r) => {
      const isTurkish = !r.isForeign && (r.country === "Türkiye" || (r.subCategory || "").includes("Yerli") || trRe.test(r.title));
      if (tab === "local") return isTurkish;
      if (tab === "foreign") return !isTurkish;
      return true;
    }).sort((a, b) => {
      const aTr = !a.isForeign && (a.country === "Türkiye" || trRe.test(a.title));
      const bTr = !b.isForeign && (b.country === "Türkiye" || trRe.test(b.title));
      if (aTr && !bTr) return -1;
      if (!aTr && bTr) return 1;
      return (a.sortOrder || 999) - (b.sortOrder || 999);
    });
  }, [allRadios, tab]);

  useEffect(() => {
    const audio = audioRef.current;
    const rawSrc = nowPlaying?.sourceUrl;
    if (!audio || !rawSrc) return;
    const src = proxiedStreamUrl(rawSrc, nowPlaying?.referer);
    let hls: Hls | null = null;
    if (/\.m3u8(?:\?|$)/i.test(rawSrc) && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(src);
      hls.attachMedia(audio);
    } else {
      audio.src = src;
    }
    audio.play().catch(() => setPaused(true));
    setPaused(false);
    return () => hls?.destroy();
  }, [nowPlaying?.sourceUrl, nowPlaying?.referer]);

  return (
    <div className="space-y-8 pb-10">
      {/* VIP Cyber Radio Banner Bar (High legibility, large fonts, themed styling) */}
      <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-r from-amber-950/70 via-purple-950/50 to-black p-6 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 shadow-[0_0_20px_rgba(251,191,36,0.6)] shrink-0">
              <Radio className="h-6 w-6 text-black" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-black text-white sm:text-2xl md:text-3xl tracking-tight">
                  {tab === "local" ? "Türk Ulusal Radyoları" : tab === "foreign" ? "Yabancı Dünya Radyoları" : "Tüm Radyo İstasyonları"}
                </h1>
                <span className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-black uppercase tracking-wider text-amber-300 border border-amber-500/40">
                  {radios.length} İstasyon
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                Kesintisiz canlı müzik, haber ve sohbet yayınları. Türkiye'nin ve dünyanın en popüler radyo frekansları.
              </p>
            </div>
          </div>
        </div>

        {/* Yerli vs Yabancı Tabs */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          {[
            { id: "local", label: "Yerli Radyolar" },
            { id: "foreign", label: "Yabancı Radyolar" },
            { id: "all", label: "Tümü" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`rounded-full px-4 py-2 text-xs font-black uppercase tracking-widest outline-none transition ${
                tab === t.id
                  ? "bg-white text-black font-black shadow-lg"
                  : "bg-white/10 text-white/70 hover:bg-white/20 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {radios.length === 0 ? (
        <div className="rounded-3xl border border-white/10 bg-white/5 p-10 text-center text-white/60">
          Henüz radyo kaynağı yok. Admin sekmesinden bir M3U listesi yükle.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
            {radios.slice(0, shown).map((s, i) => {
              const fk = `radio-${i}`;
              const isFocus = focusedKey === fk;
              const isPlaying = nowPlaying?.id === s.id;
              return (
                <button
                  key={s.id}
                  ref={(el) => registerRef(fk, el)}
                  data-focus-key={fk}
                  tabIndex={-1}
                  onClick={() => {
                    setNowPlaying(s);
                  }}
                  className={`cv-auto group flex aspect-[4/3] flex-col items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/5 p-3 outline-none transition active:scale-95 ${
                    isFocus ? "neon-ring scale-105 bg-purple-600/20" : "hover:bg-white/10"
                  } ${isPlaying ? "ring-2 ring-purple-400/60 bg-purple-950/30" : ""}`}
                >
                  {(s.logoUrl || s.posterUrl) ? (
                    <img
                      src={s.logoUrl || s.posterUrl}
                      alt={s.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const img = e.currentTarget;
                        img.style.display = "none";
                        const fb = img.nextElementSibling as HTMLElement | null;
                        if (fb) fb.style.display = "flex";
                      }}
                      className="h-20 w-20 flex-1 rounded-full object-contain"
                    />
                  ) : null}
                  <div
                    style={{ display: s.logoUrl || s.posterUrl ? "none" : "flex" }}
                    className="h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-purple-600 to-fuchsia-700 text-xl font-black text-white"
                  >
                    {s.title.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="line-clamp-2 text-center text-xs font-black text-white">{s.title}</div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-widest ${
                      s.status === "dead"
                        ? "bg-red-600/80 text-white"
                        : s.status === "degraded"
                          ? "bg-amber-500/80 text-black"
                          : "bg-emerald-500/80 text-black"
                    }`}
                  >
                    {isPlaying ? "Çalıyor" : s.status === "dead" ? "Kapalı" : s.status === "degraded" ? "Zayıf" : "Canlı"}
                  </span>
                </button>
              );
            })}
          </div>
          {radios.length > shown && (
            <button
              onClick={() => setShown((n) => n + 60)}
              className="mt-6 w-full rounded-2xl bg-white/10 px-5 py-3.5 text-sm font-black text-white transition hover:bg-white/15"
            >
              Daha fazla göster ({radios.length - shown} istasyon daha)
            </button>
          )}
        </>
      )}

      {nowPlaying && (
        <div className="fixed bottom-20 left-1/2 z-30 flex w-[min(540px,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-2xl border border-purple-500/40 bg-black/85 px-4 py-3 backdrop-blur-xl shadow-[0_20px_60px_rgba(168,85,247,0.4)] md:bottom-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-purple-600">
            <Radio className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-black text-white">{nowPlaying.title}</div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-purple-300">
              Radyo · Canlı
            </div>
          </div>
          <button
            onClick={() => {
              const a = audioRef.current;
              if (!a) return;
              if (a.paused) {
                a.play();
                setPaused(false);
              } else {
                a.pause();
                setPaused(true);
              }
            }}
            className="rounded-full bg-white/10 p-2 text-white"
            aria-label={paused ? "Oynat" : "Duraklat"}
          >
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
          <button
            onClick={() => {
              const a = audioRef.current;
              if (!a) return;
              a.muted = !a.muted;
              setMuted(a.muted);
            }}
            className="rounded-full bg-white/10 p-2 text-white"
            aria-label={muted ? "Sesi aç" : "Sessize al"}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            onClick={() => setNowPlaying(null)}
            className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white"
          >
            Durdur
          </button>
          <audio ref={audioRef} hidden />
        </div>
      )}
    </div>
  );
}
