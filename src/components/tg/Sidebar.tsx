import {
  Sparkles,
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
  navIndex: number;
  iconSrc?: string;
  href?: string;
  /** Slight visual crop-zoom so the glass rounded frame fits snugly with zero outer padding */
  imgScale?: string;
};

const ALL_ITEMS: Item[] = [
  { id: "home", label: "Ana Sayfa", navIndex: 0 },
  { id: "live", label: "Canlı TV", navIndex: 1, iconSrc: "/assets/nav-icons/live.png", imgScale: "scale-[1.12]" },
  { id: "radio", label: "Radyo", navIndex: 2, iconSrc: "/assets/nav-icons/radio.png", imgScale: "scale-[1.12]" },
  { id: "schedule", label: "Yayın Akışı", navIndex: 3, iconSrc: "/assets/nav-icons/schedule.png", imgScale: "scale-[1.12]" },
  { id: "series", label: "Diziler", navIndex: 4, iconSrc: "/assets/nav-icons/series.png", imgScale: "scale-[1.12]" },
  { id: "movies", label: "Filmler", navIndex: 5, iconSrc: "/assets/nav-icons/movies.png", imgScale: "scale-[1.12]" },
  { id: "tvprograms", label: "TV Programları", navIndex: 6, iconSrc: "/assets/nav-icons/tvprograms.png", imgScale: "scale-[1.08]" },
  { id: "belgesel", label: "Belgesel", navIndex: 10, iconSrc: "/assets/nav-icons/belgesel.png", imgScale: "scale-[1.08]" },
  { id: "egitim", label: "Eğitim", navIndex: 11, iconSrc: "/assets/nav-icons/egitim.png", imgScale: "scale-[1.08]" },
  { id: "tgtv", label: "TG TV", navIndex: 7, iconSrc: "/assets/nav-icons/tgtv.png", imgScale: "scale-[1.08]" },
  { id: "search", label: "Ara", navIndex: 8, iconSrc: "/assets/nav-icons/search.png", imgScale: "scale-[1.08]" },
  { id: "settings", label: "Ayarlar", navIndex: 9, iconSrc: "/assets/nav-icons/settings.png", imgScale: "scale-[1.08]" },
];

