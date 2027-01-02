import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { resolvePlayableUrl } from "../../lib/coreEnginePlayer";
import {
  Play,
  Pause,
  X,
  Volume2,
  VolumeX,
  SkipBack,
  SkipForward,
  Maximize2,
  Settings2,
  Check,
  Sparkles,
  AudioWaveform,
  Languages,
  Volume1,
  Mic,
  Activity,
  Subtitles,
  Wifi,
  RefreshCw,
  Zap,
  AlertTriangle,
} from "lucide-react";
import type { Media } from "./data";
import { computeLiveOffsetSeconds, needsProxy, shouldShowTGTVWatermark } from "./v2-helpers";
import { getTGTVLogo } from "@/lib/tg-tv.functions";
import { FavoriteButton } from "./FavoriteButton";
import { TGTVAnimatedLogo } from "./TGTVAnimatedLogo";
import { customerFetch } from "@/lib/customer-session.client";
import {
  base64AudioToObjectUrl,
  captureVideoFrameBase64,
  readActiveSubtitleCue,
  recordVideoAudioChunk,
  type DubbingResult,
  type DubbingStatusResponse,
  type DubbingVoiceRole,
} from "../../lib/liveDubbingClient";

const FALLBACK_POSTER = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";

type Props = {
  media: Media;
  onClose: () => void;
  playlist?: Media[];
  onAutoNext?: (media: Media) => void;
};

const RESOLUTIONS = [
  { id: "auto", label: "Otomatik", note: "Bağlantıya göre" },
  { id: "2160", label: "4K Ultra HD", note: "2160p · HDR" },
  { id: "1080", label: "Full HD", note: "1080p" },
  { id: "720", label: "HD", note: "720p" },
  { id: "480", label: "SD", note: "480p" },
  { id: "360", label: "Veri Tasarrufu", note: "360p" },
] as const;

const YT_QUALITY_TO_HEIGHT: Record<string, number> = {
  highres: 2160,
  hd2160: 2160,
  hd1440: 1440,
  hd1080: 1080,
  hd720: 720,
  large: 480,
  medium: 360,
  small: 240,
  tiny: 144,
};

const HEIGHT_TO_YT_QUALITY: Record<number, string> = {
  2160: "highres",
  1440: "hd1440",
  1080: "hd1080",
  720: "hd720",
  480: "large",
  360: "medium",
};

function getYouTubeVideoId(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i);
  return match && match[1] ? match[1] : null;
}

