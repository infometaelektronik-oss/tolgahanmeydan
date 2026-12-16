import { useEffect, useState } from "react";
import { detectRuntimePlatform } from "@/lib/platform.client";

type Props = {
  onDone: () => void;
};

export function SplashScreen({ onDone }: Props) {
  const [fading, setFading] = useState(false);
  const [platformLabel] = useState(() => detectRuntimePlatform().label);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFading(true), 650);
    const doneTimer = setTimeout(() => onDone(), 950);

    const dismiss = () => onDone();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape" || e.key === " ") {
        dismiss();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
      window.removeEventListener("keydown", onKey);
    };
  }, [onDone]);

  return (
    <div
      onClick={onDone}
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[#040407] px-6 text-center transition-opacity duration-300 select-none ${
        fading ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      <div className="flex flex-col items-center">
        <div className="relative flex h-28 w-28 items-center justify-center rounded-3xl border border-purple-500/40 bg-black p-2 shadow-[0_0_40px_rgba(168,85,247,0.35)] sm:h-32 sm:w-32">
          <img
            src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
            alt="TG NexoRA TV"
            className="h-full w-full rounded-2xl object-contain"
          />
        </div>
        <h1 className="neon-text mt-6 text-3xl font-black tracking-[0.22em] sm:text-4xl">
          TG NexoRA TV
        </h1>
        <p className="mt-2 text-xs font-semibold uppercase tracking-[0.28em] text-purple-300/75">
          Multi-Platform Streaming OS · {platformLabel}
        </p>

        <div className="mt-6 h-1 w-48 overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-full origin-left animate-[pulse_1s_ease-in-out_infinite] bg-gradient-to-r from-purple-500 via-fuchsia-400 to-cyan-400" />
        </div>
      </div>
    </div>
  );
}
