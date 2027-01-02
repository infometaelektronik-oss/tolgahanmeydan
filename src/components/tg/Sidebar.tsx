import {
  Sparkles,
  Tv2,
  RadioTower,
  Clock4,
  Clapperboard,
  Film,
  Zap,
  Compass,
  Sliders,
  MonitorPlay,
  Globe2,
  GraduationCap,
  Bot,
  UserCheck,
} from "lucide-react";
import { forwardRef, useEffect, useMemo, useState } from "react";
import {
  hasCustomerFeature,
  isCustomerNavAllowed,
  type CustomerEntitlement,
} from "@/lib/customer-session.client";

type Item = {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconSrc: string;
  navIndex: number;
  href?: string;
  neonColor: string;
};

const ALL_ITEMS: Item[] = [
  { id: "home", label: "Ana Sayfa", icon: Sparkles, iconSrc: "/assets/menu-icons/home.png", navIndex: 0, neonColor: "text-purple-400 group-hover:text-purple-300 drop-shadow-[0_0_8px_rgba(168,85,247,0.8)]" },
  { id: "live", label: "Canlı TV", icon: Tv2, iconSrc: "/assets/menu-icons/live.png", navIndex: 1, neonColor: "text-rose-400 group-hover:text-rose-300 drop-shadow-[0_0_8px_rgba(244,63,94,0.8)]" },
  { id: "radio", label: "Radyo", icon: RadioTower, iconSrc: "/assets/menu-icons/radio.png", navIndex: 2, neonColor: "text-amber-400 group-hover:text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.8)]" },
  { id: "schedule", label: "Yayın Akışı", icon: Clock4, iconSrc: "/assets/menu-icons/schedule.png", navIndex: 3, neonColor: "text-cyan-400 group-hover:text-cyan-300 drop-shadow-[0_0_8px_rgba(34,211,238,0.8)]" },
  { id: "series", label: "Diziler", icon: Clapperboard, iconSrc: "/assets/menu-icons/series.png", navIndex: 4, neonColor: "text-blue-400 group-hover:text-blue-300 drop-shadow-[0_0_8px_rgba(96,165,250,0.8)]" },
  { id: "movies", label: "Filmler", icon: Film, iconSrc: "/assets/menu-icons/movies.png", navIndex: 5, neonColor: "text-amber-500 group-hover:text-amber-400 drop-shadow-[0_0_8px_rgba(245,158,11,0.8)]" },
  { id: "tvprograms", label: "TV Programları", icon: MonitorPlay, iconSrc: "/assets/menu-icons/tvprograms.png", navIndex: 6, neonColor: "text-emerald-400 group-hover:text-emerald-300 drop-shadow-[0_0_8px_rgba(16,185,129,0.8)]" },
  { id: "belgesel", label: "Belgesel", icon: Globe2, iconSrc: "/assets/menu-icons/belgesel.png", navIndex: 10, neonColor: "text-teal-400 group-hover:text-teal-300 drop-shadow-[0_0_8px_rgba(20,184,166,0.8)]" },
  { id: "egitim", label: "Eğitim", icon: GraduationCap, iconSrc: "/assets/menu-icons/egitim.png", navIndex: 11, neonColor: "text-cyan-400 group-hover:text-cyan-300 drop-shadow-[0_0_8px_rgba(34,211,238,0.8)]" },
  { id: "tgtv", label: "TG TV", icon: Zap, iconSrc: "/assets/menu-icons/tgtv.png", navIndex: 7, neonColor: "text-fuchsia-400 group-hover:text-fuchsia-300 drop-shadow-[0_0_12px_rgba(217,70,239,0.9)]" },
  { id: "search", label: "Ara", icon: Compass, iconSrc: "/assets/menu-icons/search.png", navIndex: 8, neonColor: "text-emerald-400 group-hover:text-emerald-300 drop-shadow-[0_0_8px_rgba(52,211,153,0.8)]" },
  { id: "settings", label: "Ayarlar", icon: Sliders, iconSrc: "/assets/menu-icons/settings.png", navIndex: 9, neonColor: "text-indigo-400 group-hover:text-indigo-300 drop-shadow-[0_0_8px_rgba(129,140,248,0.8)]" },
];

type Props = {
  activeIndex: number;
  focused: boolean;
  focusIndex: number;
  focusedKey?: string;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onSelect: (idx: number) => void;
  onOpenAI?: () => void;
  onOpenCustomerModal?: () => void;
  isAdmin?: boolean;
  customer?: CustomerEntitlement | null;
};

