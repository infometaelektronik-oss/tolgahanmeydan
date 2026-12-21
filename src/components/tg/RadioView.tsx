import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import {
  Radio,
  Play,
  Pause,
  Volume2,
  VolumeX,
  SkipBack,
  SkipForward,
  Mic,
  ChevronDown,
  ChevronUp,
  X,
  RefreshCw,
} from "lucide-react";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { proxiedStreamUrl } from "./v2-helpers";

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
};

const WAVE_ENVELOPE = [
  14, 18, 22, 16, 28, 36, 24, 42, 32, 54,
  40, 68, 48, 80, 62, 92, 74, 100, 84, 96,
  72, 86, 60, 74, 46, 60, 36, 48, 28, 38,
  24, 30, 18, 24, 16, 14,
];

function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function detectStreamFormat(url?: string): string {
  if (!url) return "CANLI";
  if (/\.m3u8(?:\?|$)/i.test(url)) return "HLS";
  if (/\.aac(?:\?|$)|aacp/i.test(url)) return "AAC";
  if (/\.ogg(?:\?|$)/i.test(url)) return "OGG";
  return "MP3";
}

function StationBadge({
  station,
  size = "lg",
}: {
  station: UserStream;
  size?: "lg" | "sm";
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const logo = station.logoUrl || station.posterUrl;

  useEffect(() => {
    setImgFailed(false);
  }, [station.id, logo]);

  const dim = size === "lg" ? "h-14 w-14 sm:h-16 sm:w-16" : "h-9 w-9";

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-fuchsia-300/60 bg-gradient-to-br from-[#2a0f4d] via-[#130624] to-[#080311] p-1 shadow-[0_0_24px_rgba(168,85,247,0.6),inset_0_0_16px_rgba(192,132,252,0.28)] ${dim}`}
    >
      {logo && !imgFailed ? (
        <img
          src={logo}
          alt={station.title}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full rounded-full object-contain bg-[#0e061b]"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-[radial-gradient(circle_at_center,_rgba(192,38,211,0.35),_rgba(18,7,34,0.95))]">
          <Mic
            className={`${size === "lg" ? "h-6 w-6" : "h-4 w-4"} text-fuchsia-200 drop-shadow-[0_0_8px_rgba(217,70,239,0.9)]`}
          />
          {size === "lg" && (
            <span className="mt-0.5 max-w-[44px] truncate text-[7px] font-black uppercase tracking-wider text-purple-200/90">
              {station.title.split(" ")[0]}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function RadioView({ focusedKey, registerRef, streams }: Props) {
  const allRadios = useMemo(
    () =>
      streams.filter(
        (s) =>
          s.category === "Radio" &&
          !(s.sourceUrl || "").includes("ais-dev-huuxdzemgo7ekmtcd74fbq"),
      ),
    [streams],
  );
  const [tab, setTab] = useState<"all" | "local" | "foreign">("local");
  const [nowPlaying, setNowPlaying] = useState<UserStream | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [shown, setShown] = useState(60);

  useEffect(() => {
    setShown(60);
  }, [tab]);

  const radios = useMemo(() => {
    const trRe =
      /türk|turk|power|kral|alem|süper|super|slow|trt|best|radyo\s*d|show|viva|joy|turkuvaz|ntv|akra|baba|fenomen|metro|pal|virgin|dinamo|lokum|90lar|damar|ankara|şiran|siran|radyo\s*7|voyage|altın/i;
    return allRadios
      .filter((r) => {
        const isTurkish =
          !r.isForeign &&
          (r.country === "Türkiye" ||
            (r.subCategory || "").includes("Yerli") ||
            trRe.test(r.title));
        if (tab === "local") return isTurkish;
        if (tab === "foreign") return !isTurkish;
        return true;
      })
      .sort((a, b) => {
        const aTr = !a.isForeign && (a.country === "Türkiye" || trRe.test(a.title));
        const bTr = !b.isForeign && (b.country === "Türkiye" || trRe.test(b.title));
        if (aTr && !bTr) return -1;
        if (!aTr && bTr) return 1;
        return (a.sortOrder || 999) - (b.sortOrder || 999);
      });
  }, [allRadios, tab]);

  // Load & play active radio stream (HLS or direct audio)
  useEffect(() => {
    const audio = audioRef.current;
    const rawSrc = nowPlaying?.sourceUrl;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (!audio) return;
    if (!rawSrc) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      return;
    }
    const src = proxiedStreamUrl(rawSrc, nowPlaying?.referer);
    if (/\.m3u8(?:\?|$)/i.test(rawSrc) && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hls.loadSource(src);
      hls.attachMedia(audio);
      hlsRef.current = hls;
    } else {
      audio.src = src;
    }
    audio.volume = muted ? 0 : volume;
    audio.muted = muted;
    setPaused(false);
    audio.play().catch(() => setPaused(true));
    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [nowPlaying?.id, nowPlaying?.sourceUrl, nowPlaying?.referer, reloadNonce]);

  // Sync volume & mute live without reinitializing stream
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = muted;
    audio.volume = muted ? 0 : volume;
  }, [muted, volume]);

  // Reset timer on station change and tick while playing
  useEffect(() => {
    setElapsedSec(0);
  }, [nowPlaying?.id]);

  useEffect(() => {
    if (!nowPlaying || paused) return;
    const id = window.setInterval(() => setElapsedSec((prev) => prev + 1), 1000);
    return () => window.clearInterval(id);
  }, [nowPlaying, paused]);

  const handleTogglePlay = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) {
      a.play()
        .then(() => setPaused(false))
        .catch(() => setPaused(true));
    } else {
      a.pause();
      setPaused(true);
    }
  }, []);

  const handleStepStation = useCallback(
    (delta: number) => {
      if (!radios.length) return;
      const idx = nowPlaying ? radios.findIndex((r) => r.id === nowPlaying.id) : -1;
      const nextIdx =
        idx < 0 ? 0 : (idx + delta + radios.length) % radios.length;
      setNowPlaying(radios[nextIdx]);
    },
    [radios, nowPlaying],
  );

  const handleStopClose = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.removeAttribute("src");
      a.load();
    }
    setNowPlaying(null);
    setPaused(false);
    setMinimized(false);
  }, []);

  const streamFormat = detectStreamFormat(nowPlaying?.sourceUrl);
  const volumePercent = Math.round((muted ? 0 : volume) * 100);

  return (
    <div className={`space-y-6 ${nowPlaying ? "pb-44 md:pb-36" : "pb-10"}`}>
      {/* Persistent audio element mounted when playing */}
      <audio
        ref={audioRef}
        hidden
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
      />

      {/* Neon Violet Radio Banner */}
      <div className="tg-neon-panel rounded-3xl border p-5 sm:p-6 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border border-purple-400/50 bg-[#0b0416] p-1.5 shadow-[0_0_24px_rgba(168,85,247,0.5)]">
              <img
                src="/assets/nav-icons/radio.png"
                alt=""
                aria-hidden="true"
                className="h-full w-full rounded-xl object-cover scale-110"
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-black tracking-tight text-white sm:text-2xl md:text-3xl">
                  {tab === "local"
                    ? "Türk Ulusal Radyoları"
                    : tab === "foreign"
                      ? "Yabancı Dünya Radyoları"
                      : "Tüm Radyo İstasyonları"}
                </h1>
                <span className="rounded-lg border border-purple-400/40 bg-purple-500/20 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-purple-200 tabular-nums">
                  {radios.length} İstasyon
                </span>
              </div>
              <p className="mt-1 text-xs text-purple-100/70 sm:text-sm">
                Kesintisiz canlı müzik, haber ve sohbet yayınları. Türkiye&apos;nin ve dünyanın seçkin radyo frekansları.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "local", label: "Yerli Radyolar" },
              { id: "foreign", label: "Yabancı Radyolar" },
              { id: "all", label: "Tümü" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as "all" | "local" | "foreign")}
                className={`rounded-xl border px-4 py-2 text-xs font-black uppercase tracking-wider outline-none transition active:scale-95 ${
                  tab === t.id
                    ? "border-fuchsia-300/70 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow-[0_0_20px_rgba(168,85,247,0.55)]"
                    : "border-purple-500/25 bg-purple-950/35 text-purple-100/75 hover:border-purple-400/45 hover:bg-purple-900/45 hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {radios.length === 0 ? (
        <div className="rounded-3xl border border-purple-500/25 bg-purple-950/20 p-10 text-center text-purple-200/70">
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
                  onClick={() => setNowPlaying(s)}
                  className={`cv-auto group flex aspect-[4/3] flex-col items-center justify-between gap-2 rounded-2xl border p-3.5 outline-none transition-all duration-200 active:scale-95 ${
                    isFocus
                      ? "neon-ring scale-105 border-fuchsia-300/80 bg-gradient-to-b from-purple-800/45 to-[#120724]"
                      : isPlaying
                        ? "border-fuchsia-400/75 bg-gradient-to-b from-purple-900/55 via-[#180a2f] to-[#0c0518] shadow-[0_0_24px_rgba(168,85,247,0.42)]"
                        : "border-purple-500/20 bg-gradient-to-b from-[#170b2b]/80 to-[#0b0416]/95 hover:border-purple-400/50 hover:bg-purple-900/35 hover:shadow-[0_0_18px_rgba(147,51,234,0.28)]"
                  }`}
                >
                  {s.logoUrl || s.posterUrl ? (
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
                      className="h-16 w-16 flex-1 rounded-full object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.45)] transition-transform duration-200 group-hover:scale-105"
                    />
                  ) : null}
                  <div
                    style={{ display: s.logoUrl || s.posterUrl ? "none" : "flex" }}
                    className="h-14 w-14 items-center justify-center rounded-full border border-fuchsia-400/40 bg-gradient-to-br from-purple-600 to-fuchsia-700 text-lg font-black text-white shadow-[0_0_16px_rgba(168,85,247,0.45)]"
                  >
                    {s.title.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="line-clamp-2 text-center text-xs font-black text-white">
                    {s.title}
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[9px] font-black uppercase tracking-widest ${
                      isPlaying
                        ? "border border-fuchsia-300/60 bg-fuchsia-500/25 text-fuchsia-200"
                        : s.status === "dead"
                          ? "bg-red-600/80 text-white"
                          : s.status === "degraded"
                            ? "bg-amber-500/80 text-black"
                            : "bg-emerald-500/20 text-emerald-300 border border-emerald-400/35"
                    }`}
                  >
                    {isPlaying
                      ? paused
                        ? "Duraklatıldı"
                        : "Çalıyor"
                      : s.status === "dead"
                        ? "Kapalı"
                        : s.status === "degraded"
                          ? "Zayıf"
                          : "Canlı"}
                  </span>
                </button>
              );
            })}
          </div>
          {radios.length > shown && (
            <button
              onClick={() => setShown((n) => n + 60)}
              className="mt-6 w-full rounded-2xl border border-purple-500/30 bg-purple-950/35 px-5 py-3.5 text-sm font-black text-purple-100 transition hover:border-purple-400/50 hover:bg-purple-900/45"
            >
              Daha fazla göster ({radios.length - shown} istasyon daha)
            </button>
          )}
        </>
      )}

      {/* === COMPACT NEON PURPLE RADIO MINI-PLAYER === */}
      {nowPlaying && (
        <div
          data-testid="neon-radio-player"
          className={`fixed bottom-[76px] left-1/2 z-40 w-[min(780px,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden rounded-[22px] border border-purple-400/45 bg-gradient-to-r from-[#1a0b33]/96 via-[#0d051a]/96 to-[#160a2c]/96 shadow-[0_14px_48px_rgba(0,0,0,0.7),0_0_32px_rgba(147,51,234,0.38),inset_0_1px_0_rgba(233,213,255,0.2)] backdrop-blur-2xl transition-all duration-300 md:bottom-5 ${
            minimized ? "px-3.5 py-2" : "px-4 py-3 sm:px-5 sm:py-3.5"
          }`}
        >
          {/* Ambient violet glow highlights */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-8 -top-10 h-28 w-40 rounded-full bg-purple-600/25 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-0 h-px w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-fuchsia-400/70 to-transparent"
          />

          {minimized ? (
            /* Minimized slim single-line dock */
            <div className="relative flex items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <StationBadge station={nowPlaying} size="sm" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-black text-white">{nowPlaying.title}</div>
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-purple-300">
                    <span className={`h-1.5 w-1.5 rounded-full ${paused ? "bg-amber-400" : "bg-fuchsia-400 animate-pulse"}`} />
                    <span>{paused ? "Duraklatıldı" : "Canlı yayında"}</span>
                    <span className="font-mono text-purple-200/75 tabular-nums">{formatElapsed(elapsedSec)}</span>
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  onClick={() => handleStepStation(-1)}
                  aria-label="Önceki istasyon"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-purple-400/30 bg-purple-950/60 text-white transition hover:border-purple-300 hover:bg-purple-800/60 active:scale-95"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={handleTogglePlay}
                  aria-label={paused ? "Oynat" : "Duraklat"}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-fuchsia-300/80 bg-gradient-to-br from-purple-600/85 to-fuchsia-600/85 text-white shadow-[0_0_16px_rgba(192,132,252,0.65)] transition hover:scale-105 active:scale-95"
                >
                  {paused ? <Play className="h-4 w-4 translate-x-[1px] fill-white" /> : <Pause className="h-4 w-4 fill-white" />}
                </button>
                <button
                  onClick={() => handleStepStation(1)}
                  aria-label="Sonraki istasyon"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-purple-400/30 bg-purple-950/60 text-white transition hover:border-purple-300 hover:bg-purple-800/60 active:scale-95"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setMinimized(false)}
                  aria-label="Oynatıcıyı büyüt"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-purple-400/30 bg-white/5 text-purple-200 transition hover:bg-white/15"
                >
                  <ChevronUp className="h-4 w-4" />
                </button>
                <button
                  onClick={handleStopClose}
                  aria-label="Radyoyu kapat"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-red-400/30 bg-red-500/10 text-red-200 transition hover:bg-red-500/25"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            /* Full compact Neon Mor Radio Mini-Player matching reference design */
            <div className="relative space-y-2.5">
              {/* Top main row: Station Info + Controls + Expand/Close */}
              <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap sm:gap-4">
                {/* Left: Glowing circular logo + station metadata */}
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <StationBadge station={nowPlaying} size="lg" />
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 rounded-md border border-purple-400/40 bg-purple-600/25 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.14em] text-purple-100">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          paused ? "bg-amber-400" : "bg-fuchsia-400 animate-pulse shadow-[0_0_8px_rgba(232,121,249,0.95)]"
                        }`}
                      />
                      {paused ? "DURAKLATILDI" : "CANLI YAYIN"}
                    </div>
                    <div className="mt-1 truncate text-base font-black leading-tight text-white sm:text-lg">
                      {nowPlaying.title}
                    </div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-purple-300/90">
                      RADYO · {streamFormat}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-purple-200/80">
                      <span className="inline-flex h-3 items-center gap-[2px]" aria-hidden="true">
                        {[55, 100, 70, 90, 45].map((h, i) => (
                          <span
                            key={i}
                            className={`tg-eq-bar w-[2px] rounded-full bg-purple-400 ${paused ? "tg-eq-paused" : ""}`}
                            style={{
                              height: `${h}%`,
                              animationDelay: `${i * 0.14}s`,
                            }}
                          />
                        ))}
                      </span>
                      <span>{paused ? "Duraklatıldı" : "Şu an yayında"}</span>
                    </div>
                  </div>
                </div>

                {/* Center: Transport buttons */}
                <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleStepStation(-1)}
                    aria-label="Önceki istasyon"
                    title="Önceki istasyon"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-purple-400/30 bg-[#150826]/90 text-white shadow-[0_0_12px_rgba(126,34,206,0.22)] transition hover:border-purple-300/70 hover:bg-purple-800/50 active:scale-95"
                  >
                    <SkipBack className="h-4 w-4 fill-white" />
                  </button>
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={paused ? "Oynat" : "Duraklat"}
                    title={paused ? "Oynat" : "Duraklat"}
                    className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-fuchsia-300/85 bg-gradient-to-br from-[#32125e] via-[#1c0938] to-[#2e1058] text-white shadow-[0_0_26px_rgba(192,132,252,0.7),inset_0_0_16px_rgba(217,70,239,0.45)] transition hover:scale-105 active:scale-95"
                  >
                    {paused ? (
                      <Play className="h-5 w-5 translate-x-[1px] fill-white drop-shadow-[0_0_6px_rgba(255,255,255,0.7)]" />
                    ) : (
                      <Pause className="h-5 w-5 fill-white drop-shadow-[0_0_6px_rgba(255,255,255,0.7)]" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepStation(1)}
                    aria-label="Sonraki istasyon"
                    title="Sonraki istasyon"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-purple-400/30 bg-[#150826]/90 text-white shadow-[0_0_12px_rgba(126,34,206,0.22)] transition hover:border-purple-300/70 hover:bg-purple-800/50 active:scale-95"
                  >
                    <SkipForward className="h-4 w-4 fill-white" />
                  </button>
                </div>

                {/* Right: Volume + Reconnect + Minimize + Close */}
                <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? "Sesi aç" : "Sessize al"}
                    title={muted ? "Sesi aç" : "Sessize al"}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-purple-400/30 bg-[#150826]/90 text-purple-100 transition hover:border-purple-300 hover:bg-purple-800/50 active:scale-95"
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="h-3.5 w-3.5 text-fuchsia-300" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <div className="relative flex w-20 items-center sm:w-24">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={volumePercent}
                      aria-label="Ses düzeyi"
                      onChange={(e) => {
                        const val = Number(e.target.value) / 100;
                        setVolume(val);
                        if (val > 0 && muted) setMuted(false);
                      }}
                      style={{
                        background: `linear-gradient(90deg, #9333ea 0%, #c084fc ${volumePercent}%, rgba(168,85,247,0.2) ${volumePercent}%, rgba(168,85,247,0.2) 100%)`,
                      }}
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-full accent-fuchsia-400 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setReloadNonce((n) => n + 1)}
                    aria-label="Yayını yenile"
                    title="Yayını yeniden bağla"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-purple-400/30 bg-[#150826]/90 text-purple-200 transition hover:border-purple-300 hover:text-white active:scale-95"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMinimized(true)}
                    aria-label="Oynatıcıyı küçült"
                    title="Küçült"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-purple-400/30 bg-[#150826]/90 text-purple-200 transition hover:border-purple-300 hover:text-white active:scale-95"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleStopClose}
                    aria-label="Radyoyu kapat"
                    title="Durdur ve kapat"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-red-400/35 bg-red-500/12 text-red-200 transition hover:border-red-400 hover:bg-red-500/25 active:scale-95"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Bottom strip: Quality badge + symmetric neon waveform + Timer + Signal */}
              <div className="flex items-center justify-between gap-3 border-t border-purple-500/20 pt-2">
                <div className="flex shrink-0 items-center gap-2 rounded-lg border border-purple-400/20 bg-purple-950/35 px-2.5 py-1 text-[10px] font-semibold text-purple-100/80">
                  <Radio className="h-3 w-3 text-purple-400" />
                  <span className="hidden sm:inline">Yayın kalitesi:</span>
                  <span className="font-bold text-fuchsia-300">Yüksek</span>
                </div>

                {/* Live animated purple waveform visualizer */}
                <div
                  aria-hidden="true"
                  className="flex h-5 flex-1 items-center justify-center gap-[2px] overflow-hidden px-1"
                >
                  {WAVE_ENVELOPE.map((heightPct, i) => (
                    <span
                      key={i}
                      className={`tg-eq-bar w-[2px] rounded-full bg-gradient-to-t from-purple-700 via-fuchsia-400 to-purple-300 ${
                        paused ? "tg-eq-paused" : ""
                      }`}
                      style={{
                        height: `${heightPct}%`,
                        animationDuration: `${0.9 + (i % 5) * 0.14}s`,
                        animationDelay: `${(i % 9) * 0.08}s`,
                      }}
                    />
                  ))}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold text-purple-100/90 tabular-nums">
                    {formatElapsed(elapsedSec)}
                  </span>
                  <span className="rounded-md border border-purple-400/35 bg-purple-600/25 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-purple-100">
                    {streamFormat}
                  </span>
                  <span className="flex h-3.5 items-end gap-[2px]" aria-label="Canlı sinyal" title="Canlı sinyal">
                    <span className={`h-[35%] w-[2.5px] rounded-sm ${paused ? "bg-white/25" : "bg-emerald-400"}`} />
                    <span className={`h-[58%] w-[2.5px] rounded-sm ${paused ? "bg-white/25" : "bg-emerald-400"}`} />
                    <span className={`h-[80%] w-[2.5px] rounded-sm ${paused ? "bg-white/25" : "bg-emerald-400"}`} />
                    <span className={`h-full w-[2.5px] rounded-sm ${paused ? "bg-white/25" : "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"}`} />
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