export function VideoPlayer({ media, onClose, playlist = [], onAutoNext }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytPlayerRef = useRef<any>(null);
  const ytMountRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const filtersRef = useRef<{ bass: BiquadFilterNode; dialog: BiquadFilterNode } | null>(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [resolution, setResolution] = useState<string>("auto");
  const [showRes, setShowRes] = useState(false);
  const [uiVisible, setUiVisible] = useState(true);
  const [remaster, setRemaster] = useState(true);
  const [smartAudio, setSmartAudio] = useState(true);
  const [audioMode, setAudioMode] = useState("Sahne");
  const [isFs, setIsFs] = useState(false);
  const [volume, setVolume] = useState(1);
  const hlsRef = useRef<Hls | null>(null);
  const [audioTracks, setAudioTracks] = useState<{ id: number; label: string }[]>([]);
  const [subTracks, setSubTracks] = useState<{ id: number; label: string }[]>([]);
  const [activeAudio, setActiveAudio] = useState<number>(-1);
  const [activeSub, setActiveSub] = useState<number>(-1);
  const [showLang, setShowLang] = useState(false);
  const [aiDubEnabled, setAiDubEnabled] = useState(false);
  const [aiDubVoice, setAiDubVoice] = useState<DubbingVoiceRole | "auto">("auto");
  const [aiDubStatus, setAiDubStatus] = useState<DubbingStatusResponse | null>(null);
  const [aiDubBusy, setAiDubBusy] = useState(false);
  const [aiDubTesting, setAiDubTesting] = useState(false);
  const [aiDubNote, setAiDubNote] = useState<string | null>(null);
  const [aiDubLine, setAiDubLine] = useState<{
    text: string;
    speakerLabel: string;
    speakerEmoji: string;
    emotion?: string;
    source: "subtitle" | "gemini_audio";
  } | null>(null);
  const dubAudioRef = useRef<HTMLAudioElement | null>(null);
  const dubAudioUrlRef = useRef<string | null>(null);
  const dubDuckingRef = useRef(false);
  const dubLastCueRef = useRef("");
  const dubLastSpeakerRef = useRef<DubbingVoiceRole | undefined>(undefined);
  const dubHistoryRef = useRef<Array<{ source?: string; turkish?: string; speaker?: string }>>([]);
  const dubInFlightRef = useRef(false);
  const dubVolumeRef = useRef(1);
  const [levels, setLevels] = useState<number[]>([]);
  const [currentHeight, setCurrentHeight] = useState<number | null>(null);
  const [switchNote, setSwitchNote] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Stream Error & Retry State
  const [streamError, setStreamError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState<number>(0);
  const [ytSessionKey, setYtSessionKey] = useState<number>(0);
  const [ytUseNocookie, setYtUseNocookie] = useState<boolean>(true);
  const ytStateRef = useRef<number>(-1);
  const ytStartAtRef = useRef<number>(0);
  const ytDidSeekRef = useRef<boolean>(false);
  const ytTriedHostFlipRef = useRef<boolean>(false);
  const hadCaptionsRef = useRef<boolean>(false);

  // 2. Adaptive Bitrate & Anti-Freeze State
  const [adaptiveBadge, setAdaptiveBadge] = useState<string | null>(null);

  // 3. Speed Test & Universal Backup Failover
  const [overrideSourceUrl, setOverrideSourceUrl] = useState<string | null>(null);
  const [showSpeedModal, setShowSpeedModal] = useState(false);
  const [speedTesting, setSpeedTesting] = useState(false);
  const [speedResult, setSpeedResult] = useState<any>(null);
  const triedUrlsRef = useRef<string[]>([]);
  const ytResolvedBypassRef = useRef<Set<string>>(new Set());
  const onAutoNextRef = useRef(onAutoNext);
  const onCloseRef = useRef(onClose);
  const playlistRef = useRef(playlist);
  onAutoNextRef.current = onAutoNext;
  onCloseRef.current = onClose;
  playlistRef.current = playlist;

  const isLinearLiveTv = Boolean(media.isLive && !media.channelId);
  const rawStreamUrl = overrideSourceUrl || media.video;
  const ytVideoId = getYouTubeVideoId(rawStreamUrl);
  const isYouTube = Boolean(ytVideoId);
  const activePlayableUrl = rawStreamUrl;

  const handleRunSpeedTest = async (forceFailover = false) => {
    setSpeedTesting(true);
    try {
      const activeStreamUrl = overrideSourceUrl || media.video || "";
      if (forceFailover && activeStreamUrl && !triedUrlsRef.current.includes(activeStreamUrl)) {
        triedUrlsRef.current.push(activeStreamUrl);
      }
      const res = await fetch("/api/diagnostics/speed-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          streamUrl: activeStreamUrl,
          streamId: media.streamId || media.id,
          title: media.title,
          category: media.genre,
          forceFailover,
          excludedUrls: triedUrlsRef.current,
        }),
      });
      const data = await res.json();
      setSpeedResult(data);
      if (data.failoverTriggered && data.switchedToUrl) {
        if (!triedUrlsRef.current.includes(data.switchedToUrl)) {
          triedUrlsRef.current.push(data.switchedToUrl);
        }
        setOverrideSourceUrl(data.switchedToUrl);
        setStreamError(null);
        setSwitchNote(`⚡ Yedek Sunucuya Geçildi (Ping: ${data.pingMs}ms)`);
        setTimeout(() => setSwitchNote(null), 5000);
      } else if (forceFailover && media.isLive && playlist.length > 1 && onAutoNext) {
        const curIdx = playlist.findIndex((item) => item.id === media.id || item.video === media.video);
        const candidates = [
          ...playlist.slice(curIdx + 1),
          ...playlist.slice(0, Math.max(0, curIdx)),
        ].filter((item) => item.video && item.id !== media.id && !triedUrlsRef.current.includes(item.video));
        const nextChannel = candidates[0];
        if (nextChannel) {
          setStreamError(null);
          setShowSpeedModal(false);
          onAutoNext(nextChannel);
          return;
        }
        setSwitchNote(data.message || "Bu içerik için çalışan ek yedek sunucu bulunamadı.");
      } else if (forceFailover) {
        setSwitchNote(data.message || "Bu içerik için ek yedek sunucu bulunamadı.");
      }
    } catch (e: any) {
      setSpeedResult({ ok: false, message: `Test hatası: ${e.message}` });
    } finally {
      setSpeedTesting(false);
    }
  };

  const pingUI = useCallback(() => {
    setUiVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setUiVisible(false), 3000);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    const v = videoRef.current;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (el?.requestFullscreen) {
        await el.requestFullscreen();
      } else if (v && "webkitEnterFullscreen" in v) {
        (v as unknown as { webkitEnterFullscreen: () => void }).webkitEnterFullscreen();
      }
    } catch {
      /* user gesture / not allowed */
    }
  }, []);

  useEffect(() => {
    closeRef.current?.focus();
    pingUI();
    const onFsChange = () => setIsFs(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [pingUI]);

  // Keep UI visible while paused or while a control panel/modal is open
  useEffect(() => {
    if (!playing || showRes || showLang || showSpeedModal) {
      setUiVisible(true);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    } else {
      pingUI();
    }
  }, [playing, showRes, showLang, showSpeedModal, pingUI]);

  // Reset transient stream state when switching to a new program or break trailer
  useEffect(() => {
    setOverrideSourceUrl(null);
    triedUrlsRef.current = [];
    ytResolvedBypassRef.current.clear();
    setStreamError(null);
    setSwitchNote(null);
    setActiveSub(-1);
    setLevels([]);
    setCurrentHeight(null);
    setResolution("auto");
    ytStateRef.current = -1;
    setYtUseNocookie(true);
    hadCaptionsRef.current = false;
    ytDidSeekRef.current = false;
    ytTriedHostFlipRef.current = false;
    ytStartAtRef.current = media.isLive && media.liveOffsetSeconds ? media.liveOffsetSeconds : 0;
    setProgress(0);
  }, [media.id, media.video, media.isLive, media.liveOffsetSeconds]);

  // Automatic Linear Broadcast & 2-Minute Trailer Break Transition Timer
  useEffect(() => {
    if (!media.isLive || !media.channelId || !media.liveSlotEndAt || !onAutoNext) return;
    let cancelled = false;
    const nowMs = Date.now();
    const endMs = new Date(media.liveSlotEndAt).getTime();

    if (media.isBreak && media.breakTrailers && media.breakTrailers.length > 0 && media.liveSlotStartAt) {
      const startMs = new Date(media.liveSlotStartAt).getTime();
      const elapsedMs = Math.max(0, nowMs - startMs);
      const stepIdx = Math.floor(elapsedMs / 30_000);
      const nextStepIdx = stepIdx + 1;
      const nextStepAtMs = startMs + nextStepIdx * 30_000;

      if (nextStepIdx < media.breakTrailers.length && nextStepAtMs < endMs - 1000) {
        const delayMs = Math.max(400, nextStepAtMs - nowMs + 150);
        const timer = setTimeout(() => {
          if (cancelled) return;
          const tr = media.breakTrailers![nextStepIdx];
          onAutoNext({
            ...media,
            id: `${media.channelId}-${media.liveSlotStartAt}-tr-${nextStepIdx}`,
            seriesTitle: `Reklam & Fragman Kuşağı · ${tr.title}`,
            description: `[${nextStepIdx + 1}/${media.breakTrailers!.length}] ${tr.title} — Sıradaki program az sonra yayında.`,
            backdrop: tr.posterUrl || media.backdrop,
            video: tr.streamUrl,
            liveOffsetSeconds: 0,
          });
        }, delayMs);
        return () => {
          cancelled = true;
          clearTimeout(timer);
        };
      }
    }

    const delayToEndMs = Math.max(500, endMs - nowMs + 250);
    const endTimer = setTimeout(async () => {
      if (cancelled) return;
      try {
        const res = await customerFetch(`/api/public/tgtv/current?channelId=${encodeURIComponent(media.channelId!)}`);
        if (!res.ok) return;
        const nextBroadcast = await res.json();
        if (cancelled || !nextBroadcast?.item) return;
        const item = nextBroadcast.item;
        onAutoNext({
          ...media,
          id: `${media.channelId}-${item.id}`,
          title: nextBroadcast.channel.name,
          seriesTitle: item.title,
          description: item.description || nextBroadcast.channel.description,
          backdrop: item.posterUrl || media.backdrop,
          poster: getTGTVLogo(media.channelId),
          video: item.streamUrl,
          backupUrls: item.backupUrl
            ? [item.backupUrl, nextBroadcast.channel.fallbackStreamUrl]
            : [nextBroadcast.channel.fallbackStreamUrl],
          isLive: true,
          liveOffsetSeconds: nextBroadcast.offsetSeconds || 0,
          channelId: media.channelId,
          liveSlotStartAt: item.startAt,
          liveSlotEndAt: item.endAt,
          isBreak: Boolean(item.isBreak),
          breakTrailers: item.breakTrailers,
        });
      } catch (err) {
        console.warn("Live auto-transition fetch failed:", err);
      }
    }, delayToEndMs);

    return () => {
      cancelled = true;
      clearTimeout(endTimer);
    };
  }, [media, onAutoNext]);

  // Record a view for the trending algorithm (once per opened stream)
  useEffect(() => {
    if (!media.streamId) return;
    fetch("/api/public/engagement/view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ streamId: media.streamId, category: media.genre }),
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.streamId]);

  // TG Native YouTube IFrame API Bridge: connects TG controls directly to YouTube
  useEffect(() => {
    if (!isYouTube || !ytVideoId) return;
    let destroyed = false;
    let stallWatchdog: ReturnType<typeof setTimeout> | null = null;

    const setupYT = () => {
      if (destroyed) return;
      const YT = (window as any).YT;
      if (!YT || !YT.Player) return;

      const mountEl = ytMountRef.current;
      if (!mountEl) return;

      try {
        if (ytPlayerRef.current?.destroy) {
          try {
            ytPlayerRef.current.destroy();
          } catch {}
          ytPlayerRef.current = null;
        }
      } catch {}

      mountEl.innerHTML = "";
      const targetDiv = document.createElement("div");
      targetDiv.id = `tg-yt-player-target-${Date.now()}`;
      mountEl.appendChild(targetDiv);

      try {
        const syncYTQualities = (player: any) => {
          try {
            const avail: string[] = player.getAvailableQualityLevels?.() || [];
            const heights = Array.from(
              new Set(
                avail
                  .map((q) => YT_QUALITY_TO_HEIGHT[q])
                  .filter((h): h is number => Boolean(h) && h >= 360),
              ),
            ).sort((a, b) => b - a);
            if (heights.length > 0) setLevels(heights);
            const curQ = player.getPlaybackQuality?.();
            if (curQ && YT_QUALITY_TO_HEIGHT[curQ]) {
              setCurrentHeight(YT_QUALITY_TO_HEIGHT[curQ]);
            }
          } catch {}
        };

        const applyLiveOffsetSeek = (player: any) => {
          if (ytDidSeekRef.current) return;
          const rawTarget = ytStartAtRef.current || (media.isLive ? media.liveOffsetSeconds || 0 : 0);
          if (rawTarget <= 0) {
            ytDidSeekRef.current = true;
            return;
          }
          const d = Number(player.getDuration?.() || 0);
          if (d > 30) {
            const safeSeek = computeLiveOffsetSeconds(rawTarget, d);
            try {
              if (safeSeek > 0) player.seekTo(safeSeek, true);
              ytDidSeekRef.current = true;
            } catch {}
          }
        };

        const tryResolveYouTubeBypass = async (errorCode?: number): Promise<boolean> => {
          if (destroyed || !ytVideoId) return false;
          if (ytResolvedBypassRef.current.has(ytVideoId)) return false;
          ytResolvedBypassRef.current.add(ytVideoId);
          setSwitchNote("YouTube kısıtlaması aşılıyor, doğrudan akış aranıyor...");
          try {
            const params = new URLSearchParams({
              v: ytVideoId,
              bypass: "1",
              title: media.title || "",
              streamId: media.streamId || media.id || "",
            });
            const res = await fetch(`/api/public/youtube/resolve?${params.toString()}`);
            if (!res.ok || destroyed) return false;
            const resolved = await res.json().catch(() => null);
            if (!resolved?.ok || destroyed) return false;
            if (resolved.mode === "direct" && typeof resolved.directUrl === "string" && resolved.directUrl.startsWith("http")) {
              setStreamError(null);
              setSwitchNote("Doğrudan yüksek hızlı akışa geçildi (YouTube engeli aşıldı).");
              setOverrideSourceUrl(resolved.directUrl);
              return true;
            }
            if (
              resolved.mode === "alternative" &&
              typeof resolved.alternativeUrl === "string" &&
              resolved.alternativeVideoId &&
              resolved.alternativeVideoId !== ytVideoId
            ) {
              setStreamError(null);
              setSwitchNote("Gömme izinli alternatif yayın kaynağına geçildi.");
              setOverrideSourceUrl(resolved.alternativeUrl);
              return true;
            }
          } catch {
            // fallback below
          }
          if (errorCode) {
            setSwitchNote(null);
          }
          return false;
        };

        const scheduleWatchdog = (player: any) => {
          if (stallWatchdog) clearTimeout(stallWatchdog);
          stallWatchdog = setTimeout(async () => {
            if (destroyed) return;
            const curState = ytStateRef.current;
            if (curState === 1 || curState === 2) return;
            // Try muted playback unlock first if stuck at unstarted (-1)
            try {
              if (!muted && typeof player?.mute === "function") {
                player.mute();
                setMuted(true);
                player.playVideo?.();
                setSwitchNote("Tarayıcı otomatik oynatma koruması için yayın sessiz başlatıldı — sesi açabilirsiniz.");
                return;
              }
            } catch {}
            // Try switching between nocookie and standard YouTube host once
            if (!ytTriedHostFlipRef.current) {
              ytTriedHostFlipRef.current = true;
              setSwitchNote("YouTube bağlantısı yenileniyor (alternatif mod)...");
              setYtUseNocookie((v) => !v);
              return;
            }
            // Bypass YouTube iframe restriction via server resolver
            const bypassed = await tryResolveYouTubeBypass();
            if (bypassed || destroyed) return;
            // Otherwise try backup URLs if present
            const backups = (media.backupUrls || []).filter((u) => Boolean(u) && u !== media.video && u !== overrideSourceUrl);
            if (backups.length > 0) {
              setOverrideSourceUrl(backups[0]);
              setSwitchNote("Yedek yayın akışına geçildi.");
            }
          }, 6500);
        };

        const safeOrigin =
          typeof window !== "undefined" && window.location.origin.startsWith("http")
            ? window.location.origin
            : "https://www.youtube.com";

        ytPlayerRef.current = new YT.Player(targetDiv, {
          width: "100%",
          height: "100%",
          host: ytUseNocookie ? "https://www.youtube-nocookie.com" : "https://www.youtube.com",
          videoId: ytVideoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            cc_load_policy: 0,
            enablejsapi: 1,
            origin: safeOrigin,
            ...(ytUseNocookie ? {} : { widget_referrer: safeOrigin }),
          },
          events: {
            onReady: (e: any) => {
              if (destroyed) return;
              try {
                const iframe = e.target.getIframe?.() as HTMLIFrameElement | null;
                if (iframe) {
                  iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
                  iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
                }
                try {
                  e.target.unloadModule?.("captions");
                  e.target.setOption?.("captions", "track", {});
                } catch {}
                setSubTracks([{ id: 0, label: "Türkçe Altyazı (YouTube)" }]);
                setActiveSub(-1);
                applyLiveOffsetSeek(e.target);
                e.target.playVideo();
                scheduleWatchdog(e.target);
                if (resolution === "auto") {
                  try {
                    e.target.setPlaybackQualityRange?.("hd1080", "highres");
                    e.target.setPlaybackQuality?.("hd1080");
                  } catch {}
                }
                syncYTQualities(e.target);
                setTimeout(() => !destroyed && syncYTQualities(e.target), 900);
                const d = e.target.getDuration();
                if (d && !isNaN(d) && d > 0) setDuration(d);
                setPlaying(true);
              } catch {}
            },
            onStateChange: (e: any) => {
              if (destroyed) return;
              ytStateRef.current = e.data;
              if (e.data === 1) {
                if (stallWatchdog) clearTimeout(stallWatchdog);
                applyLiveOffsetSeek(e.target);
                setPlaying(true);
                if (resolution === "auto") {
                  try {
                    e.target.setPlaybackQualityRange?.("hd1080", "highres");
                    e.target.setPlaybackQuality?.("hd1080");
                  } catch {}
                }
                syncYTQualities(e.target);
              } else if (e.data === 0) {
                if (stallWatchdog) clearTimeout(stallWatchdog);
                if (
                  media.isLive &&
                  !media.isBreak &&
                  media.liveSlotEndAt &&
                  Date.now() < new Date(media.liveSlotEndAt).getTime() - 5000
                ) {
                  try {
                    e.target.seekTo(0, true);
                    e.target.playVideo();
                    return;
                  } catch {}
                }
                setPlaying(false);
              } else if (e.data === 2) {
                if (stallWatchdog) clearTimeout(stallWatchdog);
                setPlaying(false);
              } else if (e.data === 3) {
                scheduleWatchdog(e.target);
              }
            },
            onPlaybackQualityChange: (e: any) => {
              if (destroyed) return;
              const h = YT_QUALITY_TO_HEIGHT[e.data];
              if (h) setCurrentHeight(h);
              syncYTQualities(e.target);
            },
            onError: async (e: any) => {
              if (destroyed) return;
              if (stallWatchdog) clearTimeout(stallWatchdog);
              console.warn("YouTube player error event:", e.data);
              if ([101, 150, 153, 100, 2, 5].includes(e.data)) {
                if (!ytTriedHostFlipRef.current) {
                  ytTriedHostFlipRef.current = true;
                  setSwitchNote("Gömme izni alternatif modla deneniyor...");
                  setYtUseNocookie((v) => !v);
                  return;
                }
                const bypassed = await tryResolveYouTubeBypass(Number(e.data));
                if (bypassed || destroyed) return;

                const backups = (media.backupUrls || []).filter((u) => Boolean(u) && u !== media.video && u !== overrideSourceUrl);
                const curIdx = overrideSourceUrl ? backups.indexOf(overrideSourceUrl) : -1;
                const nextBackup = backups[curIdx + 1];
                if (nextBackup) {
                  setStreamError("Kaynak güncelleniyor, yedek akışa geçiliyor...");
                  setTimeout(() => {
                    if (!destroyed) {
                      setOverrideSourceUrl(nextBackup);
                      setStreamError(null);
                    }
                  }, 500);
                } else {
                  fetch("/api/public/report-broken-yt", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      streamId: media.streamId || media.id,
                      url: rawStreamUrl,
                      code: e.data,
                    }),
                  })
                    .then((r) => (r.ok ? r.json() : null))
                    .then((rep) => {
                      if (destroyed || !rep) return;
                      if (rep.recovered && rep.directUrl) {
                        setOverrideSourceUrl(rep.directUrl);
                        setStreamError(null);
                        return;
                      }
                      if (rep.recovered && rep.alternativeUrl) {
                        setOverrideSourceUrl(rep.alternativeUrl);
                        setStreamError(null);
                      }
                    })
                    .catch(() => {});
                  setStreamError(
                    "Bu video sağlayıcı tarafından gömülü oynatmaya kapatılmış. Alternatif akış da yanıt vermedi; yedek sunucuyu deneyin.",
                  );
                }
              }
            },
          },
        });
      } catch (err) {
        console.warn("YT player error:", err);
      }
    };

    if ((window as any).YT && (window as any).YT.Player) {
      setupYT();
    } else {
      const prev = (window as any).onYouTubeIframeAPIReady;
      (window as any).onYouTubeIframeAPIReady = () => {
        if (prev) prev();
        setupYT();
      };
      if (!document.getElementById("yt-iframe-api-tag")) {
        const tag = document.createElement("script");
        tag.id = "yt-iframe-api-tag";
        tag.src = "https://www.youtube.com/iframe_api";
        document.body.appendChild(tag);
      }
    }

    const interval = setInterval(() => {
      if (destroyed) return;
      const yt = ytPlayerRef.current;
      if (yt && typeof yt.getCurrentTime === "function") {
        try {
          const c = yt.getCurrentTime();
          const d = yt.getDuration();
          if (typeof c === "number" && !isNaN(c)) setProgress(c);
          if (typeof d === "number" && !isNaN(d) && d > 0) setDuration(d);
        } catch {}
      }
    }, 250);

    return () => {
      destroyed = true;
      clearInterval(interval);
      if (stallWatchdog) clearTimeout(stallWatchdog);
      try {
        if (ytPlayerRef.current?.destroy) {
          ytPlayerRef.current.destroy();
        }
      } catch {}
      ytPlayerRef.current = null;
      if (ytMountRef.current) {
        ytMountRef.current.innerHTML = "";
      }
    };
  }, [isYouTube, ytVideoId, media.id, retryKey, ytSessionKey, ytUseNocookie]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let hls: Hls | null = null;
    let disposed = false;
    const isLinearLive = Boolean(media.isLive && !media.channelId);
    const resumeAt = {
      t: !isLinearLive && media.isLive && media.liveOffsetSeconds && media.liveOffsetSeconds > 0 ? media.liveOffsetSeconds : 0,
    };
    const primaryUrl = activePlayableUrl || "";
    if (getYouTubeVideoId(primaryUrl)) return;

    const sources = [primaryUrl, ...(media.backupUrls || [])].filter(
      (u, i, arr) => u && arr.indexOf(u) === i,
    );
    const attempts: string[] = [];
    const pushUnique = (u: string | null | undefined) => {
      if (u && !attempts.includes(u)) attempts.push(u);
    };
    const streamId = String(media.streamId || media.id || "").trim();
    for (let sIdx = 0; sIdx < sources.length; sIdx++) {
      const raw = sources[sIdx];
      const isLocalAsset = raw.startsWith("/assets/");
      if (isLocalAsset) {
        pushUnique(raw);
        continue;
      }
      const isAlreadyRelativeApi = raw.startsWith("/api/");
      const viaProxy = isAlreadyRelativeApi
        ? raw
        : `/api/public/stream-proxy?url=${encodeURIComponent(raw)}${
            media.referer ? `&referer=${encodeURIComponent(media.referer)}` : ""
          }`;
      const isFastplay = /fastplay\.mom/i.test(raw);
      const remotePb = media.playbackUrl && /^https?:\/\//i.test(media.playbackUrl)
        ? media.playbackUrl
        : (media as any).playback_url && /^https?:\/\//i.test((media as any).playback_url)
          ? String((media as any).playback_url)
          : "";
      const isDirectFriendlyVod = /^https:\/\/([^/]+\.)?(archive\.org|rumble\.com|rumble\.cloud)\//i.test(raw);
      const directFirst = !isAlreadyRelativeApi && !isFastplay && (isDirectFriendlyVod || (!media.referer && !needsProxy(raw)));
      // For fastplay.mom, Core Stream Engine's live proxy serves verified 200 HLS / 206 TS segments with CORS: *
      if (sIdx === 0 && isFastplay && remotePb) {
        pushUnique(remotePb);
      }
      if (directFirst) {
        pushUnique(raw);
        pushUnique(viaProxy);
      } else {
        pushUnique(viaProxy);
        if (!isAlreadyRelativeApi && !/^http:\/\//i.test(raw)) {
          pushUnique(raw);
        }
      }
      // Keep remote playback_url / stream/:id as fallback if different
      if (sIdx === 0 && !isAlreadyRelativeApi) {
        if (remotePb && remotePb !== raw) {
          pushUnique(remotePb);
        } else if (streamId) {
          const idProxy = resolvePlayableUrl(
            { id: streamId, stream_url: raw, source_website: media.referer || null },
            ""
          );
          if (idProxy && idProxy !== viaProxy && idProxy !== raw) {
            pushUnique(idProxy);
          }
        }
      }
    }
    let idx = 0;
    let stallTimer: number | undefined;
    let repeatLoopCount = 0;
    let lastStallPlayhead = -1;

    const advance = () => {
      if (disposed) return;
      repeatLoopCount = 0;
      lastStallPlayhead = -1;
      resumeAt.t = media.isLive ? 0 : v.currentTime || resumeAt.t;
      idx += 1;
      if (idx < attempts.length) {
        if (idx > 0 && attempts[idx] && sources.length > 1) setSwitchNote("Yedek kaynağa geçildi");
        setup();
        return;
      }
      const list = playlistRef.current;
      if (media.isLive && media.channelId && list.length > 1 && onAutoNextRef.current) {
        const currentIdx = list.findIndex((item) => item.id === media.id || item.video === media.video);
        const next = list.slice(currentIdx + 1).find((item) => item.video && item.video !== media.video && item.channelId === media.channelId);
        if (next) {
          onAutoNextRef.current(next);
          return;
        }
      }
      setStreamError("Yayın akışı başlatılamadı. Kaynak çevrimdışı veya sunucu şu anda yanıt vermiyor.");
    };

    let networkRetries = 0;

    const setup = () => {
      const source = attempts[idx];
      if (!source) return advance();
      let decodedSrc = source;
      try {
        decodedSrc = decodeURIComponent(source);
      } catch {}
      const rawHint = String(primaryUrl || media.video || "").toLowerCase();
      const nonHlsExt = /\.(mp4|webm|ogg|ogv|mp3|aac|m4a|wav|flac)(?:\?|$|&)/i;
      const isHls =
        /\.m3u8(?:\?|$|&)/i.test(decodedSrc) ||
        /\.m3u8(?:\?|$|&)/i.test(rawHint) ||
        /\/api\/public\/v1\/stream\//i.test(source) ||
        (Boolean(media.isLive) && !nonHlsExt.test(decodedSrc) && !nonHlsExt.test(rawHint));
      hls?.destroy();
      hls = null;
      if (isHls && Hls.isSupported()) {
        const isDirectAttempt = !source.startsWith("/api/");
        const isVodProxyAttempt = !isDirectAttempt && !isLinearLive;
        hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startFragPrefetch: true,
          capLevelToPlayerSize: false,
          abrEwmaDefaultEstimate: 10_000_000,
          abrEwmaFastLive: 3.0,
          abrEwmaSlowLive: 9.0,
          fragLoadingMaxRetry: isDirectAttempt ? 1 : isVodProxyAttempt ? 2 : 4,
          fragLoadingRetryDelay: 350,
          fragLoadingTimeOut: isDirectAttempt ? 4_500 : isVodProxyAttempt ? 18_000 : 12_000,
          manifestLoadingMaxRetry: isDirectAttempt ? 1 : isVodProxyAttempt ? 2 : 3,
          manifestLoadingRetryDelay: 350,
          manifestLoadingTimeOut: isDirectAttempt ? 3_500 : isVodProxyAttempt ? 18_000 : 8_000,
          levelLoadingMaxRetry: isDirectAttempt ? 1 : 3,
          levelLoadingRetryDelay: 350,
          levelLoadingTimeOut: isVodProxyAttempt ? 15_000 : 8_000,
          maxBufferLength: isLinearLive ? 24 : 30,
          maxMaxBufferLength: isLinearLive ? 45 : 60,
          backBufferLength: isLinearLive ? 10 : 20,
          liveSyncDurationCount: 3,
          liveMaxLatencyDurationCount: 8,
          liveBackBufferLength: 10,
        });
        hlsRef.current = hls;
        hls.loadSource(source);
        hls.attachMedia(v);
        const readTracks = () => {
          const isTr = (n: string) => /tr|tur|türk|turk|dublaj/i.test(n);
          const audios = (hls?.audioTracks || []).map((t, i) => ({ id: i, label: t.name || t.lang || `Ses ${i + 1}` }));
          const subs = (hls?.subtitleTracks || []).map((t, i) => ({ id: i, label: t.name || t.lang || `Altyazı ${i + 1}` }));
          setAudioTracks(audios);
          setSubTracks(subs);
          const trAudio = audios.find((a) => isTr(a.label));
          if (trAudio && hls) {
            hls.audioTrack = trAudio.id;
            setActiveAudio(trAudio.id);
          } else if (hls) setActiveAudio(hls.audioTrack);
          if (hls) {
            hls.subtitleTrack = -1;
            hls.subtitleDisplay = false;
            setActiveSub(-1);
          }
        };
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          networkRetries = 0;
          readTracks();
          const allLevels = hls?.levels || [];
          const heights = Array.from(new Set(allLevels.map((l) => l.height).filter(Boolean))).sort((a, b) => b - a);
          setLevels(heights);
          if (hls && allLevels.length > 0 && resolution === "auto") {
            let bestIdx = allLevels.findIndex((l) => l.height === 1080);
            if (bestIdx < 0) {
              let bestH = 0;
              allLevels.forEach((l, i) => {
                if ((l.height || 0) >= 1080 && (l.height || 0) > bestH) {
                  bestH = l.height || 0;
                  bestIdx = i;
                }
              });
            }
            if (bestIdx >= 0) {
              hls.startLevel = bestIdx;
              hls.currentLevel = bestIdx;
              hls.nextLoadLevel = bestIdx;
              setCurrentHeight(allLevels[bestIdx]?.height || 1080);
            } else if (heights[0]) {
              const highestIdx = allLevels.findIndex((l) => l.height === heights[0]);
              if (highestIdx >= 0) {
                hls.startLevel = highestIdx;
                setCurrentHeight(heights[0]);
              }
            }
          }
          if (!isLinearLive && resumeAt.t > 0) {
            const seekTarget = computeLiveOffsetSeconds(resumeAt.t, v.duration);
            if (seekTarget > 0) v.currentTime = seekTarget;
          }
          v.play().catch(() => {});
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => {
          const h = hls?.levels?.[d.level]?.height;
          if (h) setCurrentHeight(h);
        });
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, readTracks);
        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, readTracks);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.details === "bufferStalledError" || (data.type === Hls.ErrorTypes.MEDIA_ERROR && !data.fatal)) {
            if (hls && typeof hls.currentLevel === "number" && hls.currentLevel > 0) {
              hls.nextLevel = Math.max(0, hls.currentLevel - 1);
              setAdaptiveBadge("⚡ Donma Önleyici: Çözünürlük Akıcı Seviyeye Ayarlandı");
              setTimeout(() => setAdaptiveBadge(null), 3500);
            }
            if (isLinearLive && hls && data.details === "bufferStalledError") {
              const livePos = hls.liveSyncPosition;
              if (typeof livePos === "number" && Number.isFinite(livePos) && livePos > v.currentTime + 2) {
                v.currentTime = livePos;
                hls.startLoad(-1);
              }
            }
          }
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls?.recoverMediaError();
            return;
          }
          const httpCode = Number((data as any)?.response?.code || 0);
          const isDeadHttp = [403, 404, 410, 500, 502, 503, 504].includes(httpCode);
          if (
            isDeadHttp ||
            (isDirectAttempt && data.type === Hls.ErrorTypes.NETWORK_ERROR && idx + 1 < attempts.length)
          ) {
            networkRetries = 0;
            advance();
            return;
          }
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 2) {
            networkRetries += 1;
            hls?.startLoad(-1);
            return;
          }
          networkRetries = 0;
          advance();
        });
      } else {
        setLevels([]);
        v.src = source;
        if (!isLinearLive && resumeAt.t > 0) {
          v.addEventListener(
            "loadedmetadata",
            () => {
              const seekTarget = computeLiveOffsetSeconds(resumeAt.t, v.duration);
              if (seekTarget > 0) v.currentTime = seekTarget;
            },
            { once: true }
          );
        }
        v.play().catch(() => {});
      }
    };
    setup();
    const onTime = () => setProgress(v.currentTime);
    const onMeta = () => setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    const onEnded = () => {
      if (isLinearLive) {
        if (hls) {
          const livePos = hls.liveSyncPosition;
          if (typeof livePos === "number" && Number.isFinite(livePos)) {
            v.currentTime = livePos;
          }
          hls.startLoad(-1);
          v.play().catch(() => {});
        } else {
          advance();
        }
        return;
      }
      if (
        media.isLive &&
        !media.isBreak &&
        media.liveSlotEndAt &&
        Date.now() < new Date(media.liveSlotEndAt).getTime() - 5000
      ) {
        v.currentTime = 0;
        v.play().catch(() => {});
      }
    };
    const onError = () => {
      if (!hls) advance();
    };
    let stallRecoveryTimer: number | undefined;
    const onStalled = () => {
      window.clearTimeout(stallTimer);
      window.clearTimeout(stallRecoveryTimer);
      stallRecoveryTimer = window.setTimeout(() => {
        if (!disposed && v.readyState < 2 && !v.paused && hls) {
          const cur = v.currentTime || 0;
          if (Math.abs(cur - lastStallPlayhead) < 1.5) {
            repeatLoopCount += 1;
          } else {
            repeatLoopCount = 0;
            lastStallPlayhead = cur;
          }
          if (repeatLoopCount >= 2 && attempts.length > idx + 1) {
            advance();
            return;
          }
          try {
            if (isLinearLive && typeof hls.liveSyncPosition === "number" && Number.isFinite(hls.liveSyncPosition)) {
              v.currentTime = hls.liveSyncPosition;
            }
            hls.startLoad(-1);
          } catch {}
        }
      }, 4500);
      const timeoutMs = media.isLive ? 14000 : 20000;
      stallTimer = window.setTimeout(() => {
        if (v.readyState < 2 && !v.paused) advance();
      }, timeoutMs);
    };
    const onPlaying = () => {
      window.clearTimeout(stallTimer);
      window.clearTimeout(stallRecoveryTimer);
    };
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("loadedmetadata", onMeta);
    v.addEventListener("ended", onEnded);
    v.addEventListener("error", onError);
    v.addEventListener("stalled", onStalled);
    v.addEventListener("waiting", onStalled);
    v.addEventListener("playing", onPlaying);
    return () => {
      disposed = true;
      window.clearTimeout(stallTimer);
      window.clearTimeout(stallRecoveryTimer);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("loadedmetadata", onMeta);
      v.removeEventListener("ended", onEnded);
      v.removeEventListener("error", onError);
      v.removeEventListener("stalled", onStalled);
      v.removeEventListener("waiting", onStalled);
      v.removeEventListener("playing", onPlaying);
      hls?.destroy();
      hlsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.id, media.video, media.referer, media.isLive, media.channelId, overrideSourceUrl, retryKey]);

  // Apply manual / 1080p-preferred auto quality selection to hls.js and YouTube IFrame API
  useEffect(() => {
    const hls = hlsRef.current;
    if (hls && hls.levels.length > 0) {
      if (resolution === "auto") {
        const idx1080 = hls.levels.findIndex((l) => l.height === 1080);
        if (idx1080 >= 0) {
          hls.currentLevel = idx1080;
        } else {
          let bestIdx = -1;
          let bestH = 0;
          hls.levels.forEach((l, i) => {
            if ((l.height || 0) >= 1080 && (l.height || 0) > bestH) {
              bestH = l.height || 0;
              bestIdx = i;
            }
          });
          hls.currentLevel = bestIdx >= 0 ? bestIdx : -1;
        }
      } else {
        const target = Number(resolution);
        const i = hls.levels.findIndex((l) => l.height === target);
        if (i >= 0) hls.currentLevel = i;
      }
    }

    const yt = ytPlayerRef.current;
    if (yt && isYouTube) {
      try {
        if (resolution === "auto") {
          yt.setPlaybackQualityRange?.("hd1080", "highres");
          yt.setPlaybackQuality?.("hd1080");
        } else {
          const targetH = Number(resolution);
          const avail: string[] = yt.getAvailableQualityLevels?.() || [];
          let ytQ = HEIGHT_TO_YT_QUALITY[targetH] || "hd1080";
          if (targetH >= 2160 && avail.includes("hd2160")) ytQ = "hd2160";
          else if (targetH >= 2160 && avail.includes("highres")) ytQ = "highres";
          yt.setPlaybackQualityRange?.(ytQ, ytQ);
          yt.setPlaybackQuality?.(ytQ);
          setCurrentHeight(targetH);
          setSwitchNote(`Çözünürlük ${targetH}p olarak ayarlandı`);
        }
      } catch {}
    }
  }, [resolution, isYouTube]);

  useEffect(() => {
    if (!switchNote) return;
    const t = setTimeout(() => setSwitchNote(null), 2500);
    return () => clearTimeout(t);
  }, [switchNote]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !smartAudio) return;
    let frame = 0;
    const setup = () => {
      try {
        const AudioCtx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const context = audioContextRef.current || new AudioCtx();
        audioContextRef.current = context;
        const analyser = analyserRef.current || context.createAnalyser();
        analyser.fftSize = 512;
        analyserRef.current = analyser;
        if (!sourceRef.current) sourceRef.current = context.createMediaElementSource(v);
        if (!filtersRef.current) {
          const bass = context.createBiquadFilter();
          bass.type = "lowshelf";
          bass.frequency.value = 140;
          const dialog = context.createBiquadFilter();
          dialog.type = "peaking";
          dialog.frequency.value = 2600;
          dialog.Q.value = 1.2;
          sourceRef.current.connect(bass);
          bass.connect(dialog);
          dialog.connect(analyser);
          analyser.connect(context.destination);
          filtersRef.current = { bass, dialog };
        }
        context.resume().catch(() => {});
      } catch {
        setSmartAudio(false);
      }
    };
    const tick = () => {
      const analyser = analyserRef.current;
      const filters = filtersRef.current;
      if (analyser && filters) {
        const bins = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(bins);
        const bassEnergy = bins.slice(1, 8).reduce((a, b) => a + b, 0) / 7;
        const voiceEnergy = bins.slice(18, 52).reduce((a, b) => a + b, 0) / 34;
        filters.bass.gain.setTargetAtTime(bassEnergy > 126 ? -5 : 3, audioContextRef.current!.currentTime, 0.2);
        filters.dialog.gain.setTargetAtTime(voiceEnergy > bassEnergy ? 8 : 2, audioContextRef.current!.currentTime, 0.2);
        setAudioMode(voiceEnergy > bassEnergy ? "Diyalog" : bassEnergy > 126 ? "Gece" : "Sahne");
      }
      frame = window.requestAnimationFrame(tick);
    };
    setup();
    tick();
    return () => window.cancelAnimationFrame(frame);
  }, [smartAudio, media.video]);

  useEffect(() => {
    const v = videoRef.current;
    const yt = ytPlayerRef.current;
    if (v) {
      if (playing) v.play().catch(() => {});
      else v.pause();
    }
    if (yt && typeof yt.playVideo === "function") {
      try {
        if (playing) yt.playVideo();
        else yt.pauseVideo();
      } catch {}
    }
  }, [playing]);

  useEffect(() => {
    const v = videoRef.current;
    const yt = ytPlayerRef.current;
    if (v) v.muted = muted;
    if (yt && typeof yt.mute === "function") {
      try {
        if (muted) yt.mute();
        else yt.unMute();
      } catch {}
    }
  }, [muted]);

  useEffect(() => {
    dubVolumeRef.current = volume;
    const v = videoRef.current;
    const yt = ytPlayerRef.current;
    if (v) v.volume = dubDuckingRef.current ? Math.min(volume, Math.max(0.08, volume * 0.18)) : volume;
    if (yt && typeof yt.setVolume === "function") {
      try {
        yt.setVolume(Math.round((dubDuckingRef.current ? volume * 0.18 : volume) * 100));
        if (volume > 0 && muted) yt.unMute();
      } catch {}
    }
    if (volume > 0 && muted) setMuted(false);
  }, [volume, muted]);

  const stopDubAudio = useCallback(() => {
    if (dubAudioRef.current) {
      try {
        dubAudioRef.current.pause();
        dubAudioRef.current.src = "";
      } catch {}
      dubAudioRef.current = null;
    }
    if (dubAudioUrlRef.current) {
      try {
        URL.revokeObjectURL(dubAudioUrlRef.current);
      } catch {}
      dubAudioUrlRef.current = null;
    }
    if (dubDuckingRef.current) {
      dubDuckingRef.current = false;
      const v = videoRef.current;
      if (v) v.volume = dubVolumeRef.current;
    }
  }, []);

  const playDubMp3 = useCallback(
    (audioBase64: string, mime = "audio/mpeg", onDone?: () => void) => {
      stopDubAudio();
      try {
        const objUrl = base64AudioToObjectUrl(audioBase64, mime);
        dubAudioUrlRef.current = objUrl;
        const audio = new Audio(objUrl);
        audio.volume = Math.min(1, Math.max(0.4, dubVolumeRef.current));
        dubAudioRef.current = audio;
        dubDuckingRef.current = true;
        const v = videoRef.current;
        if (v) v.volume = Math.min(dubVolumeRef.current, Math.max(0.08, dubVolumeRef.current * 0.18));

        const finish = () => {
          stopDubAudio();
          onDone?.();
        };
        audio.onended = finish;
        audio.onerror = finish;
        audio.play().catch(finish);
      } catch {
        stopDubAudio();
        onDone?.();
      }
    },
    [stopDubAudio]
  );

  // Fetch live dubbing capabilities when opening the Ses/Dublaj panel or enabling AI dubbing
  useEffect(() => {
    if (!showLang && !aiDubEnabled) return;
    let cancelled = false;
    customerFetch("/api/ai/dubbing-status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: DubbingStatusResponse | null) => {
        if (!cancelled && d?.ok) setAiDubStatus(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showLang, aiDubEnabled]);

  const handleTestDubVoice = useCallback(async () => {
    setAiDubTesting(true);
    setAiDubNote(null);
    const targetRole: DubbingVoiceRole = aiDubVoice === "auto" ? "female" : aiDubVoice;
    const sampleLines: Record<DubbingVoiceRole, string> = {
      male: "Merhaba, şu an erkek karakter Türkçe dublaj sesini dinliyorsunuz.",
      elder_male: "Yıllar geçti ama bu sesin tonu hiç değişmedi evlat.",
      female: "Merhaba, şu an kadın karakter Türkçe dublaj sesini dinliyorsunuz.",
      elder_female: "Gel otur bakalım yavrum, sana her şeyi anlatayım.",
      girl: "Hey, buradaki ışıkları görüyor musun? Çok güzel!",
      boy: "Hadi çabuk gel, oyun başlıyor!",
      child: "Anne bak, gökyüzünde ne kadar çok yıldız var!",
      narrator: "O gece şehirde kimsenin beklemediği bir fırtına başlamıştı.",
    };
    try {
      const res = await customerFetch("/api/ai/dubbing-tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: sampleLines[targetRole], speaker: targetRole }),
      });
      const data = await res.json();
      if (data?.ok && data.audioBase64) {
        playDubMp3(data.audioBase64, data.audioMime || "audio/mpeg");
        setAiDubNote(`Önizleme oynatılıyor (${data.voice} · ${data.pitch})`);
      } else {
        setAiDubNote(data?.error || "Ses testi başarısız oldu.");
      }
    } catch {
      setAiDubNote("Ses testi bağlantısı kurulamadı.");
    } finally {
      setAiDubTesting(false);
    }
  }, [aiDubVoice, playDubMp3]);

  // Real 4-stage AI Turkish Dubbing loop (subtitle-first, Gemini multimodal audio fallback)
  useEffect(() => {
    if (!aiDubEnabled) {
      stopDubAudio();
      setAiDubLine(null);
      setAiDubBusy(false);
      dubLastCueRef.current = "";
      dubInFlightRef.current = false;
      return;
    }
    if (isYouTube) {
      setAiDubNote("YouTube oynatıcısında doğrudan ses/altyazı yakalama tarayıcı tarafından kısıtlıdır.");
      return;
    }

    let cancelled = false;

    const runCycle = async () => {
      if (cancelled || dubInFlightRef.current || !playing) return;
      const v = videoRef.current;
      if (!v || v.paused || v.readyState < 2) return;

      const activeCue = readActiveSubtitleCue(v);
      const canUseGeminiAudio = Boolean(aiDubStatus?.sttReady);

      if (activeCue) {
        if (activeCue === dubLastCueRef.current) return;
        dubLastCueRef.current = activeCue;
      } else if (!canUseGeminiAudio) {
        setAiDubNote(
          subTracks.length > 0 && activeSub === -1
            ? "Dublaj için yukarıdan bir yabancı altyazı seçin (veya canlı ses dinleme için Settings > Secrets bölümünde GEMINI_API_KEY ekleyin)."
            : "Bu yayında aktif altyazı yok. Altyazısız canlı ses dinleme için Settings > Secrets bölümünde GEMINI_API_KEY ekleyin."
        );
        return;
      }

      dubInFlightRef.current = true;
      setAiDubBusy(true);
      try {
        let audioBase64: string | undefined;
        let audioMime: string | undefined;
        let streamUrlForServer: string | undefined;

        if (!activeCue && canUseGeminiAudio) {
          const clip = await recordVideoAudioChunk(v, 4500);
          if (clip) {
            audioBase64 = clip.audioBase64;
            audioMime = clip.audioMime;
          } else if (rawStreamUrl && /^https?:\/\//i.test(rawStreamUrl)) {
            streamUrlForServer = rawStreamUrl;
          } else {
            return;
          }
        }

        const frameBase64 = aiDubVoice === "auto" ? captureVideoFrameBase64(v) : null;
        if (cancelled) return;

        const resp = await customerFetch("/api/ai/live-dubbing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: media.title,
            subtitleText: activeCue || undefined,
            audioBase64,
            audioMime,
            streamUrl: !frameBase64 || streamUrlForServer ? rawStreamUrl : undefined,
            currentTime: Math.floor(v.currentTime || 0),
            clipDurationSec: 5,
            frameBase64: frameBase64 || undefined,
            manualVoice: aiDubVoice,
            lastSpeaker: dubLastSpeakerRef.current,
            history: dubHistoryRef.current.slice(-4),
          }),
        });
        const data: DubbingResult = await resp.json();
        if (cancelled) return;

        if (data?.ok && data.dialogue && data.audioBase64) {
          if (data.speaker) dubLastSpeakerRef.current = data.speaker;
          dubHistoryRef.current.push({
            source: data.sourceText,
            turkish: data.dialogue,
            speaker: data.speakerLabel || data.speaker,
          });
          if (dubHistoryRef.current.length > 8) dubHistoryRef.current.shift();

          setAiDubNote(null);
          setAiDubLine({
            text: data.dialogue,
            speakerLabel: data.speakerLabel || "Konuşmacı",
            speakerEmoji: data.speakerEmoji || "🎙️",
            emotion: data.emotion,
            source: data.inputSource || "subtitle",
          });
          playDubMp3(data.audioBase64, data.audioMime || "audio/mpeg");
        } else if (data?.reason === "missing_gemini_key") {
          setAiDubNote(data.message || "Canlı ses dinleme için GEMINI_API_KEY gerekiyor.");
        } else if (data?.reason === "already_turkish") {
          setAiDubNote("Kaynak zaten Türkçe — seslendirme atlandı.");
        } else if (data?.reason && data.reason !== "silence") {
          setAiDubNote(data.message || "Dublaj işlenemedi.");
        }
      } catch {
        if (!cancelled) setAiDubNote("Dublaj sunucusuna bağlanılamadı.");
      } finally {
        dubInFlightRef.current = false;
        if (!cancelled) setAiDubBusy(false);
      }
    };

    const intervalMs = aiDubStatus?.sttReady ? 5500 : 1200;
    const timer = window.setInterval(runCycle, intervalMs);
    runCycle();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [aiDubEnabled, aiDubStatus?.sttReady, aiDubVoice, activeSub, isYouTube, media.title, playDubMp3, playing, rawStreamUrl, stopDubAudio, subTracks.length]);

  useEffect(() => {
    return () => stopDubAudio();
  }, [stopDubAudio]);

  const handleSkipBack = useCallback(() => {
    if (media.isLive) {
      setSwitchNote("Doğal Canlı Yayın Koruması: Canlı yayında geri sarma kilitlidir.");
      return;
    }
    const v = videoRef.current;
    const yt = ytPlayerRef.current;
    if (v) {
      v.currentTime = Math.max(0, v.currentTime - 10);
    } else if (yt && typeof yt.seekTo === "function") {
      const cur = yt.getCurrentTime() || progress;
      yt.seekTo(Math.max(0, cur - 10), true);
    }
  }, [media.isLive, progress]);

  const handleSkipForward = useCallback(() => {
    if (media.isLive) {
      setSwitchNote("Doğal Canlı Yayın Koruması: Canlı yayında ileri sarma kilitlidir.");
      return;
    }
    const v = videoRef.current;
    const yt = ytPlayerRef.current;
    if (v) {
      v.currentTime = Math.min(v.duration || 0, v.currentTime + 10);
    } else if (yt && typeof yt.seekTo === "function") {
      const cur = yt.getCurrentTime() || progress;
      yt.seekTo(Math.min(duration || 10000, cur + 10), true);
    }
  }, [duration, media.isLive, progress]);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (media.isLive) {
      setSwitchNote("Doğal Canlı Yayın Koruması: Yayın akışında zaman atlama kilitlidir.");
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    const targetTime = ratio * duration;
    setProgress(targetTime);
    const v = videoRef.current;
    const yt = ytPlayerRef.current;
    if (v) {
      v.currentTime = targetTime;
    } else if (yt && typeof yt.seekTo === "function") {
      yt.seekTo(targetTime, true);
    }
  };

  const pickAudio = (id: number) => {
    const hls = hlsRef.current;
    if (hls) hls.audioTrack = id;
    setActiveAudio(id);
  };
  const pickSub = (id: number) => {
    const hls = hlsRef.current;
    if (hls) {
      hls.subtitleTrack = id;
      hls.subtitleDisplay = id !== -1;
    }

    if (videoRef.current?.textTracks) {
      for (let i = 0; i < videoRef.current.textTracks.length; i++) {
        videoRef.current.textTracks[i].mode = id === -1 ? "disabled" : "showing";
      }
    }

    // Toggle YouTube captions via internal subtitle button
    const yt = ytPlayerRef.current;
    if (yt) {
      if (id === -1) {
        let curTime = progress;
        try {
          if (typeof yt.getCurrentTime === "function") {
            const c = yt.getCurrentTime();
            if (typeof c === "number" && !isNaN(c)) curTime = c;
          }
        } catch {}
        try { yt.unloadModule?.("captions"); } catch {}
        try { yt.unloadModule?.("cc"); } catch {}
        try { yt.setOption?.("captions", "track", {}); } catch {}
        try { yt.setOption?.("captions", "reload", true); } catch {}
        try { yt.setOption?.("cc", "track", {}); } catch {}

        // Send postMessage command directly to YouTube iframe to force captions off
        const iframe = ytMountRef.current?.querySelector("iframe");
        if (iframe?.contentWindow) {
          try {
            iframe.contentWindow.postMessage(
              JSON.stringify({ event: "command", func: "unloadModule", args: ["captions"] }),
              "*"
            );
            iframe.contentWindow.postMessage(
              JSON.stringify({ event: "command", func: "unloadModule", args: ["cc"] }),
              "*"
            );
            iframe.contentWindow.postMessage(
              JSON.stringify({ event: "command", func: "setOption", args: ["captions", "track", {}] }),
              "*"
            );
          } catch {}
        }

        // Cleanly recreate the YouTube iframe at curTime with cc_load_policy=0 if captions were on
        if (hadCaptionsRef.current || activeSub !== -1) {
          hadCaptionsRef.current = false;
          ytStartAtRef.current = curTime;
          setYtSessionKey((k) => k + 1);
        }
      } else {
        hadCaptionsRef.current = true;
        try { yt.loadModule?.("captions"); } catch {}
        try { yt.setOption?.("captions", "track", { languageCode: "tr" }); } catch {}
        const iframe = ytMountRef.current?.querySelector("iframe");
        if (iframe?.contentWindow) {
          try {
            iframe.contentWindow.postMessage(
              JSON.stringify({ event: "command", func: "loadModule", args: ["captions"] }),
              "*"
            );
            iframe.contentWindow.postMessage(
              JSON.stringify({ event: "command", func: "setOption", args: ["captions", "track", { languageCode: "tr" }] }),
              "*"
            );
          } catch {}
        }
      }
    }

    setActiveSub(id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Backspace") {
        e.preventDefault();
        onClose();
      } else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleSkipForward();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleSkipBack();
      } else if (e.key.toLowerCase() === "m") {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === "r") {
        setShowRes((s) => !s);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, toggleFullscreen, handleSkipForward, handleSkipBack]);

  // Activity wakes the UI; mouse/touch/keys reset the auto-hide timer
  useEffect(() => {
    const wake = () => pingUI();
    window.addEventListener("mousemove", wake);
    window.addEventListener("touchstart", wake, { passive: true });
    window.addEventListener("keydown", wake, true);
    return () => {
      window.removeEventListener("mousemove", wake);
      window.removeEventListener("touchstart", wake);
      window.removeEventListener("keydown", wake, true);
    };
  }, [pingUI]);

  const pct = duration ? (progress / duration) * 100 : 0;
  const fmt = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };
  const qualityOptions: { id: string; label: string; note: string }[] = [
    { id: "auto", label: "Otomatik", note: currentHeight ? `Bağlantıya göre · şu an ${currentHeight}p` : "Bağlantıya göre" },
    ...(levels.length > 0
      ? levels.map((h) => ({ id: String(h), label: `${h}p`, note: h >= 2160 ? "4K" : h >= 1080 ? "Full HD" : h >= 720 ? "HD" : "SD" }))
      : RESOLUTIONS.filter((r) => r.id !== "auto").map((r) => ({ ...r, note: `${r.note} · kaynak tek kalite` }))),
  ];
  const currentRes = qualityOptions.find((r) => r.id === resolution) ?? qualityOptions[0];


  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[65] flex flex-col bg-black"
      onMouseMove={pingUI}
      onTouchStart={pingUI}
      style={{ cursor: uiVisible ? "auto" : "none" }}
    >
      {isYouTube && ytVideoId ? (
        <div
          className="absolute inset-0 h-full w-full z-0 bg-black flex items-center justify-center overflow-hidden"
          style={{ background: "transparent", filter: remaster ? "contrast(1.12) saturate(1.18) brightness(1.04)" : undefined }}
        >
          <div
            ref={ytMountRef}
            className="pointer-events-none w-full h-full absolute inset-0 [&>iframe]:w-full [&>iframe]:h-full [&>iframe]:absolute [&>iframe]:inset-0"
          />
        </div>
      ) : (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          crossOrigin="anonymous"
          className="absolute inset-0 h-full w-full object-contain transition-[filter] duration-500 z-0"
          style={{ background: "transparent", filter: remaster ? "contrast(1.12) saturate(1.18) brightness(1.04)" : undefined }}
          poster={media.backdrop || FALLBACK_POSTER}
        />
      )}
      {/* Direct broadcast logo watermark (only TGTV broadcasts show TGTV watermark; Live TV top-right watermark disabled) */}
      {shouldShowTGTVWatermark(media) ? (
        <TGTVAnimatedLogo
          data-testid="player-watermark-logo"
          channelId={media.channelId || "tgtv-genel"}
          src={
            media.channelId
              ? getTGTVLogo(media.channelId)
              : media.poster && (media.poster.includes("tgtv") || media.id?.startsWith("tgtv-"))
                ? media.poster
                : "/assets/tgtv-logos/tgtv-genel-orig.png"
          }
          alt={media.title || "TG TV Logo"}
          className={`pointer-events-none absolute right-16 top-4 z-30 transition-all duration-300 md:right-24 md:top-6 ${
            isFs ? "h-24 sm:h-28 md:h-32" : "h-16 sm:h-20 md:h-24"
          }`}
        />
      ) : null}
      {/* clear glass — no top/bottom gradient shadow */}

      {/* Top bar */}
      <div
        className={`relative z-30 flex items-start justify-between gap-3 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] transition-opacity duration-500 sm:px-5 md:px-8 md:pt-6 ${uiVisible ? "opacity-100 pointer-events-auto" : "pointer-events-none opacity-0"}`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.3em] text-purple-300 md:text-xs md:tracking-[0.4em]">
            <span>{playing ? "● Yayında" : "❚❚ Duraklatıldı"} · {currentRes.label}</span>
            {media.isBreak && (
              <span
                data-testid="break-kuşağı-badge"
                className="rounded-full border border-amber-400/50 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-amber-300"
              >
                REKLAM & FRAGMAN KUŞAĞI
              </span>
            )}
          </div>
          <h2 className="mt-1 truncate text-lg font-black text-white drop-shadow-2xl sm:text-2xl md:mt-2 md:text-4xl">
            {media.title}
          </h2>
          {media.seriesTitle && media.seriesTitle !== media.title && (
            <p className="mt-0.5 truncate text-xs font-bold text-fuchsia-300 sm:text-sm">
              {media.seriesTitle}
            </p>
          )}
          <p className="mt-1 truncate text-[11px] text-white/70 md:mt-2 md:text-sm">
            {media.year} · {media.genre} · ⭐ IMDB {media.rating}
            {currentHeight ? ` · ${currentHeight}p` : ""}
          </p>
          <p className="mt-2 hidden max-w-2xl text-base text-white/80 lg:block">
            {media.description}
          </p>
          {media.cast && media.cast.length > 0 && (
            <p className="mt-1 hidden max-w-2xl truncate text-sm text-white/60 lg:block">
              Oyuncular: {media.cast.slice(0, 6).join(", ")}
            </p>
          )}
          {switchNote && (
            <div className="mt-2 inline-block rounded-full bg-purple-600/40 px-3 py-1 text-xs font-bold text-white">
              {switchNote}
            </div>
          )}
          {adaptiveBadge && (
            <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-cyan-500/50 bg-cyan-950/80 px-3.5 py-1 text-xs font-bold text-cyan-200 shadow-[0_0_20px_rgba(6,182,212,0.6)] backdrop-blur animate-pulse">
              <span>{adaptiveBadge}</span>
            </div>
          )}
        </div>
        {!media.isLive && (media.seriesTitle || media.genre === "Dizi") && (
          <FavoriteButton seriesKey={media.seriesTitle || media.title} />
        )}
        <button
          ref={closeRef}
          tabIndex={-1}
          onClick={onClose}
          aria-label="Kapat"
          className="neon-soft sticky top-3 z-20 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white outline-none ring-purple-500 backdrop-blur transition focus:scale-110 focus:ring-4 active:scale-95 md:h-12 md:w-12"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      {/* Center play indicator — clicking here toggles play/pause for TG's player */}
      <div 
        onClick={() => setPlaying((p) => !p)}
        className="relative z-10 flex flex-1 items-center justify-center cursor-pointer select-none"
      >
        <div
          className={`flex h-20 w-20 items-center justify-center rounded-full bg-purple-600/90 text-white shadow-[0_0_80px_rgba(168,85,247,0.8)] transition-all duration-300 sm:h-28 sm:w-28 ${
            playing ? "scale-0 opacity-0" : "scale-100 opacity-100"
          }`}
        >
          <Play className="h-10 w-10 fill-white sm:h-12 sm:w-12" />
        </div>
      </div>

      {/* Stream Error Modal */}
      {streamError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl border border-red-500/40 bg-gradient-to-br from-slate-900 via-black to-red-950/80 p-6 text-center text-white shadow-2xl">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/20 text-red-400">
              <AlertTriangle className="h-8 w-8" />
            </div>
            <h3 className="text-xl font-black">Yayın Başlatılamadı</h3>
            <p className="mt-2 text-xs text-white/70">
              {streamError}
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                onClick={() => {
                  setStreamError(null);
                  setRetryKey((k) => k + 1);
                }}
                className="w-full rounded-2xl bg-purple-600 px-4 py-3 text-sm font-black text-white hover:bg-purple-500 active:scale-95 transition"
              >
                🔄 Yeniden Dene
              </button>
              <button
                onClick={() => {
                  setStreamError(null);
                  setShowSpeedModal(true);
                  handleRunSpeedTest(true);
                }}
                className="w-full rounded-2xl border border-cyan-500/30 bg-cyan-950/40 px-4 py-3 text-sm font-bold text-cyan-200 hover:bg-cyan-900/60 active:scale-95 transition"
              >
                ⚡ Yedek Sunucuya Atla
              </button>
              <button
                onClick={onClose}
                className="w-full rounded-2xl bg-white/10 px-4 py-3 text-sm font-bold text-white/80 hover:bg-white/20 active:scale-95 transition"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Speed Test & Diagnostic Modal */}
      {showSpeedModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl border border-cyan-500/40 bg-gradient-to-br from-slate-900/95 via-black/95 to-cyan-950/90 p-6 shadow-2xl text-white">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2 font-black text-cyan-300">
                <Activity className="h-5 w-5 text-cyan-400" />
                <span>Akıllı Tanı & Hız Testi</span>
              </div>
              <button
                onClick={() => setShowSpeedModal(false)}
                className="rounded-full bg-white/10 p-1.5 hover:bg-white/20 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-white/60 mb-4">
              Yayın sunucusu gecikme süresini (ping) ve veri aktarım hızını test eder. Yavaşlama veya takılma varsa
              tek tıkla otonom olarak en hızlı yedek sunucuya aktarır.
            </p>

            {speedResult ? (
              <div className="space-y-3 mb-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-center">
                    <span className="text-[10px] uppercase tracking-wider text-white/50 block">Sunucu Ping</span>
                    <span
                      className={`text-2xl font-black ${
                        speedResult.pingMs < 100
                          ? "text-emerald-400"
                          : speedResult.pingMs < 200
                            ? "text-amber-400"
                            : "text-rose-400"
                      }`}
                    >
                      {speedResult.pingMs} ms
                    </span>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-center">
                    <span className="text-[10px] uppercase tracking-wider text-white/50 block">Bant Genişliği</span>
                    <span className="text-2xl font-black text-cyan-300">{speedResult.speedMbps} Mbps</span>
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/40 p-3 text-xs flex items-center justify-between">
                  <span className="text-white/60">Yayın Akıcılığı:</span>
                  <span className="font-bold text-white px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                    {speedResult.qualityGrade}
                  </span>
                </div>
                <p className="text-xs text-cyan-200/90 bg-cyan-950/40 p-2.5 rounded-xl border border-cyan-800/40">
                  {speedResult.message}
                </p>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-white/50">
                {speedTesting ? "Sunucu ping ve bant genişliği ölçülüyor…" : "Testi başlatmak için aşağıdaki butona basın."}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                onClick={() => handleRunSpeedTest(false)}
                disabled={speedTesting}
                className="flex-1 rounded-2xl bg-white/15 px-4 py-2.5 text-xs font-bold text-white hover:bg-white/20 active:scale-95 transition flex items-center justify-center gap-2"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${speedTesting ? "animate-spin" : ""}`} />
                {speedTesting ? "Ölçülüyor…" : "Bağlantıyı Test Et"}
              </button>
              <button
                onClick={() => handleRunSpeedTest(true)}
                disabled={speedTesting}
                className="flex-1 rounded-2xl bg-gradient-to-r from-amber-500 to-rose-600 px-4 py-2.5 text-xs font-black text-white hover:opacity-90 active:scale-95 transition flex items-center justify-center gap-2 shadow-lg shadow-rose-600/30"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>⚡ Sunucu Değiştir</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom controls — flow container, never overflows */}
      <div
        className={`relative z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 transition-opacity duration-500 sm:px-5 md:px-8 md:pb-6 ${uiVisible ? "opacity-100 pointer-events-auto" : "pointer-events-none opacity-0"}`}
      >
        {/* Language / Subtitle panel — anchored above controls, never clipped by overflow-x-auto */}
        {showLang && (
          <div className="mb-3 ml-auto w-full max-w-xs overflow-hidden rounded-2xl border border-white/15 bg-black/95 p-3 text-white shadow-[0_20px_60px_rgba(168,85,247,0.45)] backdrop-blur-xl">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-widest text-purple-300">
                Ses / Dublaj
              </span>
              <button
                type="button"
                onClick={() => setShowLang(false)}
                aria-label="Altyazı menüsünü kapat"
                className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {audioTracks.length === 0 ? (
              <div className="mb-2 text-[11px] text-white/50">
                Bu yayın tek ses kanalı sunuyor.
              </div>
            ) : (
              audioTracks.map((t) => (
                <button
                  key={`a-${t.id}`}
                  onClick={() => pickAudio(t.id)}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs hover:bg-white/10"
                >
                  <span className="truncate">{t.label}</span>
                  {activeAudio === t.id && <Check className="h-3.5 w-3.5 text-purple-300" />}
                </button>
              ))
            )}
            <div className="mb-1 mt-3 text-[11px] font-black uppercase tracking-widest text-purple-300">
              Altyazı
            </div>
            <button
              onClick={() => pickSub(-1)}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs hover:bg-white/10"
            >
              <span>Kapalı</span>
              {activeSub === -1 && <Check className="h-3.5 w-3.5 text-purple-300" />}
            </button>
            {subTracks.map((t) => (
              <button
                key={`s-${t.id}`}
                onClick={() => pickSub(t.id)}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs hover:bg-white/10"
              >
                <span className="truncate">{t.label}</span>
                {activeSub === t.id && <Check className="h-3.5 w-3.5 text-purple-300" />}
              </button>
            ))}
            {subTracks.length === 0 && (
              <div className="text-[11px] text-white/50">Yayında altyazı bulunmuyor.</div>
            )}

            <div className="mt-3 border-t border-white/10 pt-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-widest text-purple-300">
                  AI Türkçe Dublaj
                </span>
                <button
                  type="button"
                  onClick={() => setAiDubEnabled((v) => !v)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                    aiDubEnabled
                      ? "bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40"
                      : "bg-white/10 text-white/70 hover:bg-white/20"
                  }`}
                >
                  {aiDubEnabled ? "Açık" : "Kapalı"}
                </button>
              </div>
              <div className="mb-2 flex flex-wrap gap-1 text-[9px] text-white/70">
                <span className={aiDubStatus?.visionReady ? "text-emerald-300" : "text-white/40"}>
                  ● Görüntü
                </span>
                <span className={aiDubStatus?.translateReady ? "text-emerald-300" : "text-white/40"}>
                  ● Çeviri
                </span>
                <span className="text-emerald-300">● Türkçe Ses</span>
                <span className={aiDubStatus?.sttReady ? "text-emerald-300" : "text-amber-300"}>
                  ● Dinleme{aiDubStatus?.sttReady ? " (Gemini)" : " (Gemini Yok)"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={aiDubVoice}
                  onChange={(e) => setAiDubVoice(e.target.value as DubbingVoiceRole | "auto")}
                  aria-label="Dublaj karakter sesi"
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/80 px-2 py-1.5 text-[11px] text-white outline-none"
                >
                  <option value="auto">Otomatik (Sahne Analizi)</option>
                  <option value="male">Erkek (Ahmet)</option>
                  <option value="elder_male">Yaşlı Erkek</option>
                  <option value="female">Kadın (Emel)</option>
                  <option value="elder_female">Yaşlı Kadın</option>
                  <option value="girl">Genç Kız</option>
                  <option value="boy">Erkek Çocuk</option>
                  <option value="child">Çocuk</option>
                  <option value="narrator">Anlatıcı</option>
                </select>
                <button
                  type="button"
                  disabled={aiDubTesting}
                  onClick={handleTestDubVoice}
                  className="shrink-0 rounded-lg border border-purple-400/35 bg-purple-600/25 px-2.5 py-1.5 text-[10px] font-bold text-purple-100 hover:bg-purple-600/40 disabled:opacity-50"
                >
                  {aiDubTesting ? "…" : "Test"}
                </button>
              </div>
              {aiDubNote && (
                <div className="mt-1.5 rounded-lg bg-white/5 px-2 py-1 text-[10px] leading-snug text-amber-200">
                  {aiDubNote}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Active real AI dubbing subtitle line */}
        {aiDubEnabled && aiDubLine && (
          <div className="pointer-events-none mx-auto mb-2.5 max-w-2xl rounded-xl border border-white/15 bg-black/75 px-3.5 py-2 text-center backdrop-blur-md">
            <div className="mb-0.5 text-[10px] font-bold uppercase tracking-wider text-purple-300">
              {aiDubLine.speakerEmoji} {aiDubLine.speakerLabel}
              {aiDubLine.emotion ? ` · ${aiDubLine.emotion}` : ""}
              {aiDubBusy ? " · Çevriliyor…" : ""}
            </div>
            <div className="text-sm font-semibold leading-snug text-white md:text-base">
              {aiDubLine.text}
            </div>
          </div>
        )}

        {/* Resolution panel — anchored above controls, width-safe */}
        {showRes && (
          <div className="mb-3 ml-auto w-full max-w-xs overflow-hidden rounded-2xl border border-white/10 bg-black/90 p-2 backdrop-blur-xl shadow-[0_20px_60px_rgba(168,85,247,0.4)]">
            <div className="px-3 py-2 text-xs font-bold uppercase tracking-widest text-purple-300">
              Çözünürlük
            </div>
            <div className="max-h-60 overflow-y-auto">
              {qualityOptions.map((r) => {
                const active = r.id === resolution;
                return (
                  <button
                    key={r.id}
                    onClick={() => {
                      setResolution(r.id);
                      setShowRes(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                      active ? "bg-purple-600/30 text-white" : "text-white/80 hover:bg-white/5"
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold">{r.label}</div>
                      <div className="text-xs text-white/50">{r.note}</div>
                    </div>
                    {active && <Check className="h-4 w-4 text-purple-300" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {isLinearLiveTv ? (
          <div className="mb-3 flex items-center gap-3 text-[10px] font-mono text-white/85 md:text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 font-sans text-[11px] font-bold text-red-300">
              <span className="h-2 w-2 rounded-full bg-red-500 status-dot-live" />
              CANLI YAYIN
            </span>
            <div className="relative h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/15">
              <div className="h-full w-full bg-gradient-to-r from-red-500 via-purple-500 to-fuchsia-400" />
            </div>
            <button
              type="button"
              onClick={() => {
                const v = videoRef.current;
                const hls = hlsRef.current;
                if (hls && v) {
                  if (typeof hls.liveSyncPosition === "number" && Number.isFinite(hls.liveSyncPosition)) {
                    v.currentTime = hls.liveSyncPosition;
                  }
                  hls.startLoad(-1);
                  v.play().catch(() => {});
                  setPlaying(true);
                  setSwitchNote("Canlı yayın ucuna senkronize edildi.");
                  setTimeout(() => setSwitchNote(null), 2500);
                }
              }}
              className="shrink-0 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 font-sans text-[11px] font-semibold text-white hover:bg-white/20"
            >
              Canlıya Dön
            </button>
          </div>
        ) : (
          <div className="mb-3 flex items-center gap-3 text-[10px] font-mono text-white/80 md:text-xs">
            <span className="tabular-nums">{fmt(progress)}</span>
            <div
              onClick={handleSeek}
              className="group relative h-4 min-w-0 flex-1 flex items-center cursor-pointer select-none"
            >
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15 group-hover:h-2 transition-all">
                <div
                  className="absolute inset-y-0 left-0 bg-gradient-to-r from-purple-500 to-fuchsia-400 shadow-[0_0_20px_rgba(168,85,247,0.8)]"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div
                className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_15px_rgba(168,85,247,0.9)] transition-transform group-hover:scale-125"
                style={{ left: `${pct}%` }}
              />
            </div>
            <span className="tabular-nums">{fmt(duration)}</span>
          </div>
        )}

        {/* Single horizontally-scrollable row keeps every button reachable at any width */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide md:gap-3">
          <button
            onClick={handleSkipBack}
            aria-label="10 saniye geri"
            className="shrink-0 rounded-full bg-white/10 p-2.5 text-white backdrop-blur transition hover:bg-white/20 active:scale-95 md:p-3"
          >
            <SkipBack className="h-5 w-5" />
          </button>
          <button
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Duraklat" : "Oynat"}
            className="neon-soft shrink-0 rounded-full bg-purple-600 p-3 text-white transition hover:scale-105 active:scale-95 md:p-4"
          >
            {playing ? (
              <Pause className="h-6 w-6 fill-white md:h-7 md:w-7" />
            ) : (
              <Play className="h-6 w-6 fill-white md:h-7 md:w-7" />
            )}
          </button>
          <button
            onClick={handleSkipForward}
            aria-label="10 saniye ileri"
            className="shrink-0 rounded-full bg-white/10 p-2.5 text-white backdrop-blur transition hover:bg-white/20 active:scale-95 md:p-3"
          >
            <SkipForward className="h-5 w-5" />
          </button>
          <div className="flex shrink-0 items-center gap-2 rounded-full bg-white/10 px-3 py-2 backdrop-blur">
            <button
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? "Sesi aç" : "Sessize al"}
              className="text-white transition active:scale-95"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-5 w-5" />
              ) : volume < 0.5 ? (
                <Volume1 className="h-5 w-5" />
              ) : (
                <Volume2 className="h-5 w-5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Ses seviyesi"
              className="h-1 w-20 cursor-pointer accent-purple-500 md:w-28"
            />
          </div>

          <button
            onClick={() => {
              setShowLang((s) => !s);
              setShowRes(false);
            }}
            aria-label="Dublaj ve altyazı"
            className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-2.5 text-xs font-semibold backdrop-blur transition active:scale-95 md:px-4 md:py-3 md:text-sm ${
              showLang ? "bg-purple-600 text-white" : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <Languages className="h-4 w-4" />
            <span className="hidden sm:inline">Dublaj / Altyazı</span>
          </button>

          <button
            onClick={() => {
              setShowRes((s) => !s);
              setShowLang(false);
            }}
            aria-label="Çözünürlük"
            className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-2.5 text-xs font-semibold backdrop-blur transition active:scale-95 md:px-4 md:py-3 md:text-sm ${
              showRes ? "bg-purple-600 text-white" : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <Settings2 className="h-4 w-4" />
            <span className="hidden sm:inline">{currentRes.label}</span>
          </button>



          <button
            onClick={() => {
              setShowSpeedModal(true);
              handleRunSpeedTest(false);
            }}
            aria-label="Hız Testi & Tanı"
            title="Yayın sunucusu gecikme hızını test et"
            className="flex shrink-0 items-center gap-2 rounded-full bg-white/10 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-white/20 active:scale-95 md:px-4 md:py-3 md:text-sm"
          >
            <Activity className="h-4 w-4 text-cyan-400" />
            <span>⚡ Hız Testi & Tanı</span>
          </button>

          <button
            onClick={() => handleRunSpeedTest(true)}
            disabled={speedTesting}
            aria-label="Yedek Sunucuya Atla"
            title="Yayın açılmaz veya donarsa çalışan yedek sunucuya atla"
            className="flex shrink-0 items-center gap-2 rounded-full border border-amber-400/40 bg-amber-500/20 px-3.5 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/30 active:scale-95 disabled:opacity-50 md:px-4 md:py-3 md:text-sm"
          >
            <Zap className="h-4 w-4 text-amber-300" />
            <span>{speedTesting ? "Aranıyor…" : "Yedek Sunucuya Atla"}</span>
          </button>

          <button
            onClick={() => setRemaster((value) => !value)}
            aria-label="AI Remaster"
            className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-2.5 text-xs font-semibold backdrop-blur transition active:scale-95 md:px-4 md:py-3 md:text-sm ${
              remaster ? "bg-purple-600 text-white" : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <Sparkles className="h-4 w-4" />
            <span className="hidden sm:inline">AI Remaster</span>
          </button>

          <button
            onClick={() => setSmartAudio((value) => !value)}
            aria-label="Akıllı Ses"
            className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-2.5 text-xs font-semibold backdrop-blur transition active:scale-95 md:px-4 md:py-3 md:text-sm ${
              smartAudio ? "bg-purple-600 text-white" : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <AudioWaveform className="h-4 w-4" />
            <span className="hidden sm:inline">{audioMode}</span>
          </button>

          <button
            onClick={toggleFullscreen}
            aria-label={isFs ? "Tam ekrandan çık" : "Tam ekran"}
            title="Tam ekran (F)"
            className={`shrink-0 rounded-full p-2.5 text-white active:scale-95 md:p-3 ${isFs ? "bg-purple-600" : "bg-white/10"}`}
          >
            <Maximize2 className="h-5 w-5" />
          </button>

          {/* Always-visible inline close as a safety net on tiny viewports */}
          <button
            onClick={onClose}
            aria-label="Kapat"
            className="ml-auto shrink-0 rounded-full bg-white/10 p-2.5 text-white active:scale-95 md:p-3"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-2 hidden items-center gap-2 text-[10px] text-white/60 xl:flex">
          <span className="rounded border border-white/20 px-2 py-1">SPACE Oynat</span>
          <span className="rounded border border-white/20 px-2 py-1">← → 10sn</span>
          <span className="rounded border border-white/20 px-2 py-1">R Çözünürlük</span>
          <span className="rounded border border-white/20 px-2 py-1">M Sessiz</span>
          <span className="rounded border border-white/20 px-2 py-1">Auto Fallback Aktif</span>
          <span className="rounded border border-white/20 px-2 py-1">ESC Kapat</span>
        </div>
      </div>
    </div>
  );
}

