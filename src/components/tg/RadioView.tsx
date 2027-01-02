import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import {
  Radio,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Globe2,
  SkipBack,
  SkipForward,
  Settings,
  RefreshCw,
  Shuffle,
  Repeat,
  X,
} from "lucide-react";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { getChannelLogo } from "@/lib/turkishChannelLogos";
import { proxiedStreamUrl } from "./v2-helpers";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
};

const RADIO_GRADIENTS = [
  "from-violet-600 via-purple-600 to-fuchsia-700",
  "from-cyan-600 via-sky-600 to-blue-700",
  "from-emerald-600 via-teal-600 to-cyan-700",
  "from-amber-500 via-orange-600 to-rose-700",
  "from-indigo-600 via-blue-600 to-violet-700",
  "from-rose-600 via-pink-600 to-purple-700",
];

function radioGradient(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) | 0;
  return RADIO_GRADIENTS[Math.abs(hash) % RADIO_GRADIENTS.length];
}

function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function RadioView({ focusedKey, registerRef, streams }: Props) {
  const allRadios = useMemo(() => {
    const raw = streams.filter((s) => s.category === "Radio");
    const seen = new Map<string, UserStream>();
    for (const r of raw) {
      if (/github|\.m3u\b|iptv\//i.test(r.title || "")) continue;
      const key = `${r.isForeign ? "f" : "t"}:${(r.title || "").trim().toLowerCase().replace(/\s+/g, " ")}`;
      const existing = seen.get(key);
      if (!existing || (r.sortOrder || 0) > (existing.sortOrder || 0)) {
        seen.set(key, r);
      }
    }
    return [...seen.values()];
  }, [streams]);

  const [tab, setTab] = useState<"all" | "local" | "foreign">("local");
  const [nowPlaying, setNowPlaying] = useState<UserStream | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [preferProxy, setPreferProxy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shuffleOn, setShuffleOn] = useState(false);
  const [repeatOn, setRepeatOn] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [shown, setShown] = useState(60);

  useEffect(() => {
    setShown(60);
  }, [tab]);

  const counts = useMemo(() => {
    let local = 0;
    let foreign = 0;
    for (const r of allRadios) {
      const isTr = !r.isForeign && (r.country === "Türkiye" || (r.subCategory || "").includes("Yerli"));
      if (isTr) local++;
      else foreign++;
    }
    return { local, foreign, all: allRadios.length };
  }, [allRadios]);

  const radios = useMemo(() => {
    return allRadios
      .filter((r) => {
        const isTurkish = !r.isForeign && (r.country === "Türkiye" || (r.subCategory || "").includes("Yerli"));
        if (tab === "local") return isTurkish;
        if (tab === "foreign") return !isTurkish;
        return true;
      })
      .sort((a, b) => {
        const aTr = !a.isForeign && (a.country === "Türkiye" || (a.subCategory || "").includes("Yerli"));
        const bTr = !b.isForeign && (b.country === "Türkiye" || (b.subCategory || "").includes("Yerli"));
        if (aTr && !bTr) return -1;
        if (!aTr && bTr) return 1;
        return (a.title || "").localeCompare(b.title || "", "tr");
      });
  }, [allRadios, tab]);

  const [audioStatus, setAudioStatus] = useState<"idle" | "loading" | "playing" | "error">("idle");
  const [audioMode, setAudioMode] = useState<"direct" | "proxy">("direct");
  const [radioRetry, setRadioRetry] = useState(0);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.volume = volume;
    a.muted = muted;
  }, [volume, muted]);

  useEffect(() => {
    setElapsedSec(0);
  }, [nowPlaying?.id]);

  useEffect(() => {
    if (audioStatus !== "playing" || paused || !nowPlaying) return;
    const t = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [audioStatus, paused, nowPlaying]);

  useEffect(() => {
    const audio = audioRef.current;
    const rawSrc = nowPlaying?.sourceUrl;
    if (!audio || !rawSrc) {
      setAudioStatus("idle");
      return;
    }

    const viaProxy = `/api/public/stream-proxy?url=${encodeURIComponent(rawSrc)}${
      nowPlaying?.referer ? `&referer=${encodeURIComponent(nowPlaying.referer)}` : ""
    }`;
    const preferred = proxiedStreamUrl(rawSrc, nowPlaying?.referer);
    const attempts: string[] = [];
    const pushUnique = (u: string) => {
      if (u && !attempts.includes(u)) attempts.push(u);
    };
    if (preferProxy) {
      pushUnique(viaProxy);
      pushUnique(preferred);
    } else {
      pushUnique(preferred);
      pushUnique(viaProxy);
    }
    if (!/^http:\/\//i.test(rawSrc)) pushUnique(rawSrc);

    let idx = 0;
    let hls: Hls | null = null;
    let disposed = false;
    let timeoutId: number | undefined;

    const cleanupHls = () => {
      window.clearTimeout(timeoutId);
      hls?.destroy();
      hls = null;
    };

    const advance = () => {
      if (disposed) return;
      cleanupHls();
      idx += 1;
      if (idx < attempts.length) {
        tryAttempt();
      } else {
        setAudioStatus("error");
        setPaused(true);
      }
    };

    const tryAttempt = () => {
      if (disposed) return;
      const src = attempts[idx];
      if (!src) return advance();
      setAudioMode(src.startsWith("/api/") ? "proxy" : "direct");
      setAudioStatus("loading");
      setPaused(false);
      cleanupHls();

      const isHls = /\.m3u8(?:\?|$|&)/i.test(rawSrc);
      timeoutId = window.setTimeout(() => {
        if (!disposed && audio.readyState < 2) advance();
      }, src.startsWith("/api/") ? 10_000 : 5_000);

      if (isHls && Hls.isSupported()) {
        hls = new Hls({
          enableWorker: true,
          manifestLoadingTimeOut: src.startsWith("/api/") ? 8_000 : 4_000,
          manifestLoadingMaxRetry: src.startsWith("/api/") ? 2 : 1,
          fragLoadingTimeOut: 10_000,
        });
        hls.loadSource(src);
        hls.attachMedia(audio);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (disposed) return;
          audio.play().catch(() => setPaused(true));
        });
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (data.fatal) {
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls?.recoverMediaError();
            } else {
              advance();
            }
          }
        });
      } else {
        audio.src = src;
        audio.load();
        audio.play().catch((err) => {
          if (disposed) return;
          if (err?.name === "NotAllowedError") {
            setPaused(true);
          }
        });
      }
    };

    const onPlaying = () => {
      if (disposed) return;
      window.clearTimeout(timeoutId);
      setAudioStatus("playing");
      setPaused(false);
    };
    const onError = () => {
      if (!hls) advance();
    };
    const onCanPlay = () => {
      if (disposed) return;
      window.clearTimeout(timeoutId);
      setAudioStatus((prev) => (prev === "loading" ? "playing" : prev));
    };

    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("canplay", onCanPlay);
    audio.addEventListener("error", onError);

    tryAttempt();

    return () => {
      disposed = true;
      cleanupHls();
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("canplay", onCanPlay);
      audio.removeEventListener("error", onError);
    };
  }, [nowPlaying?.sourceUrl, nowPlaying?.referer, radioRetry, preferProxy]);

  const currentIdx = nowPlaying ? radios.findIndex((r) => r.id === nowPlaying.id) : -1;
  const playPrev = () => {
    if (radios.length === 0) return;
    if (shuffleOn && radios.length > 1) {
      const rand = Math.floor(Math.random() * radios.length);
      setNowPlaying(radios[rand === currentIdx ? (rand + 1) % radios.length : rand]);
      return;
    }
    const i = currentIdx >= 0 ? (currentIdx - 1 + radios.length) % radios.length : 0;
    setNowPlaying(radios[i]);
  };
  const playNext = () => {
    if (radios.length === 0) return;
    if (repeatOn && nowPlaying) {
      setRadioRetry((n) => n + 1);
      return;
    }
    if (shuffleOn && radios.length > 1) {
      const rand = Math.floor(Math.random() * radios.length);
      setNowPlaying(radios[rand === currentIdx ? (rand + 1) % radios.length : rand]);
      return;
    }
    const i = currentIdx >= 0 ? (currentIdx + 1) % radios.length : 0;
    setNowPlaying(radios[i]);
  };

  const activeLogo = nowPlaying
    ? getChannelLogo(nowPlaying.title, nowPlaying.logoUrl || nowPlaying.posterUrl, Boolean(nowPlaying.isForeign))
    : null;
  const isAudioActive = audioStatus === "playing" && !paused;
  const eqBaseHeights = [22, 34, 28, 48, 86, 46, 72, 32, 58, 80, 44, 30, 56, 76, 62, 38, 44, 84, 52, 66, 36, 20];
  const progressPct = isAudioActive ? 35 + ((elapsedSec * 2.2) % 52) : audioStatus === "loading" ? 28 : 14;

  return (
    <div className="space-y-8 pb-56 md:pb-48">
      {/* Original Clean Radio Header */}
      <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-r from-amber-950/70 via-purple-950/50 to-black p-6 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 shadow-[0_0_20px_rgba(251,191,36,0.6)]">
              <Radio className="h-6 w-6 text-black" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-black tracking-tight text-white sm:text-2xl md:text-3xl">
                  {tab === "local" ? "Türk Ulusal Radyoları" : tab === "foreign" ? "Yabancı Dünya Radyoları" : "Tüm Radyo İstasyonları"}
                </h1>
                <span className="rounded-full border border-amber-500/40 bg-amber-500/20 px-3 py-1 text-xs font-black uppercase tracking-wider text-amber-300">
                  {radios.length} İstasyon
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                Kesintisiz canlı müzik, haber ve sohbet yayınları. Yerli ve dünya radyoları ayrı listelenir.
              </p>
            </div>
          </div>
        </div>

        {/* Yerli vs Yabancı Tabs */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          {[
            { id: "local", label: `Yerli Radyolar (${counts.local})` },
            { id: "foreign", label: `Yabancı Radyolar (${counts.foreign})` },
            { id: "all", label: `Tümü (${counts.all})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as "all" | "local" | "foreign")}
              className={`rounded-full px-4 py-2 text-xs font-black uppercase tracking-widest outline-none transition ${
                tab === t.id
                  ? "bg-white font-black text-black shadow-lg"
                  : "bg-white/10 text-white/70 hover:bg-white/20 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Original Station Grid */}
      {radios.length === 0 ? (
        <div className="rounded-3xl border border-white/10 bg-white/5 p-10 text-center text-white/60">
          Bu kategoride aktif radyo istasyonu bulunamadı.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
            {radios.slice(0, shown).map((s, i) => {
              const fk = `radio-${i}`;
              const isFocus = focusedKey === fk;
              const isPlaying = nowPlaying?.id === s.id;
              const logo = getChannelLogo(s.title, s.logoUrl || s.posterUrl, Boolean(s.isForeign));
              const countryBadge =
                s.country && s.country !== "Uluslararası" && s.country !== "GLOBAL"
                  ? s.country
                  : s.isForeign
                    ? "GLOBAL"
                    : "TR";
              const grad = radioGradient(s.title || "Radio");
              return (
                <button
                  key={s.id}
                  ref={(el) => registerRef(fk, el)}
                  data-focus-key={fk}
                  tabIndex={-1}
                  onClick={() => setNowPlaying(s)}
                  className={`cv-auto group flex aspect-[4/3] flex-col items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/5 p-3 outline-none transition active:scale-95 ${
                    isFocus ? "neon-ring scale-105 bg-purple-600/20" : "hover:bg-white/10"
                  } ${isPlaying ? "bg-purple-950/30 ring-2 ring-purple-400/60" : ""}`}
                >
                  {logo ? (
                    <img
                      src={logo}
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
                      className="h-16 w-16 flex-1 rounded-2xl object-contain"
                    />
                  ) : null}
                  <div
                    style={{ display: logo ? "none" : "flex" }}
                    className={`relative h-16 w-16 flex-col items-center justify-center rounded-2xl bg-gradient-to-br ${grad} shadow-lg ring-1 ring-white/20`}
                  >
                    <Radio className="mb-0.5 h-4 w-4 text-white/80" />
                    <span className="text-sm font-black tracking-tight text-white">
                      {s.title.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü0-9]/g, "").slice(0, 3).toUpperCase() || "FM"}
                    </span>
                    <span className="absolute -bottom-1.5 flex items-center gap-0.5 rounded-full border border-white/20 bg-black/85 px-1.5 py-0.5 text-[8px] font-black uppercase text-white/85">
                      {s.isForeign ? <Globe2 className="h-2 w-2 text-cyan-300" /> : null}
                      {countryBadge.slice(0, 6)}
                    </span>
                  </div>
                  <div className="line-clamp-2 text-center text-xs font-black text-white">{s.title}</div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-widest ${
                      isPlaying
                        ? "bg-purple-500 text-white"
                        : s.status === "dead"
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

      {/* Neon Purple Horizontal Glass Radio Player matching Neon_Mor_Kral_FM_Radyo_Aray_z__eac75cdb.png */}
      {nowPlaying && (
        <div
          data-testid="neon-radio-player"
          className="fixed bottom-20 left-1/2 z-30 w-[min(780px,calc(100vw-1.5rem))] -translate-x-1/2 overflow-visible rounded-[28px] border border-[#a855f7]/65 bg-gradient-to-br from-[#130626]/95 via-[#090314]/95 to-[#180630]/95 p-3.5 shadow-[0_0_40px_rgba(168,85,247,0.48),0_20px_50px_rgba(0,0,0,0.85),inset_0_0_26px_rgba(168,85,247,0.22)] backdrop-blur-2xl sm:p-4 md:bottom-5"
        >
          {/* Ambient neon rim glow accents */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-px left-14 right-14 h-[2px] bg-gradient-to-r from-transparent via-[#e879f9] to-transparent opacity-80"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-px left-10 right-10 h-[2px] bg-gradient-to-r from-transparent via-[#a855f7] to-transparent opacity-90"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-px bottom-5 top-5 w-[2px] bg-gradient-to-b from-transparent via-[#d946ef]/80 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-px bottom-5 top-5 w-[2px] bg-gradient-to-b from-transparent via-[#9333ea]/80 to-transparent"
          />

          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
            {/* Left Circular Neon Radio Portal */}
            <div className="relative mx-auto flex h-24 w-24 shrink-0 items-center justify-center sm:mx-0 sm:h-32 sm:w-32">
              {/* Outer pulsing neon halo */}
              <div
                aria-hidden="true"
                className={`absolute inset-0 rounded-full border-2 border-[#d946ef]/80 bg-[radial-gradient(circle,rgba(168,85,247,0.32)_0%,rgba(12,4,26,0.95)_72%)] shadow-[0_0_28px_rgba(217,70,239,0.72),inset_0_0_20px_rgba(168,85,247,0.55)] ${
                  isAudioActive ? "animate-pulse" : ""
                }`}
              />
              {/* Segmented radial tick ring */}
              <svg
                aria-hidden="true"
                viewBox="0 0 120 120"
                className={`pointer-events-none absolute inset-1 h-[calc(100%-8px)] w-[calc(100%-8px)] ${
                  isAudioActive ? "animate-[spin_18s_linear_infinite]" : ""
                }`}
              >
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="#c084fc"
                  strokeWidth="4.5"
                  strokeDasharray="4 6"
                  strokeLinecap="round"
                  opacity="0.72"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="44"
                  fill="none"
                  stroke="#e879f9"
                  strokeWidth="1.5"
                  opacity="0.8"
                />
              </svg>

              {/* Inner logo or iconic neon radio tower */}
              <div className="relative z-10 flex h-16 w-16 flex-col items-center justify-center overflow-hidden rounded-full border border-[#e879f9]/60 bg-[#0d051a]/95 shadow-[0_0_16px_rgba(192,132,252,0.55)] sm:h-20 sm:w-20">
                {activeLogo ? (
                  <img
                    src={activeLogo}
                    alt={nowPlaying.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full bg-white/95 object-contain p-1.5"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center">
                    <svg viewBox="0 0 48 34" className="h-7 w-9 text-purple-200 drop-shadow-[0_0_6px_rgba(217,70,239,0.95)] sm:h-8 sm:w-10" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                      <path d="M24 12 L24 31" />
                      <path d="M17 31 L24 12 L31 31" />
                      <path d="M19.5 24 L28.5 24" />
                      <circle cx="24" cy="10" r="2.2" fill="currentColor" stroke="none" />
                      <path d="M17 6 A10 10 0 0 0 17 16" />
                      <path d="M12 3 A16 16 0 0 0 12 19" opacity="0.7" />
                      <path d="M31 6 A10 10 0 0 1 31 16" />
                      <path d="M36 3 A16 16 0 0 1 36 19" opacity="0.7" />
                    </svg>
                    <span className="mt-0.5 text-[9px] font-black italic tracking-widest text-white sm:text-[10px]">
                      RADIO
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Right Main Deck */}
            <div className="min-w-0 flex-1 space-y-2.5">
              {/* Top row: status badge + title + live equalizer + corner controls */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#120b24]/90 px-2.5 py-0.5 text-[10px] font-bold text-white/95 shadow-inner">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          audioStatus === "error"
                            ? "bg-rose-500 shadow-[0_0_8px_#f43f5e]"
                            : audioStatus === "loading"
                              ? "animate-pulse bg-amber-400 shadow-[0_0_8px_#fbbf24]"
                              : "animate-pulse bg-emerald-400 shadow-[0_0_8px_#34d399]"
                        }`}
                      />
                      {audioStatus === "error"
                        ? "Bağlantı Yok"
                        : audioStatus === "loading"
                          ? "Bağlanıyor…"
                          : "Canlı Yayın"}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xl font-black italic tracking-tight text-white drop-shadow-[0_0_12px_rgba(255,255,255,0.22)] sm:text-2xl">
                    {nowPlaying.title}
                  </div>
                  <div className="truncate text-xs italic text-[#c4b5fd]/90">
                    {audioStatus === "error"
                      ? "İstasyon şu anda yanıt vermiyor"
                      : nowPlaying.subCategory || (nowPlaying.isForeign ? nowPlaying.country || "Dünya Radyosu" : "Müzik Her Yerde")}
                  </div>
                </div>

                {/* Live Segmented Neon Purple Equalizer */}
                <div
                  aria-hidden="true"
                  className="hidden h-14 items-end gap-[3px] pr-1 sm:flex"
                >
                  {eqBaseHeights.map((baseH, idx) => {
                    const dynamicH = isAudioActive
                      ? Math.max(18, Math.min(100, baseH + Math.sin(elapsedSec * 1.9 + idx * 0.8) * 26))
                      : Math.max(14, Math.round(baseH * 0.35));
                    return (
                      <div
                        key={idx}
                        className="w-[5px] rounded-[2px] transition-all duration-300"
                        style={{
                          height: `${dynamicH}%`,
                          backgroundImage:
                            "repeating-linear-gradient(to top, #c084fc 0px, #c084fc 4px, transparent 4px, transparent 6px)",
                          filter: isAudioActive ? "drop-shadow(0 0 5px rgba(217,70,239,0.75))" : "none",
                          opacity: isAudioActive ? 0.95 : 0.45,
                        }}
                      />
                    );
                  })}
                </div>

                {/* Subtle top-right Settings & Close controls */}
                <div className="relative flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen((o) => !o)}
                    aria-label="Oynatıcı ayarları"
                    className="rounded-lg p-1.5 text-purple-200/75 transition hover:bg-purple-500/20 hover:text-white"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setNowPlaying(null);
                    }}
                    aria-label="Kapat"
                    className="rounded-lg p-1.5 text-purple-200/75 transition hover:bg-purple-500/20 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>

                  {settingsOpen && (
                    <div className="absolute bottom-full right-0 mb-2 w-52 space-y-2.5 rounded-xl border border-purple-400/40 bg-[#140a26]/95 p-3 text-xs shadow-[0_12px_36px_rgba(0,0,0,0.8)] backdrop-blur-xl">
                      <div className="font-bold text-white/95">Bağlantı Modu</div>
                      <div className="grid grid-cols-2 gap-1 rounded-full bg-[#0b0516] p-0.5 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setPreferProxy(false)}
                          className={`rounded-full py-1 transition ${
                            !preferProxy ? "bg-gradient-to-r from-[#a855f7] to-[#7c3aed] text-white" : "text-white/60"
                          }`}
                        >
                          Otomatik
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreferProxy(true)}
                          className={`rounded-full py-1 transition ${
                            preferProxy ? "bg-gradient-to-r from-[#a855f7] to-[#7c3aed] text-white" : "text-white/60"
                          }`}
                        >
                          Proxy
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRadioRetry((n) => n + 1);
                          setSettingsOpen(false);
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-purple-400/30 bg-purple-600/25 py-1.5 font-bold text-white transition hover:bg-purple-600/40"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Yeniden Bağlan
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Full-width glowing magenta -> purple progress bar */}
              <div className="space-y-1">
                <div className="relative h-1.5 w-full rounded-full bg-[#2a1d44]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#a855f7] via-[#d946ef] to-[#f0abfc] shadow-[0_0_12px_rgba(217,70,239,0.85)] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                  <span
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.95),0_0_20px_rgba(217,70,239,0.9)] transition-all duration-300"
                    style={{ left: `${progressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums text-white/80">
                  <span>{formatElapsed(elapsedSec)}</span>
                  <span className="uppercase tracking-wider text-purple-200/80">
                    {audioStatus === "error" ? "ERR" : audioMode === "direct" ? "CANLI · CDN" : "CANLI · PROXY"}
                  </span>
                </div>
              </div>

              {/* Bottom transport + volume row matching reference */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                <div className="flex items-center gap-2.5 sm:gap-3.5">
                  <button
                    type="button"
                    onClick={() => setShuffleOn((s) => !s)}
                    aria-label="Karışık"
                    className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
                      shuffleOn
                        ? "border-[#e879f9] bg-purple-600/35 text-white shadow-[0_0_12px_rgba(232,121,249,0.55)]"
                        : "border-purple-400/30 bg-[#140a26]/80 text-white/80 hover:border-purple-300/60 hover:text-white"
                    }`}
                  >
                    <Shuffle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={playPrev}
                    aria-label="Önceki istasyon"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-purple-400/45 bg-[#160b2b]/85 text-white transition hover:border-purple-300 hover:bg-purple-800/40"
                  >
                    <SkipBack className="h-4 w-4 fill-white" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const a = audioRef.current;
                      if (!a) return;
                      if (audioStatus === "error") {
                        setRadioRetry((n) => n + 1);
                        return;
                      }
                      if (a.paused) {
                        a.play().catch(() => {});
                        setPaused(false);
                      } else {
                        a.pause();
                        setPaused(true);
                      }
                    }}
                    aria-label={paused ? "Oynat" : "Duraklat"}
                    className="flex h-13 w-13 items-center justify-center rounded-full border-2 border-[#e879f9] bg-gradient-to-br from-[#7e22ce] via-[#581c87] to-[#2e1065] text-white shadow-[0_0_26px_rgba(192,132,252,0.85),inset_0_0_14px_rgba(232,121,249,0.5)] transition hover:scale-105 active:scale-95"
                  >
                    {paused ? <Play className="ml-0.5 h-5 w-5 fill-white" /> : <Pause className="h-5 w-5 fill-white" />}
                  </button>
                  <button
                    type="button"
                    onClick={playNext}
                    aria-label="Sonraki istasyon"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-purple-400/45 bg-[#160b2b]/85 text-white transition hover:border-purple-300 hover:bg-purple-800/40"
                  >
                    <SkipForward className="h-4 w-4 fill-white" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepeatOn((r) => !r)}
                    aria-label="Tekrar"
                    className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
                      repeatOn
                        ? "border-[#e879f9] bg-purple-600/35 text-white shadow-[0_0_12px_rgba(232,121,249,0.55)]"
                        : "border-purple-400/30 bg-[#140a26]/80 text-white/80 hover:border-purple-300/60 hover:text-white"
                    }`}
                  >
                    <Repeat className="h-4 w-4" />
                  </button>
                </div>

                {/* Divider + Inline Neon Volume Slider */}
                <div className="flex flex-1 items-center justify-end gap-2.5 sm:max-w-[200px]">
                  <span aria-hidden="true" className="hidden h-7 w-px bg-white/20 sm:block" />
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? "Sesi aç" : "Sessize al"}
                    className="text-white/90 transition hover:text-white"
                  >
                    {muted || volume === 0 ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                  </button>
                  <div className="relative flex h-5 flex-1 items-center">
                    <div className="h-1.5 w-full rounded-full bg-[#2a1d44]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#a855f7] via-[#d946ef] to-[#f0abfc] shadow-[0_0_8px_rgba(217,70,239,0.85)]"
                        style={{ width: `${(muted ? 0 : volume) * 100}%` }}
                      />
                    </div>
                    <span
                      className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.95)]"
                      style={{ left: `${(muted ? 0 : volume) * 100}%` }}
                    />
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={muted ? 0 : volume}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setVolume(v);
                        if (v > 0 && muted) setMuted(false);
                      }}
                      aria-label="Ses düzeyi"
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <audio ref={audioRef} hidden />
        </div>
      )}
    </div>
  );
}
