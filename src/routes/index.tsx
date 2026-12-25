import { createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Sidebar } from "@/components/tg/Sidebar";
import { HeroSlider } from "@/components/tg/HeroSlider";
import { HomeRows } from "@/components/tg/HomeRows";
import type { Media } from "@/components/tg/data";
import { useEnrichment } from "@/components/tg/useEnrichment";
import { streamToMedia, useAllStreams, clearBootstrapCache } from "@/lib/stream-client";
import { PlatformHubs, type PlatformId } from "@/components/tg/PlatformHubs";
import { InlineAIAssistantCard } from "@/components/tg/InlineAIAssistantCard";
import { CustomerGateModal } from "@/components/tg/CustomerGateModal";
import { SplashScreen } from "@/components/tg/SplashScreen";
import { AIAssistant } from "@/components/tg/AIAssistant";
import {
  ConnectionErrorScreen,
  WelcomeOnboardingModal,
  hasSeenWelcomeOnboarding,
} from "@/components/tg/WelcomeOnboardingModal";
import { isAndroidApkRuntime } from "@/lib/platform.client";
import {
  customerFetch,
  fetchCustomerStatus,
  filterStreamsForCustomerClient,
  hasCustomerFeature,
  isCustomerCategoryAllowed,
  isCustomerNavAllowed,
  subscribeCustomerSession,
  type CustomerGateState,
} from "@/lib/customer-session.client";
import type { HomeRowWithItems } from "@/lib/home-layout.functions";

const VideoPlayer = lazy(() => import("@/components/tg/VideoPlayer").then((m) => ({ default: m.VideoPlayer })));
const SearchView = lazy(() => import("@/components/tg/SearchView").then((m) => ({ default: m.SearchView })));
const SettingsView = lazy(() => import("@/components/tg/Settings").then((m) => ({ default: m.SettingsView })));
const ScheduleView = lazy(() => import("@/components/tg/Schedule").then((m) => ({ default: m.ScheduleView })));
const LiveTV = lazy(() => import("@/components/tg/LiveTV").then((m) => ({ default: m.LiveTV })));
const RadioView = lazy(() => import("@/components/tg/RadioView").then((m) => ({ default: m.RadioView })));
const TGTVView = lazy(() => import("@/components/tg/TGTV").then((m) => ({ default: m.TGTVView })));
const SeriesView = lazy(() => import("@/components/tg/SeriesView").then((m) => ({ default: m.SeriesView })));
const MovieView = lazy(() => import("@/components/tg/MovieView").then((m) => ({ default: m.MovieView })));
const TVProgramsView = lazy(() => import("@/components/tg/TVProgramsView").then((m) => ({ default: m.TVProgramsView })));
const BelgeselView = lazy(() => import("@/components/tg/BelgeselView").then((m) => ({ default: m.BelgeselView })));
const EgitimView = lazy(() => import("@/components/tg/EgitimView").then((m) => ({ default: m.EgitimView })));

function ViewFallback() {
  return (
    <div className="grid grid-cols-2 gap-4 py-4 sm:grid-cols-3 md:grid-cols-5">
      {Array.from({ length: 10 }).map((_, idx) => (
        <div key={idx} className="aspect-[2/3] animate-pulse rounded-2xl bg-white/5" />
      ))}
    </div>
  );
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "TG NexoRA TV — Otonom Yayın Platformu" },
      {
        name: "description",
        content:
          "TG NexoRA TV: Canlı TV, Türk Spor/Belgesel/EBA TV kanalları, Radyo, Diziler, Filmler ve 7/24 yayınlar tek çatı altında.",
      },
    ],
  }),
  component: TGApp,
});

const NO_TITLES: string[] = [];
const NO_PLAYABLE: Media[] = [];