export const Sidebar = forwardRef<HTMLElement, Props>(function Sidebar(
  { activeIndex, focused, focusIndex, focusedKey, registerRef, onSelect, onOpenAI, onOpenCustomerModal, isAdmin = false, customer },
  _ref,
) {
  void isAdmin;
  const items = useMemo(
    () => ALL_ITEMS.filter((it) => isCustomerNavAllowed(customer, it.navIndex)),
    [customer],
  );
  const canAi = !customer || hasCustomerFeature(customer, "ai-assistant");
  const [desktopNav, setDesktopNav] = useState(true);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const coarse = window.matchMedia("(pointer: coarse)");
    const sync = () => {
      const isTvAttr = document.documentElement.dataset.tv === "1";
      const isLandscapeWide = window.innerWidth > window.innerHeight && window.innerWidth >= 540;
      const ua = navigator.userAgent;
      const isTvUa =
        /AndroidTV|GoogleTV|BRAVIA|Aftb|AFT[A-Z0-9]|SmartTV|CrKey|SMART-TV|Tizen|Web0S|WebOS|HbbTV|NetCast|Viera|PhilipsTV|Mi ?Box|MiTV|Nvidia Shield|Fire ?TV|Hisense|TCL/i.test(
          ua,
        ) || (/Android/i.test(ua) && !coarse.matches && isLandscapeWide);
      const isDesk = media.matches || isTvAttr || isTvUa || (!coarse.matches && isLandscapeWide);
      document.documentElement.dataset.desktopNav = isDesk ? "1" : "0";
      setDesktopNav(isDesk);
    };
    sync();
    media.addEventListener("change", sync);
    coarse.addEventListener("change", sync);
    window.addEventListener("resize", sync);
    return () => {
      media.removeEventListener("change", sync);
      coarse.removeEventListener("change", sync);
      window.removeEventListener("resize", sync);
    };
  }, []);

  return (
    <>
      {/* Desktop / TV sidebar */}
      <aside
        data-testid="desktop-tv-sidebar"
        className={`relative z-20 h-screen flex-col justify-between border-r border-white/5 bg-[#0a0a0a] py-6 transition-all duration-300 ${
          desktopNav ? "flex" : "hidden"
        } w-72 shrink-0`}
      >
        <div>
          <div className="mb-7 px-5">
            <div className="flex items-center gap-3">
              <img
                src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
                alt="TG NexoRA TV Logo"
                className="h-12 w-12 shrink-0 rounded-xl border border-purple-500/40 object-cover shadow-[0_0_18px_rgba(168,85,247,0.55)]"
              />
              <div className="leading-none">
                <div className="neon-text text-lg font-black tracking-tight">TG NexoRA TV</div>
                <div className="mt-1 text-[10px] font-semibold tracking-[0.22em] text-purple-300/80">
                  STREAMING TV
                </div>
              </div>
            </div>
          </div>

          <nav className="flex flex-col gap-2 px-3">
            {items.map((it) => {
              const idx = it.navIndex;
              const isFocused = focused && focusIndex === idx;
              const isActive = activeIndex === idx;
              return (
                <button
                  key={it.id}
                  aria-label={it.label}
                  title={it.label}
                  ref={(el) => {
                    if (desktopNav) registerRef(`nav-${idx}`, el);
                  }}
                  data-focus-key={`nav-${idx}`}
                  tabIndex={-1}
                  onClick={() => {
                    if (it.href) window.location.assign(it.href);
                    else onSelect(idx);
                  }}
                  className={`group flex items-center gap-3 rounded-full px-3.5 py-2.5 text-left outline-none transition-all duration-200 ${
                    isFocused
                      ? "scale-[1.03] border border-purple-400/90 bg-gradient-to-r from-[#1d0b36] via-[#2b1050] to-[#1a0a2e] text-white shadow-[0_0_24px_rgba(168,85,247,0.65),inset_0_0_14px_rgba(192,132,252,0.28)]"
                      : isActive
                        ? "border border-purple-400/75 bg-gradient-to-r from-[#180a2d] via-[#240e44] to-[#140824] text-white font-bold shadow-[0_0_18px_rgba(168,85,247,0.48),inset_0_0_12px_rgba(168,85,247,0.2)]"
                        : "border border-transparent text-white/60 hover:border-purple-500/30 hover:bg-purple-950/25 hover:text-white"
                  }`}
                >
                  <img
                    src={it.iconSrc}
                    alt={it.label}
                    draggable={false}
                    className={`h-11 w-11 shrink-0 object-contain transition-transform duration-200 group-hover:scale-105 ${
                      isActive || isFocused
                        ? "opacity-100 drop-shadow-[0_0_12px_rgba(192,132,252,0.95)]"
                        : "opacity-90 group-hover:opacity-100"
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className={`h-6 w-px shrink-0 ${
                      isActive || isFocused ? "bg-purple-300/75" : "bg-white/25"
                    }`}
                  />
                  <span className="truncate text-[17px] font-semibold tracking-wide">{it.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {(onOpenAI && canAi || onOpenCustomerModal) && (
          <div className="flex flex-col gap-2 px-3 pt-2">
            {onOpenAI && canAi && (
              <button
                type="button"
                ref={(el) => {
                  if (desktopNav) registerRef("nav-ai", el);
                }}
                data-focus-key="nav-ai"
                tabIndex={-1}
                onClick={onOpenAI}
                title="AI Film / Dizi / Kanal Asistanı"
                className={`group flex w-full items-center gap-3 rounded-xl border border-fuchsia-500/35 bg-gradient-to-r from-purple-900/50 to-fuchsia-900/40 px-3.5 py-2.5 text-left text-white outline-none transition hover:border-fuchsia-400 hover:bg-purple-800/50 ${
                  focusedKey === "nav-ai" ? "neon-ring scale-105" : ""
                }`}
              >
                <Bot className="h-5 w-5 shrink-0 text-fuchsia-300" />
                <span className="truncate text-xs font-black uppercase tracking-wider">AI Asistan</span>
              </button>
            )}
            {onOpenCustomerModal && (
              <button
                type="button"
                ref={(el) => {
                  if (desktopNav) registerRef("nav-membership", el);
                }}
                data-focus-key="nav-membership"
                tabIndex={-1}
                onClick={onOpenCustomerModal}
                title="Üyelik Bilgileri"
                className={`group flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-left text-white/80 outline-none transition hover:border-purple-400/50 hover:bg-white/10 hover:text-white ${
                  focusedKey === "nav-membership" ? "neon-ring scale-105" : ""
                }`}
              >
                <UserCheck className="h-5 w-5 shrink-0 text-emerald-400" />
                <span className="truncate text-xs font-bold uppercase tracking-wider">Üyelik</span>
              </button>
            )}
          </div>
        )}
      </aside>

      {/* Mobile / portrait phone top brand bar (strictly hidden on TV / desktop) */}
      <div
        className={`fixed left-0 right-0 top-0 z-30 items-center justify-between border-b border-white/5 bg-black/90 px-4 py-2 ${
          desktopNav ? "hidden" : "flex"
        }`}
      >
        <div className="flex items-center gap-2.5">
          <img
            src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
            alt="TG NexoRA TV Logo"
            className="h-8 w-8 rounded-lg border border-purple-500/40 object-cover"
          />
          <div className="neon-text text-sm font-black tracking-wider">TG NexoRA TV</div>
        </div>
        <div className="flex items-center gap-2">
          {onOpenAI && canAi && (
            <button
              type="button"
              onClick={onOpenAI}
              className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-500/40 bg-fuchsia-600/20 px-2 py-1 text-[10px] font-black text-fuchsia-200"
            >
              <Bot className="h-3.5 w-3.5" /> AI Ara
            </button>
          )}
          {onOpenCustomerModal && (
            <button
              type="button"
              onClick={onOpenCustomerModal}
              aria-label="Üyelik"
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-[10px] font-bold text-white/90"
            >
              <UserCheck className="h-3.5 w-3.5 text-emerald-400" /> Üyelik
            </button>
          )}
          <div className="text-[10px] font-semibold uppercase tracking-widest text-purple-300/80">
            {items.find((i) => i.navIndex === activeIndex)?.label ?? ""}
          </div>
        </div>
      </div>

      {/* Mobile / portrait phone bottom navigation (strictly hidden on TV / desktop) */}
      <nav
        data-testid="mobile-bottom-nav"
        className={`fixed bottom-0 left-0 right-0 z-30 items-center gap-1 overflow-x-auto scrollbar-hide border-t border-white/10 bg-black/90 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl ${
          desktopNav ? "hidden" : "flex"
        }`}
      >
        {items.map((it) => {
          const idx = it.navIndex;
          const isActive = activeIndex === idx;
          return (
            <button
              key={it.id}
              ref={(el) => {
                if (!desktopNav) registerRef(`nav-${idx}`, el);
              }}
              data-focus-key={`nav-${idx}`}
              tabIndex={-1}
              onClick={() => {
                if (it.href) window.location.assign(it.href);
                else onSelect(idx);
              }}
              className={`flex min-w-[48px] flex-col items-center gap-0.5 rounded-xl px-2 py-2 outline-none transition active:scale-95 ${
                focused && focusIndex === idx
                  ? "neon-ring scale-105 text-purple-200"
                  : isActive
                  ? "text-purple-300"
                  : "text-white/60"
              }`}
            >
              <img
                src={it.iconSrc}
                alt={it.label}
                draggable={false}
                className={`h-8 w-8 object-contain ${isActive ? "opacity-100 drop-shadow-[0_0_8px_rgba(192,132,252,0.85)]" : "opacity-80"}`}
              />
              <span className="text-[10px] font-semibold">{it.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
});

