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

// Strictly VOD-only categories allowed in the Search tab (no Live TV channels, no foreign broadcasts, no Radio).
const ALLOWED_SEARCH_CATEGORIES = new Set(["Movies", "Series", "TV Programs"]);
const EXCLUDED_SEARCH_GENRES = new Set(["Canlı TV", "Radyo"]);
const SNIPPET_RE = /fragman|trailer|teaser|\bkesit\b|\bklip\b/i;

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
  const searchGenres = useMemo(
    () => GENRES.filter((g) => !EXCLUDED_SEARCH_GENRES.has(g)),
    [],
  );

  // Reset genre automatically if it was previously set to an excluded live category.
  useEffect(() => {
    if (EXCLUDED_SEARCH_GENRES.has(genre)) {
      setGenre("Tümü");
    }
  }, [genre, setGenre]);

  const all = useMemo(() => {
    return streams
      .filter((s) => {
        if (!ALLOWED_SEARCH_CATEGORIES.has(s.category)) return false;
        const url = String(s.sourceUrl || "");
        if (url.includes("ais-dev-huuxdzemgo7ekmtcd74fbq")) return false;
        if (/\.m3u8(\?|$)/i.test(url)) return false;
        if (SNIPPET_RE.test(s.title || "")) return false;
        return true;
      })
      .sort((a, b) => {
        const aForeign = a.isForeign ? 1 : 0;
        const bForeign = b.isForeign ? 1 : 0;
        if (aForeign !== bForeign) return aForeign - bForeign;
        return (a.sortOrder ?? 999) - (b.sortOrder ?? 999);
      })
      .map(streamToMedia);
  }, [streams]);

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
        (gLower === "tv programı" &&
          (m.genre === "TV Programları" ||
            m.genre === "TV Programı" ||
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
      {/* Neon Violet Search Banner Bar with Integrated Search Input */}
      <div className="tg-neon-panel rounded-3xl border p-5 sm:p-6 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border border-purple-400/50 bg-[#0b0416] p-1.5 shadow-[0_0_24px_rgba(168,85,247,0.5)]">
              <img
                src="/assets/nav-icons/search.png"
                alt=""
                aria-hidden="true"
                className="h-full w-full rounded-xl object-cover scale-108"
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-black tracking-tight text-white sm:text-2xl md:text-3xl uppercase">
                  Akıllı İçerik Arama
                </h1>
                <span className="rounded-lg border border-fuchsia-400/40 bg-purple-500/25 px-3 py-1 text-xs font-black uppercase tracking-wider text-purple-100 tabular-nums">
                  {results.length} Sonuç
                </span>
              </div>
              <p className="mt-1 text-xs text-purple-100/75 sm:text-sm">
                Yalnızca diziler, filmler ve TV programları arasında anında veya sesli arama yapın.
              </p>
            </div>
          </div>
        </div>

        {/* Integrated Search Bar */}
        <div className="mt-5 flex items-center gap-3">
          <div
            className={`flex flex-1 items-center gap-3 rounded-2xl border px-5 py-3.5 backdrop-blur transition-all ${
              focusedKey === "search-input"
                ? "neon-ring border-fuchsia-400 bg-purple-950/55 shadow-[0_0_24px_rgba(192,132,252,0.45)]"
                : "border-purple-400/30 bg-[#0b0416]/80 hover:border-purple-400/55"
            }`}
          >
            <Search className="h-5 w-5 shrink-0 text-fuchsia-300" />
            <input
              ref={(el) => registerRef("search-input", el)}
              data-focus-key="search-input"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVirtualQ(e.target.value);
              }}
              placeholder="Dizi, film veya program ara… (örn: Kurtlar Vadisi, GORA, Komedi)"
              className="w-full bg-transparent text-base font-semibold text-white placeholder:text-purple-200/40 outline-none md:text-lg"
            />
            {speechSupported && (
              <button
                ref={(el) => registerRef("search-mic", el)}
                data-focus-key="search-mic"
                tabIndex={-1}
                onClick={toggleVoice}
                title={listening ? "Dinleme durduruluyor" : "Sesli ara"}
                className={`flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                  listening
                    ? "badge-new-pulse border-red-400 bg-red-600 text-white"
                    : focusedKey === "search-mic"
                      ? "neon-ring scale-105 border-fuchsia-300 bg-purple-600 text-white"
                      : "border-purple-400/25 bg-purple-950/50 text-purple-200 hover:border-fuchsia-400 hover:bg-purple-800/60 hover:text-white"
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Genre filter (VOD genres only — no Live TV / Radio) */}
      <div className="mb-8 flex flex-wrap gap-2">
        {searchGenres.map((g, i) => {
          const isFocused = focusedKey === `genre-${i}`;
          const isActive = genre === g;
          return (
            <button
              key={g}
              ref={(el) => registerRef(`genre-${i}`, el)}
              data-focus-key={`genre-${i}`}
              tabIndex={-1}
              onClick={() => setGenre(g)}
              className={`rounded-xl border px-4 py-2 text-xs font-bold uppercase tracking-wider outline-none transition-all duration-150 ${
                isFocused
                  ? "neon-ring scale-105 border-fuchsia-300 bg-purple-600 text-white"
                  : isActive
                    ? "border-fuchsia-300/70 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow-[0_0_16px_rgba(168,85,247,0.45)]"
                    : "border-purple-500/20 bg-purple-950/30 text-purple-100/75 hover:border-purple-400/45 hover:bg-purple-900/40 hover:text-white"
              }`}
            >
              {g}
            </button>
          );
        })}
      </div>

      {/* Result grid */}
      {results.length === 0 ? (
        <div className="rounded-3xl border border-purple-500/25 bg-purple-950/20 p-16 text-center">
          <div className="text-2xl font-black text-white">Sonuç bulunamadı</div>
          <div className="mt-2 text-purple-200/70">
            &quot;{virtualQ || query}&quot; için &quot;{genre}&quot; türünde eşleşme yok.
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
              className="mt-6 w-full rounded-2xl border border-purple-500/30 bg-purple-950/35 px-5 py-3.5 text-sm font-black text-purple-100 transition hover:border-purple-400/50 hover:bg-purple-900/45"
            >
              Daha fazla göster ({results.length - shown} sonuç daha)
            </button>
          )}
        </>
      )}
    </div>
  );
}