function TGApp() {
  const [activeNav, setActiveNav] = useState(0);
  const [focusedKey, setFocusedKey] = useState<string>("nav-0");
  const [playing, setPlaying] = useState<Media | null>(null);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("Tümü");
  const [homeRows, setHomeRows] = useState<HomeRowWithItems[]>([]);
  const [homeLoaded, setHomeLoaded] = useState(false);
  const [platformOrigin, setPlatformOrigin] = useState<"all" | "local" | "foreign" | "platform">("all");
  const [platformSubFilter, setPlatformSubFilter] = useState<string>("Tümü");
  const [showSplash, setShowSplash] = useState(true);
  const [aiOpen, setAiOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(() => !hasSeenWelcomeOnboarding());

  // Customer Auth & Hard Subscription Cutoff State (fail-closed until verified)
  const [customerGate, setCustomerGate] = useState<CustomerGateState>({
    gateEnabled: true,
    authenticated: false,
    expired: false,
    suspended: false,
    customer: null,
  });
  const [gateChecked, setGateChecked] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const lastCustomerSigRef = useRef<string>("__init__");

  const syncCustomerStatus = useCallback(async () => {
    const state = await fetchCustomerStatus();
    const c = state.customer;
    const nextSig = c
      ? `${c.id}|${c.status}|${c.packageName}|${(c.allowedCategories || []).join(",")}|${(c.allowedSubCategories || []).join(",")}|${(c.allowedFeatures || []).join(",")}`
      : "none";
    if (lastCustomerSigRef.current !== "__init__" && lastCustomerSigRef.current !== nextSig) {
      await clearBootstrapCache().catch(() => {});
    }
    lastCustomerSigRef.current = nextSig;
    setCustomerGate(state);
    setGateChecked(true);
    // Hard real-time cutoff: immediately interrupt active playback when expired, suspended, or locked
    if (
      state.expired ||
      state.suspended ||
      (state.gateEnabled && !state.authenticated)
    ) {
      setPlaying(null);
      setAiOpen(false);
      if (state.gateEnabled || state.expired || state.suspended) {
        setCustomerModalOpen(true);
      }
    }
  }, []);

  useEffect(() => {
    void syncCustomerStatus();
    const unsub = subscribeCustomerSession(() => {
      void syncCustomerStatus();
    });
    const onOpenWelcome = () => {
      if (!isAndroidApkRuntime()) setWelcomeOpen(true);
    };
    window.addEventListener("tg-open-welcome-onboarding", onOpenWelcome);
    const timer = setInterval(() => {
      void syncCustomerStatus();
    }, 15_000);
    return () => {
      unsub();
      window.removeEventListener("tg-open-welcome-onboarding", onOpenWelcome);
      clearInterval(timer);
    };
  }, [syncCustomerStatus]);

  const mustBlockGate =
    !gateChecked ||
    customerGate.expired ||
    customerGate.suspended ||
    (customerGate.gateEnabled && !customerGate.authenticated);

  // Fetch streams ONLY after customer gate is verified and unlocked
  const { streams: rawStreams } = useAllStreams({ enabled: gateChecked && !mustBlockGate });

  // Mirror server-side customer package entitlements on the client stream list
  const streams = useMemo(
    () => filterStreamsForCustomerClient(rawStreams, customerGate.customer),
    [rawStreams, customerGate.customer],
  );

  const cust = customerGate.customer;
  const canAi = !cust || hasCustomerFeature(cust, "ai-assistant");
  const canPlatformHubs =
    !cust ||
    isCustomerCategoryAllowed(cust, "Series") ||
    isCustomerCategoryAllowed(cust, "Movies");

  useEffect(() => {
    if (!isCustomerNavAllowed(cust, activeNav)) {
      setActiveNav(0);
    }
    if (!canAi && aiOpen) {
      setAiOpen(false);
    }
  }, [cust, activeNav, canAi, aiOpen]);

  const handleSelectPlatform = (platformId: PlatformId) => {
    if (!isCustomerNavAllowed(cust, 4)) return;
    setPlatformOrigin("platform");
    if (platformId === "netflix") setPlatformSubFilter("Netflix");
    else if (platformId === "hbo") setPlatformSubFilter("HBO");
    else if (platformId === "tabii") setPlatformSubFilter("Tabii TV");
    else if (platformId === "blutv") setPlatformSubFilter("BluTV");
    else if (platformId === "disney") setPlatformSubFilter("Disney+");
    else if (platformId === "gain") setPlatformSubFilter("Gain");
    else if (platformId === "tod") setPlatformSubFilter("TOD");
    else setPlatformSubFilter("Tümü");
    setActiveNav(4);
  };

  const entitlementKey = cust
    ? `${cust.id}|${cust.packageName}|${(cust.allowedCategories || []).join(",")}|${(cust.allowedSubCategories || []).join(",")}|${(cust.allowedFeatures || []).join(",")}`
    : "public";

  const loadHomeRows = useCallback(() => {
    if (!gateChecked || mustBlockGate) {
      setHomeRows([]);
      setHomeLoaded(false);
      return;
    }
    customerFetch("/api/public/home-layout")
      .then((r) => r.json())
      .then((res) => setHomeRows(Array.isArray(res?.rows) ? res.rows : []))
      .catch(() => setHomeRows([]))
      .finally(() => setHomeLoaded(true));
  }, [gateChecked, mustBlockGate]);

  useEffect(() => {
    loadHomeRows();
  }, [loadHomeRows, entitlementKey]);

  useEffect(() => {
    const onDbSynced = () => loadHomeRows();
    window.addEventListener("tg-db-synced", onDbSynced);
    return () => window.removeEventListener("tg-db-synced", onDbSynced);
  }, [loadHomeRows]);

  const safeSetActiveNav = useCallback(
    (idx: number) => {
      if (!isCustomerNavAllowed(cust, idx)) {
        setActiveNav(0);
        return;
      }
      if (idx !== 4) {
        setPlatformOrigin("all");
        setPlatformSubFilter("Tümü");
      }
      setActiveNav(idx);
    },
    [cust],
  );

  const refs = useRef<Map<string, HTMLElement>>(new Map());
  const registerRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) refs.current.set(key, el);
    else refs.current.delete(key);
  }, []);

  // After view change, focus a sensible default (without interrupting active text inputs)
  useEffect(() => {
    if (mustBlockGate) return;
    const t = setTimeout(() => {
      const ae = document.activeElement as HTMLElement | null;
      if (ae && ["INPUT", "TEXTAREA", "SELECT"].includes(ae.tagName)) return;
      const map = refs.current;
      const candidates =
        activeNav === 0
          ? ["hero-play", "card-0-0"]
          : activeNav === 1
            ? ["live-mine-0", "live-ch-0"]
            : activeNav === 2
              ? ["radio-0"]
              : activeNav === 3
                ? ["sched-0-0"]
                : activeNav === 4
                  ? ["series-0"]
                  : activeNav === 5
                    ? ["film-0"]
                    : activeNav === 6
                      ? ["tvprog-0"]
                      : activeNav === 7
                        ? ["tgtv-0"]
                        : activeNav === 8
                          ? ["search-input", "result-0"]
                          : activeNav === 9
                            ? ["set-0-0"]
                            : activeNav === 10
                              ? ["belgesel-0"]
                              : activeNav === 11
                                ? ["egitim-0"]
                                : ["admin-login"];
      const firstMain = candidates.map((key) => map.get(key)).find(Boolean);
      if (firstMain) {
        const key = firstMain.getAttribute("data-focus-key") || "";
        setFocusedKey(key);
      }
    }, 80);
    return () => clearTimeout(t);
  }, [activeNav, mustBlockGate]);

  // Apply DOM focus + scroll on focusedKey change ONLY when user is not typing inside a form field
  useEffect(() => {
    if (mustBlockGate) return;
    const ae = document.activeElement as HTMLElement | null;
    if (ae && (["INPUT", "TEXTAREA", "SELECT"].includes(ae.tagName) || ae.isContentEditable)) {
      return;
    }
    const el = refs.current.get(focusedKey);
    if (el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({
        behavior: document.documentElement.dataset.tv === "1" ? "auto" : "smooth",
        block: "center",
        inline: "center",
      });
    }
  }, [focusedKey, mustBlockGate]);

  // Spatial navigation
  const move = useCallback(
    (dir: "up" | "down" | "left" | "right") => {
      const current = refs.current.get(focusedKey);
      if (!current) return;
      const a = current.getBoundingClientRect();
      const ax = a.left + a.width / 2;
      const ay = a.top + a.height / 2;

      let best: { key: string; score: number } | null = null;
      refs.current.forEach((el, key) => {
        if (key === focusedKey) return;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const dx = x - ax;
        const dy = y - ay;
        let primary = 0;
        let cross = 0;
        if (dir === "right") {
          if (dx <= 4) return;
          primary = dx;
          cross = Math.abs(dy);
        } else if (dir === "left") {
          if (dx >= -4) return;
          primary = -dx;
          cross = Math.abs(dy);
        } else if (dir === "down") {
          if (dy <= 4) return;
          primary = dy;
          cross = Math.abs(dx);
        } else {
          if (dy >= -4) return;
          primary = -dy;
          cross = Math.abs(dx);
        }
        const score = primary + cross * 2;
        const candidate: { key: string; score: number } = { key, score };
        if (!best || candidate.score < best.score) best = candidate;
      });
      if (best) setFocusedKey((best as { key: string; score: number }).key);
    },
    [focusedKey],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (playing || customerModalOpen || mustBlockGate || welcomeOpen) return;
      if (aiOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          setAiOpen(false);
        }
        return;
      }
      const k = e.key;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        Boolean(target?.isContentEditable);

      if (isTyping) {
        return;
      }

      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)) {
        e.preventDefault();
        if (k === "ArrowUp") move("up");
        if (k === "ArrowDown") move("down");
        if (k === "ArrowLeft") move("left");
        if (k === "ArrowRight") move("right");
        return;
      }

      if (k === "Enter" || k === " ") {
        if (focusedKey === "nav-ai") {
          e.preventDefault();
          setAiOpen(true);
          return;
        }
        if (focusedKey === "nav-membership") {
          e.preventDefault();
          setCustomerModalOpen(true);
          return;
        }
        if (focusedKey.startsWith("nav-")) {
          e.preventDefault();
          const idx = parseInt(focusedKey.slice(4), 10);
          if (!Number.isNaN(idx)) safeSetActiveNav(idx);
          return;
        }
        const el = refs.current.get(focusedKey);
        if (el) {
          e.preventDefault();
          el.click();
        }
      }

      if (k === "Escape" || k === "Backspace") {
        e.preventDefault();
        setFocusedKey(`nav-${activeNav}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusedKey, move, playing, activeNav, customerModalOpen, mustBlockGate, welcomeOpen, aiOpen, safeSetActiveNav]);

  const sidebarFocused = focusedKey.startsWith("nav-");
  const focusedNavIndex =
    sidebarFocused && focusedKey !== "nav-ai"
      ? parseInt(focusedKey.slice(4), 10)
      : activeNav;

  const allPlayable = useMemo(() => {
    if (!playing?.isLive || !playing?.channelId) return NO_PLAYABLE;
    return streams.map(streamToMedia).filter((item) => item.video);
  }, [streams, playing?.isLive, playing?.channelId]);
  const getEnrichment = useEnrichment(NO_TITLES);

  // Single-click instant launch + background membership & package authorization enforcement
  const playMedia = useCallback((m: Media) => {
    setPlaying(m);
    void (async () => {
      try {
        const res = await customerFetch("/api/customer/authorize-play", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            streamId: m.streamId,
            category: m.genre,
            subCategory: m.subCategory,
            channelId: m.channelId,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.allowed) {
          setPlaying(null);
          setCustomerGate((prev) => ({
            ...prev,
            expired: Boolean(json.expired),
            suspended: Boolean(json.suspended),
            reason: json.reason || "Üyelik süreniz doldu veya bu içerik paketinizde değil.",
          }));
          setCustomerModalOpen(true);
        }
      } catch {
        if (customerGate.gateEnabled && !customerGate.authenticated) {
          setPlaying(null);
          setCustomerModalOpen(true);
        }
      }
    })();
  }, [customerGate.gateEnabled, customerGate.authenticated]);

  // HARD LOGIN WALL: No Sidebar, no HeroSlider, no HomeRows, no streams are rendered until authenticated!
  if (mustBlockGate) {
    return (
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#050508] text-white">
        {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
        <div className="relative flex flex-1 items-center justify-center p-4">
          {!gateChecked ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-purple-500 border-t-transparent" />
              <p className="text-xs font-bold uppercase tracking-widest text-purple-300">
                Üyelik & Güvenlik Doğrulanıyor…
              </p>
            </div>
          ) : customerGate.networkError ? (
            <ConnectionErrorScreen
              reason={customerGate.reason}
              onRetry={() => {
                setGateChecked(false);
                void syncCustomerStatus();
              }}
            />
          ) : (
            <CustomerGateModal
              gateState={customerGate}
              blocking
              onSuccess={() => {
                setCustomerModalOpen(false);
                void syncCustomerStatus();
              }}
            />
          )}
        </div>
        <WelcomeOnboardingModal open={welcomeOpen} onClose={() => setWelcomeOpen(false)} />
      </div>
    );
  }

  return (
    <div className="tg-neon-canvas flex h-screen w-screen flex-col overflow-hidden text-white">
      {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          activeIndex={activeNav}
          focused={sidebarFocused}
          focusIndex={focusedNavIndex}
          focusedKey={focusedKey}
          registerRef={registerRef}
          onSelect={safeSetActiveNav}
          onOpenAI={canAi ? () => setAiOpen(true) : undefined}
          onOpenCustomerModal={() => setCustomerModalOpen(true)}
          customer={cust}
        />

        <main className="relative flex-1 overflow-y-auto overflow-x-hidden scrollbar-hide">
          <div className="relative px-4 pb-28 pt-12 sm:px-6 md:px-10 md:pt-5 md:pb-20 [html[data-tv='1']_&]:pt-5 [html[data-desktop-nav='1']_&]:pt-5">
            {/* === ANA SAYFA === */}
            {activeNav === 0 && (() => {
              const hero = homeRows.find((r) => r.kind === "hero" && r.items.length > 0);
              const rows = homeRows.filter((r) => r.kind === "row");
              const hasAny = homeRows.some((r) => r.items.length > 0);
              return (
                <>
                  {hero && <HeroSlider items={hero.items.map(streamToMedia)} onPlay={playMedia} />}
                  {canPlatformHubs && (
                    <PlatformHubs
                      focusedKey={focusedKey}
                      registerRef={registerRef}
                      onSelectPlatform={handleSelectPlatform}
                    />
                  )}
                  {/* Centered Film / Dizi / Kanal Yapay Zeka Asistanı on Home */}
                  {canAi && (
                    <InlineAIAssistantCard view="home" onNavigate={safeSetActiveNav} customer={cust} />
                  )}
                  <HomeRows rows={rows} focusedKey={focusedKey} registerRef={registerRef} onPlay={playMedia} />
                  {homeLoaded && !hasAny && (
                    <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-12 text-center text-white/60">
                      Ana sayfada gösterilecek içerik yok. Yönetim panelindeki &quot;Ana Sayfa&quot; sekmesinden şerit ekleyebilirsin.
                    </div>
                  )}
                </>
              );
            })()}

            <Suspense fallback={<ViewFallback />}>
              {/* === DİZİLER === */}
              {activeNav === 4 && (
                <SeriesView
                  focusedKey={focusedKey}
                  registerRef={registerRef}
                  onPick={playMedia}
                  streams={streams}
                  getEnrichment={getEnrichment}
                  initialOrigin={platformOrigin}
                  initialSubFilter={platformSubFilter as any}
                />
              )}

              {/* === FİLMLER === */}
              {activeNav === 5 && (
                <MovieView
                  focusedKey={focusedKey}
                  registerRef={registerRef}
                  onPick={playMedia}
                  streams={streams}
                  getEnrichment={getEnrichment}
                />
              )}

              {/* === CANLI TV === */}
              {activeNav === 1 && isCustomerNavAllowed(cust, 1) && (
                <LiveTV
                  focusedKey={focusedKey}
                  registerRef={registerRef}
                  onPick={playMedia}
                  streams={streams}
                  onNavigate={safeSetActiveNav}
                  customer={cust}
                />
              )}

              {activeNav === 2 && isCustomerNavAllowed(cust, 2) && (
                <RadioView focusedKey={focusedKey} registerRef={registerRef} onPick={playMedia} streams={streams} />
              )}

              {activeNav === 3 && isCustomerNavAllowed(cust, 3) && (
                <ScheduleView
                  registerRef={registerRef}
                  focusedKey={focusedKey}
                  onPick={playMedia}
                  streams={streams}
                  customer={cust}
                />
              )}

              {/* === TV PROGRAMLARI === */}
              {activeNav === 6 && isCustomerNavAllowed(cust, 6) && (
                <TVProgramsView focusedKey={focusedKey} registerRef={registerRef} onPick={playMedia} streams={streams} />
              )}

              {/* === BELGESEL === */}
              {activeNav === 10 && isCustomerNavAllowed(cust, 10) && (
                <BelgeselView
                  focusedKey={focusedKey}
                  registerRef={registerRef}
                  onPick={playMedia}
                  streams={streams}
                  getEnrichment={getEnrichment}
                />
              )}

              {/* === EĞİTİM === */}
              {activeNav === 11 && isCustomerNavAllowed(cust, 11) && (
                <EgitimView
                  focusedKey={focusedKey}
                  registerRef={registerRef}
                  onPick={playMedia}
                  streams={streams}
                  getEnrichment={getEnrichment}
                />
              )}

              {/* === TG TV === */}
              {activeNav === 7 && isCustomerNavAllowed(cust, 7) && (
                <TGTVView focusedKey={focusedKey} registerRef={registerRef} onPick={playMedia} />
              )}

              {activeNav === 8 && (
                <SearchView
                  focusedKey={focusedKey}
                  registerRef={registerRef}
                  streams={streams}
                  onPick={playMedia}
                  query={query}
                  setQuery={setQuery}
                  genre={genre}
                  setGenre={setGenre}
                />
              )}

              {activeNav === 9 && <SettingsView registerRef={registerRef} focusedKey={focusedKey} />}
            </Suspense>
          </div>
        </main>
      </div>

      {customerModalOpen && (
        <CustomerGateModal
          gateState={customerGate}
          blocking={false}
          onSuccess={() => {
            setCustomerModalOpen(false);
            void syncCustomerStatus();
          }}
          onClose={() => setCustomerModalOpen(false)}
        />
      )}

      {canAi && (
        <AIAssistant
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          focusedKey={focusedKey}
          registerRef={registerRef}
        />
      )}

      {playing && (
        <Suspense fallback={null}>
          <VideoPlayer
            media={playing}
            playlist={playing.isLive && playing.channelId ? allPlayable : NO_PLAYABLE}
            onAutoNext={setPlaying}
            onClose={() => setPlaying(null)}
          />
        </Suspense>
      )}
      <WelcomeOnboardingModal open={welcomeOpen} onClose={() => setWelcomeOpen(false)} />
    </div>
  );
}
