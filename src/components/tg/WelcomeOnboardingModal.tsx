import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  MonitorOff,
  PlusSquare,
  RefreshCw,
  Share,
  Smartphone,
  Tv,
  WifiOff,
  X,
} from "lucide-react";
import { ONBOARDING_INTRO_VIDEO_URL, ONBOARDING_SLIDES } from "@/data/onboardingSlides";
import { detectRuntimePlatform, isAndroidApkRuntime } from "@/lib/platform.client";

const WELCOME_SEEN_KEY = "tg_nexora_welcome_seen_v1";

export function hasSeenWelcomeOnboarding(): boolean {
  if (typeof window === "undefined") return true;
  if (isAndroidApkRuntime()) return true;
  try {
    return window.localStorage.getItem(WELCOME_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markWelcomeOnboardingSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WELCOME_SEEN_KEY, "1");
  } catch {
    // ignore storage errors
  }
}

export function triggerWelcomeOnboarding(): void {
  if (typeof window === "undefined") return;
  if (isAndroidApkRuntime()) return;
  window.dispatchEvent(new CustomEvent("tg-open-welcome-onboarding"));
}

type WelcomeProps = {
  open: boolean;
  onClose: () => void;
};

export function WelcomeOnboardingModal({ open, onClose }: WelcomeProps) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [platform] = useState(() => detectRuntimePlatform());
  const [showIosGuideTab, setShowIosGuideTab] = useState(() => detectRuntimePlatform().id === "ios");

  const [isAndroidApk] = useState(() => isAndroidApkRuntime());

  useEffect(() => {
    if (!open || isAndroidApk) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setShowIosGuideTab(false);
        setSlideIdx((prev) => (prev + 1) % ONBOARDING_SLIDES.length);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setShowIosGuideTab(false);
        setSlideIdx((prev) => (prev - 1 + ONBOARDING_SLIDES.length) % ONBOARDING_SLIDES.length);
      } else if (e.key === "Escape") {
        e.preventDefault();
        markWelcomeOnboardingSeen();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isAndroidApk, onClose]);

  if (!open || isAndroidApk) return null;

  const slide = ONBOARDING_SLIDES[slideIdx] || ONBOARDING_SLIDES[0];

  const handleFinish = () => {
    markWelcomeOnboardingSeen();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="TG NexoRA TV Karşılama Ekranı"
      className="fixed inset-0 z-[190] flex items-center justify-center bg-[#050508]/95 p-4 backdrop-blur-md sm:p-6"
    >
      <div className="relative flex w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-purple-500/40 bg-[#090910] shadow-[0_0_60px_rgba(124,58,237,0.28)]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-3.5">
            <img
              src="./assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
              alt="TG NexoRA TV"
              className="h-12 w-12 rounded-xl border border-purple-500/40 bg-black object-contain p-0.5"
            />
            <div>
              <h2
                className="text-xl font-black tracking-wider text-white sm:text-2xl"
                style={{ fontFamily: "Orbitron, sans-serif" }}
              >
                TG NexoRA TV
              </h2>
              <p className="text-sm font-medium text-purple-300">
                {platform.label} · {slide.screenLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowIosGuideTab((v) => !v)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-purple-400 ${
                showIosGuideTab
                  ? "border-purple-400 bg-purple-600 text-white"
                  : "border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
              }`}
            >
              <Smartphone className="h-4 w-4" />
              {platform.id === "ios" ? "iPhone / iPad Kurulumu" : "iOS PWA Rehberi"}
            </button>

            <button
              type="button"
              onClick={handleFinish}
              aria-label="Karşılamayı kapat"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-200 transition hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-7">
          {showIosGuideTab ? (
            <div className="rounded-2xl border border-purple-500/30 bg-[#0d0d17] p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <Smartphone className="h-7 w-7 text-purple-400" />
                <h3 className="text-xl font-bold text-white sm:text-2xl">
                  iPhone ve iPad (Safari) Ana Ekrana Ekleme
                </h3>
              </div>

              <ol className="mt-6 grid gap-4 sm:grid-cols-3">
                <li className="rounded-2xl border border-white/10 bg-[#050508] p-5">
                  <div className="text-sm font-bold text-purple-300">1. Adım</div>
                  <div className="mt-2 flex items-center gap-2 text-base font-bold text-white">
                    <Share className="h-5 w-5 text-cyan-400" />
                    Safari Paylaş Butonu
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    Safari ekranının alt veya üst çubuğundaki Paylaş simgesine dokunun.
                  </p>
                </li>

                <li className="rounded-2xl border border-white/10 bg-[#050508] p-5">
                  <div className="text-sm font-bold text-purple-300">2. Adım</div>
                  <div className="mt-2 flex items-center gap-2 text-base font-bold text-white">
                    <PlusSquare className="h-5 w-5 text-purple-400" />
                    Ana Ekrana Ekle
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    Açılan menüde aşağı kaydırıp &quot;Ana Ekrana Ekle&quot; seçeneğine dokunun.
                  </p>
                </li>

                <li className="rounded-2xl border border-white/10 bg-[#050508] p-5">
                  <div className="text-sm font-bold text-purple-300">3. Adım</div>
                  <div className="mt-2 flex items-center gap-2 text-base font-bold text-white">
                    <Tv className="h-5 w-5 text-emerald-400" />
                    Ekle ve Başlat
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    Sağ üstten &quot;Ekle&quot;ye dokunarak uygulamayı tam ekran simgesi olarak kurun.
                  </p>
                </li>
              </ol>

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowIosGuideTab(false)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-purple-600 px-5 py-2.5 text-base font-bold text-white transition hover:bg-purple-500"
                >
                  Uygulama Ekranlarına Dön
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Real App Screenshot Frame */}
              <div className="relative overflow-hidden rounded-2xl border border-purple-500/40 bg-black shadow-[0_0_32px_rgba(124,58,237,0.2)]">
                {ONBOARDING_INTRO_VIDEO_URL ? (
                  <video
                    src={ONBOARDING_INTRO_VIDEO_URL}
                    controls
                    autoPlay
                    muted
                    loop
                    className="aspect-video max-h-[420px] w-full object-contain bg-black"
                  />
                ) : (
                  <img
                    src={slide.screenshotUrl}
                    alt={`TG NexoRA TV — ${slide.screenLabel}`}
                    className="aspect-video max-h-[420px] w-full object-cover object-top"
                  />
                )}
              </div>

              {/* Clean Text Slot — intentionally leaves custom copy empty until user supplies it */}
              {(slide.headline || slide.description) ? (
                <div className="space-y-1.5 px-1">
                  {slide.headline && (
                    <h3 className="text-xl font-bold text-white sm:text-2xl">{slide.headline}</h3>
                  )}
                  {slide.description && (
                    <p className="text-base leading-relaxed text-slate-200 sm:text-lg">
                      {slide.description}
                    </p>
                  )}
                </div>
              ) : (
                <div className="px-1">
                  <h3 className="text-xl font-bold text-white sm:text-2xl">{slide.screenLabel}</h3>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Navigation (Large TV / D-Pad Friendly Controls) */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 bg-[#06060b] px-6 py-4">
          <div className="flex items-center gap-2">
            {ONBOARDING_SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={s.screenLabel}
                onClick={() => {
                  setShowIosGuideTab(false);
                  setSlideIdx(idx);
                }}
                className={`h-3 rounded-full transition-all focus:outline-none focus:ring-2 focus:ring-purple-400 ${
                  !showIosGuideTab && idx === slideIdx
                    ? "w-8 bg-purple-500"
                    : "w-3 bg-white/25 hover:bg-white/45"
                }`}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setShowIosGuideTab(false);
                setSlideIdx((prev) => (prev - 1 + ONBOARDING_SLIDES.length) % ONBOARDING_SLIDES.length);
              }}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-base font-bold text-white transition hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              <ChevronLeft className="h-5 w-5" />
              Önceki
            </button>

            <button
              type="button"
              onClick={() => {
                setShowIosGuideTab(false);
                setSlideIdx((prev) => (prev + 1) % ONBOARDING_SLIDES.length);
              }}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-base font-bold text-white transition hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              Sonraki
              <ChevronRight className="h-5 w-5" />
            </button>

            <button
              type="button"
              autoFocus
              onClick={handleFinish}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-purple-600 px-6 py-2.5 text-base font-bold text-white shadow-lg transition hover:bg-purple-500 focus:outline-none focus:ring-2 focus:ring-cyan-300"
            >
              Devam Et
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

type ConnectionErrorProps = {
  reason?: string;
  onRetry: () => void;
};

export function ConnectionErrorScreen({ reason, onRetry }: ConnectionErrorProps) {
  const desktopApi =
    typeof window !== "undefined"
      ? (window as unknown as {
          tgDesktop?: {
            openLogFolder?: () => void;
            restartWithoutGpu?: () => void;
          };
        }).tgDesktop
      : undefined;

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#050508] px-5 text-white">
      <div className="w-full max-w-lg rounded-3xl border border-purple-500/40 bg-[#0b0b13] p-7 text-center shadow-[0_0_50px_rgba(124,58,237,0.2)] sm:p-9">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
          <WifiOff className="h-8 w-8" />
        </div>
        <h1
          className="mt-5 text-2xl font-black tracking-wide text-white"
          style={{ fontFamily: "Orbitron, sans-serif" }}
        >
          Bağlantı Kurulamadı
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate-300">
          {reason ||
            "İnternet bağlantınız kapalı olabilir veya yayın sunucusuna şu anda ulaşılamıyor. Bağlantınızı kontrol edip yeniden deneyebilirsiniz."}
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            autoFocus
            onClick={onRetry}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-purple-600 px-6 py-3 text-base font-bold text-white transition hover:bg-purple-500 focus:outline-none focus:ring-2 focus:ring-cyan-300"
          >
            <RefreshCw className="h-5 w-5" />
            Yeniden Dene
          </button>

          {desktopApi?.restartWithoutGpu && (
            <button
              type="button"
              onClick={() => desktopApi.restartWithoutGpu?.()}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm font-bold text-slate-200 transition hover:bg-white/10"
            >
              <MonitorOff className="h-4 w-4" />
              GPU Hızlandırmasız Aç
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
