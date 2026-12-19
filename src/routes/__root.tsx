import type { ErrorComponentProps } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
} from "@tanstack/react-router";
import { useEffect } from "react";

// Tipografi: Orbitron (sci-fi başlık), Bebas Neue (sinema), Audiowide (retro)
import "@fontsource/orbitron/500.css";
import "@fontsource/orbitron/700.css";
import "@fontsource/orbitron/900.css";
import "@fontsource/bebas-neue/400.css";
import "@fontsource/audiowide/400.css";

import { reportLovableError } from "../lib/lovable-error-reporting";
import { OfflineIndicator } from "../components/tg/OfflineIndicator";
import { detectRuntimePlatform, isAndroidApkRuntime } from "../lib/platform.client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#050508] px-4 text-slate-100">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-white" style={{ fontFamily: "Orbitron, sans-serif" }}>404</h1>
        <h2 className="mt-4 text-xl font-semibold text-white">Sayfa bulunamadı</h2>
        <p className="mt-2 text-sm text-slate-400">
          Aradığınız adres mevcut değil veya taşınmış olabilir. Aşağıdaki bağlantılardan devam edebilirsiniz.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-violet-500"
          >
            Ana Sayfa (Üye Girişi)
          </Link>
          <Link
            to="/indir"
            className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-[#0B1120] px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:border-slate-500"
          >
            Platform İndirmeleri (/indir)
          </Link>
          <Link
            to="/admin"
            className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-[#0B1120] px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:border-slate-500"
          >
            Yönetim Konsolu (/admin)
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#050508] px-4 text-slate-100">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-white">
          Sayfa yüklenirken bir hata oluştu
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Beklenmeyen bir sorun oluştu. Sayfayı yenilemeyi deneyebilir veya ana sayfaya dönebilirsiniz.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-violet-500"
          >
            Tekrar Dene
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-[#0B1120] px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-slate-500"
          >
            Ana Sayfaya Dön
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "TG NexoRA TV" },
      { name: "description", content: "TG NexoRA TV: Canlı TV, Radyo, Diziler, Filmler ve 7/24 otonom yayın platformu." },
      { property: "og:title", content: "TG NexoRA TV" },
      { property: "og:description", content: "TG NexoRA TV: Canlı TV, Radyo, Diziler, Filmler ve 7/24 otonom yayın platformu." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "TG NexoRA TV" },
      { name: "twitter:description", content: "TG NexoRA TV: Canlı TV, Radyo, Diziler, Filmler ve 7/24 otonom yayın platformu." },
      { property: "og:image", content: "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png" },
      { name: "twitter:image", content: "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png" },
    ],
  }),
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    const platform = detectRuntimePlatform();
    document.documentElement.dataset.platform = platform.id;
    if (platform.isTV) {
      document.documentElement.dataset.tv = "1";
    }
    if (isAndroidApkRuntime()) {
      document.documentElement.dataset.androidApk = "1";
    }

    // Register Samsung Tizen TV remote keys safely when running inside Tizen WebEngine
    try {
      const w = window as unknown as {
        tizen?: { tvinputdevice?: { registerKeyBatch?: (keys: string[]) => void } };
      };
      w.tizen?.tvinputdevice?.registerKeyBatch?.([
        "MediaPlayPause",
        "MediaPlay",
        "MediaPause",
        "MediaStop",
        "MediaFastForward",
        "MediaRewind",
      ]);
    } catch {
      // ignore outside Tizen
    }

    // Auto-cleanup legacy cache from localStorage and migrate to tg_nexora_tv_db
    try {
      const legacyStr = localStorage.getItem("tg_dizi_db");
      if (legacyStr) {
        if (!localStorage.getItem("tg_nexora_tv_db")) {
          const parsedLegacy = JSON.parse(legacyStr);
          if (parsedLegacy.user_streams) delete parsedLegacy.user_streams;
          localStorage.setItem("tg_nexora_tv_db", JSON.stringify(parsedLegacy));
        }
        localStorage.removeItem("tg_dizi_db");
      }
      const dbStr = localStorage.getItem("tg_nexora_tv_db");
      if (dbStr) {
        const parsed = JSON.parse(dbStr);
        if (parsed.user_streams) {
          delete parsed.user_streams;
          localStorage.setItem("tg_nexora_tv_db", JSON.stringify(parsed));
          window.dispatchEvent(new CustomEvent("tg-db-synced"));
        }
      }
    } catch {
      // ignore
    }

    // D-Pad + Samsung Tizen (10009) / LG webOS (461) Return key handler
    const onKey = (e: KeyboardEvent) => {
      if (e.keyCode === 10009 || e.keyCode === 461 || e.key === "XF86Back") {
        e.preventDefault();
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        return;
      }
      const nav = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
      if (nav.includes(e.key)) {
        const t = e.target as HTMLElement | null;
        if (!t || (t.tagName !== "INPUT" && t.tagName !== "TEXTAREA" && t.tagName !== "SELECT")) e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey, { passive: false });
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <OfflineIndicator />
    </QueryClientProvider>
  );
}