function NavIconTile({
  item,
  isActive,
  isFocused,
  size = "md",
}: {
  item: Item;
  isActive: boolean;
  isFocused: boolean;
  size?: "md" | "sm";
}) {
  const dim = size === "md" ? "h-9 w-9 rounded-[11px]" : "h-7 w-7 rounded-lg";
  const ring = isFocused
    ? "border-fuchsia-300/90 shadow-[0_0_16px_rgba(192,132,252,0.85)]"
    : isActive
      ? "border-purple-400/80 shadow-[0_0_14px_rgba(168,85,247,0.65)]"
      : "border-purple-500/25 group-hover:border-purple-400/60 group-hover:shadow-[0_0_12px_rgba(168,85,247,0.4)]";

  if (!item.iconSrc) {
    return (
      <span
        className={`relative flex shrink-0 items-center justify-center overflow-hidden border bg-gradient-to-br from-[#2a1252] via-[#160a2e] to-[#0a0414] transition-all duration-200 ${dim} ${ring} ${
          isActive || isFocused ? "scale-105" : "opacity-90 group-hover:scale-105 group-hover:opacity-100"
        }`}
      >
        <Sparkles
          className={`${size === "md" ? "h-4.5 w-4.5" : "h-3.5 w-3.5"} text-fuchsia-300 drop-shadow-[0_0_8px_rgba(217,70,239,0.9)]`}
        />
      </span>
    );
  }

  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden border bg-[#07030c] transition-all duration-200 ${dim} ${ring} ${
        isActive || isFocused
          ? "scale-105 brightness-110"
          : "opacity-85 brightness-95 group-hover:scale-105 group-hover:opacity-100 group-hover:brightness-110"
      }`}
    >
      <img
        src={item.iconSrc}
        alt=""
        aria-hidden="true"
        loading="eager"
        decoding="async"
        className={`h-full w-full object-cover ${item.imgScale || "scale-[1.08]"}`}
      />
    </span>
  );
}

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
      {/* Desktop / TV sidebar — Neon Mor Obsidian Glass */}
      <aside
        data-testid="desktop-tv-sidebar"
        className={`relative z-20 h-screen flex-col justify-between overflow-y-auto overflow-x-hidden scrollbar-hide border-r border-purple-500/25 bg-gradient-to-b from-[#140726]/96 via-[#0c0518]/98 to-[#07020e] py-4 shadow-[8px_0_32px_rgba(88,28,135,0.22)] backdrop-blur-xl transition-all duration-300 ${
          desktopNav ? "flex" : "hidden"
        } ${focused ? "w-60" : "w-[74px]"}`}
      >
        {/* Subtle violet rim shimmer line on right edge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-0 h-full w-px bg-gradient-to-b from-purple-400/50 via-fuchsia-500/20 to-purple-500/35"
        />

        <div className="flex flex-col">
          <div className={`mb-4 ${focused ? "px-4" : "px-2.5"}`}>
            {focused ? (
              <div className="flex items-center gap-2.5 rounded-2xl border border-purple-500/25 bg-purple-950/30 px-2.5 py-2 shadow-[0_0_20px_rgba(147,51,234,0.22)]">
                <img
                  src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
                  alt="TG NexoRA TV Logo"
                  className="h-10 w-10 shrink-0 rounded-xl border border-purple-400/50 object-cover shadow-[0_0_16px_rgba(168,85,247,0.55)]"
                />
                <div className="min-w-0 leading-none">
                  <div className="neon-text truncate text-sm font-black tracking-tight">TG NexoRA TV</div>
                  <div className="mt-1 text-[9px] font-bold tracking-[0.22em] text-purple-300/80">
                    NEON STREAMING
                  </div>
                </div>
              </div>
            ) : (
              <img
                src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
                alt="TG NexoRA TV Logo"
                className="mx-auto h-10 w-10 rounded-xl border border-purple-400/50 object-cover shadow-[0_0_16px_rgba(168,85,247,0.55)]"
              />
            )}
          </div>

          <nav className={`flex flex-col gap-1.5 ${focused ? "px-2.5" : "items-center px-2"}`}>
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
                  className={`group relative flex items-center rounded-2xl border outline-none transition-all duration-200 ${
                    focused ? "w-full gap-3 px-2.5 py-1.5 text-left" : "h-12 w-12 justify-center p-0"
                  } ${
                    isFocused
                      ? "neon-ring scale-[1.03] border-fuchsia-300/70 bg-gradient-to-r from-purple-700/45 to-fuchsia-800/35 text-white"
                      : isActive
                        ? "border-purple-400/55 bg-gradient-to-r from-purple-900/55 via-purple-800/35 to-fuchsia-950/35 text-white font-bold shadow-[0_0_18px_rgba(168,85,247,0.32)]"
                        : "border-transparent text-white/70 hover:border-purple-500/25 hover:bg-purple-950/35 hover:text-white"
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute -left-2 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-gradient-to-b from-fuchsia-400 via-purple-400 to-violet-500 shadow-[0_0_10px_rgba(217,70,239,0.9)]"
                    />
                  )}
                  <NavIconTile item={it} isActive={isActive} isFocused={isFocused} size="md" />
                  {focused && (
                    <span className="truncate text-[13px] font-semibold tracking-wide">{it.label}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {(onOpenAI && canAi || onOpenCustomerModal) && (
          <div className={`mt-3 flex flex-col gap-1.5 border-t border-purple-500/20 pt-3 ${focused ? "px-2.5" : "items-center px-2"}`}>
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
                className={`group flex items-center rounded-xl border border-fuchsia-500/40 bg-gradient-to-r from-purple-900/55 to-fuchsia-900/45 text-white shadow-[0_0_14px_rgba(192,38,211,0.22)] outline-none transition hover:border-fuchsia-400 hover:bg-purple-800/60 ${
                  focused ? "w-full gap-2.5 px-3 py-2 text-left" : "h-10 w-10 justify-center p-0"
                } ${focusedKey === "nav-ai" ? "neon-ring scale-105" : ""}`}
              >
                <Bot className="h-4.5 w-4.5 shrink-0 text-fuchsia-300" />
                {focused && <span className="truncate text-xs font-black uppercase tracking-wider">AI Asistan</span>}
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
                className={`group flex items-center rounded-xl border border-purple-400/20 bg-purple-950/35 text-white/85 outline-none transition hover:border-purple-400/50 hover:bg-purple-900/45 hover:text-white ${
                  focused ? "w-full gap-2.5 px-3 py-2 text-left" : "h-10 w-10 justify-center p-0"
                } ${focusedKey === "nav-membership" ? "neon-ring scale-105" : ""}`}
              >
                <UserCheck className="h-4.5 w-4.5 shrink-0 text-emerald-400" />
                {focused && <span className="truncate text-xs font-bold uppercase tracking-wider">Üyelik</span>}
              </button>
            )}
          </div>
        )}
      </aside>

      {/* Mobile / portrait phone top brand bar (strictly hidden on TV / desktop) */}
      <div
        className={`fixed left-0 right-0 top-0 z-30 items-center justify-between border-b border-purple-500/25 bg-[#0e061b]/92 px-4 py-2 backdrop-blur-xl shadow-[0_4px_20px_rgba(88,28,135,0.22)] ${
          desktopNav ? "hidden" : "flex"
        }`}
      >
        <div className="flex items-center gap-2.5">
          <img
            src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
            alt="TG NexoRA TV Logo"
            className="h-7 w-7 rounded-lg border border-purple-400/50 object-cover shadow-[0_0_12px_rgba(168,85,247,0.5)]"
          />
          <div className="neon-text text-sm font-black tracking-wider">TG NexoRA TV</div>
        </div>
        <div className="flex items-center gap-2">
          {onOpenAI && canAi && (
            <button
              type="button"
              onClick={onOpenAI}
              className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-500/45 bg-fuchsia-600/25 px-2 py-1 text-[10px] font-black text-fuchsia-200"
            >
              <Bot className="h-3.5 w-3.5" /> AI Ara
            </button>
          )}
          {onOpenCustomerModal && (
            <button
              type="button"
              onClick={onOpenCustomerModal}
              aria-label="Üyelik"
              className="inline-flex items-center gap-1 rounded-lg border border-purple-400/30 bg-purple-950/50 px-2 py-1 text-[10px] font-bold text-white/90"
            >
              <UserCheck className="h-3.5 w-3.5 text-emerald-400" /> Üyelik
            </button>
          )}
          <div className="text-[10px] font-semibold uppercase tracking-widest text-purple-300/90">
            {items.find((i) => i.navIndex === activeIndex)?.label ?? ""}
          </div>
        </div>
      </div>

      {/* Mobile / portrait phone bottom navigation (strictly hidden on TV / desktop) */}
      <nav
        data-testid="mobile-bottom-nav"
        className={`fixed bottom-0 left-0 right-0 z-30 items-center gap-1 overflow-x-auto scrollbar-hide border-t border-purple-500/30 bg-[#0d0618]/94 px-2 pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl shadow-[0_-6px_28px_rgba(88,28,135,0.28)] ${
          desktopNav ? "hidden" : "flex"
        }`}
      >
        {items.map((it) => {
          const idx = it.navIndex;
          const isActive = activeIndex === idx;
          const isFocused = focused && focusIndex === idx;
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
              className={`group flex min-w-[54px] shrink-0 flex-col items-center gap-1 rounded-xl border px-1.5 py-1.5 outline-none transition active:scale-95 ${
                isFocused
                  ? "neon-ring scale-105 border-fuchsia-300/70 bg-purple-800/40 text-purple-100"
                  : isActive
                    ? "border-purple-400/45 bg-purple-900/40 text-white shadow-[0_0_12px_rgba(168,85,247,0.3)]"
                    : "border-transparent text-white/65"
              }`}
            >
              <NavIconTile item={it} isActive={isActive} isFocused={isFocused} size="sm" />
              <span className="max-w-[56px] truncate text-[9px] font-semibold leading-none">{it.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
});
