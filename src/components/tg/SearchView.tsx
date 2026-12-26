import { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Search } from "lucide-react";
import { GENRES, type Media } from "./data";
import { streamToMedia } from "@/lib/stream-client";
import type { UserStream } from "@/lib/streams.functions";
import { PosterCard } from "./PosterCard";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
  query: string;
  setQuery: (q: string) => void;
  genre: string;
  setGenre: (g: string) => void;
};

// Minimal subset of the Web Speech API we use.
type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechCtor(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function SearchView({
  focusedKey,
  registerRef,
  onPick,
  streams,
  query,
  setQuery,
  genre,
  setGenre,
}: Props) {
  const all = useMemo(() => streams.map(streamToMedia), [streams]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const gLower = genre.toLowerCase();
    return all.filter((m) => {
      const hay = [
        m.title,
        m.genre,
        ...(m.genres || []),
        m.subCategory || "",
        m.channelGroup || "",
        m.description || "",
      ]
        .join(" ")
        .toLowerCase();
      const matchesQ = !q || hay.includes(q);
      const matchesG =
        genre === "Tümü" ||
        m.genre.toLowerCase() === gLower ||
        m.genres.some((g) => g.toLowerCase().includes(gLower)) ||
        (m.subCategory || "").toLowerCase().includes(gLower) ||
        (m.description || "").toLowerCase().includes(gLower) ||
        (gLower === "eğitim" &&
          /\beba\b|e[gğ]itim|trt\s*eba|akademi|bilim|satran[çc]/i.test(hay)) ||
        (gLower === "canlı tv" && (m.genre === "Canlı TV" || Boolean(m.isLive))) ||
        (gLower === "radyo" && (m.genre === "Radyo" || /radyo|fm\b/i.test(m.genre))) ||
        (gLower === "tv programı" &&
          (m.genre === "TV Programları" ||
            /program|yarışma|belgesel|müge|masterchef|survivor/i.test(hay)));
      return matchesQ && matchesG;
    });
  }, [all, query, genre]);

  const [virtualQ, setVirtualQ] = useState(query);
  const [listening, setListening] = useState(false);
  const [shown, setShown] = useState(60);
  const recRef = useRef<SpeechRec | null>(null);
  const speechSupported = Boolean(getSpeechCtor());

  useEffect(() => {
    setShown(60);
  }, [query, genre]);

  const toggleVoice = () => {
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new Ctor();
    rec.lang = "tr-TR";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const t = ev.results?.[0]?.[0]?.transcript || "";
      if (t) {
        setQuery(t);
        setVirtualQ(t);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
    recRef.current = rec;
    setListening(true);
  };

  useEffect(() => () => recRef.current?.stop(), []);

  return (
    <div className="space-y-6 pb-12">
      {/* VIP Cyber Search Banner Bar with Integrated Search Input */}
      <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-r from-emerald-950/70 via-teal-950/50 to-black p-6 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 shadow-[0_0_20px_rgba(52,211,153,0.6)] shrink-0 border border-emerald-300/40">
              <Search className="h-6 w-6 text-black stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-black text-white sm:text-2xl md:text-3xl tracking-tight uppercase">
                  Akıllı İçerik Arama Motoru
                </h1>
                <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-black uppercase tracking-wider text-emerald-300 border border-emerald-500/40">
                  {results.length} Sonuç
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                Tüm yerli diziler, filmler, canlı kanallar ve radyo istasyonları arasında anında veya sesli arama yapın.
              </p>
            </div>
          </div>
        </div>

        {/* Integrated 3D Search Bar */}
        <div className="mt-5 flex items-center gap-3">
          <div
            className={`flex flex-1 items-center gap-3 rounded-2xl border-2 px-5 py-3.5 backdrop-blur transition-all ${
              focusedKey === "search-input"
                ? "neon-ring border-emerald-400 bg-emerald-950/40 shadow-[0_0_20px_rgba(52,211,153,0.4)]"
                : "border-white/15 bg-black/50 hover:border-white/30"
            }`}
          >
            <Search className="h-6 w-6 text-emerald-400 shrink-0" />
            <input
              ref={(el) => registerRef("search-input", el)}
              data-focus-key="search-input"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVirtualQ(e.target.value);
              }}
              placeholder="Dizi, film, kanal veya tür ara… (örn: Kurtlar Vadisi, GORA, TRT, Komedi)"
              className="w-full bg-transparent text-lg md:text-xl font-semibold text-white placeholder:text-white/40 outline-none"
            />
            {speechSupported && (
              <button
                ref={(el) => registerRef("search-mic", el)}
                data-focus-key="search-mic"
                tabIndex={-1}
                onClick={toggleVoice}
                title={listening ? "Dinleme durduruluyor" : "Sesli ara"}
                className={`flex h-11 w-11 items-center justify-center rounded-xl transition ${
                  listening
                    ? "badge-new-pulse text-white bg-red-600"
                    : focusedKey === "search-mic"
                      ? "neon-ring scale-105 bg-emerald-500 text-black"
                      : "bg-white/10 text-emerald-200 hover:bg-emerald-600/40 hover:text-white"
                }`}
              >
                {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Genre filter */}
      <div className="mb-8 flex flex-wrap gap-3">
        {GENRES.map((g, i) => {
          const isFocused = focusedKey === `genre-${i}`;
          const isActive = genre === g;
          return (
            <button
              key={g}
              ref={(el) => registerRef(`genre-${i}`, el)}
              data-focus-key={`genre-${i}`}
              tabIndex={-1}
              onClick={() => setGenre(g)}
              className={`rounded-full px-5 py-2.5 text-sm font-bold uppercase tracking-wider outline-none transition-all duration-150 ${
                isFocused
                  ? "neon-ring scale-105 bg-purple-600 text-white"
                  : isActive
                    ? "bg-purple-500/30 text-purple-100 ring-1 ring-purple-400/50"
                    : "bg-white/5 text-white/60 hover:text-white"
              }`}
            >
              {g}
            </button>
          );
        })}
      </div>

      {/* Result grid */}
      {results.length === 0 ? (
        <div className="rounded-3xl border border-white/10 bg-white/5 p-16 text-center">
          <div className="text-2xl font-black text-white">Sonuç bulunamadı</div>
          <div className="mt-2 text-white/60">
            "{virtualQ || query}" için "{genre}" türünde eşleşme yok.
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-5">
            {results.slice(0, shown).map((m, i) => (
              <PosterCard
                key={m.id}
                media={m}
                focused={focusedKey === `result-${i}`}
                registerRef={(el) => registerRef(`result-${i}`, el)}
                focusKey={`result-${i}`}
                onPick={onPick}
              />
            ))}
          </div>
          {results.length > shown && (
            <button
              onClick={() => setShown((n) => n + 60)}
              className="mt-6 w-full rounded-2xl bg-white/10 px-5 py-3.5 text-sm font-black text-white transition hover:bg-white/15"
            >
              Daha fazla göster ({results.length - shown} sonuç daha)
            </button>
          )}
        </>
      )}
    </div>
  );
}
