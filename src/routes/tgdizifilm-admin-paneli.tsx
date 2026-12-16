import { createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import type { Media } from "@/components/tg/data";
import { useUserStreams } from "@/lib/stream-client";
import { getAdminToken, subscribeAdminSession } from "@/lib/admin-session.client";

const LazyAdminSources = lazy(() =>
  import("@/components/tg/AdminSources").then((m) => ({ default: m.AdminSources }))
);
const LazyVideoPlayer = lazy(() =>
  import("@/components/tg/VideoPlayer").then((m) => ({ default: m.VideoPlayer }))
);
const LazySystemStatusBadge = lazy(() =>
  import("@/components/tg/SystemStatusBadge").then((m) => ({ default: m.SystemStatusBadge }))
);

export const Route = createFileRoute("/tgdizifilm-admin-paneli")({
  head: () => ({
    meta: [
      { title: "Yönetim Studio · TG NexoRA TV" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminPanelPage,
});

export function AdminPanelPage() {
  const [hasSession, setHasSession] = useState<boolean>(() => Boolean(getAdminToken()));
  const { streams, refresh, loadMore, hasMore, loadingMore, totalCount } = useUserStreams();
  const [playing, setPlaying] = useState<Media | null>(null);
  const refsMap = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    return subscribeAdminSession(() => {
      const active = Boolean(getAdminToken());
      setHasSession(active);
      if (active) refresh();
    });
  }, [refresh]);

  const registerRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) refsMap.current.set(key, el);
    else refsMap.current.delete(key);
  }, []);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#0B1120] text-slate-100">
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[#0B1120] text-sm text-slate-400">
            Yönetim konsolu yükleniyor…
          </div>
        }
      >
        <LazyAdminSources
          focusedKey={null}
          registerRef={registerRef}
          onPick={setPlaying}
          streams={streams}
          onChanged={refresh}
          onLoadMore={loadMore}
          hasMore={hasMore}
          loadingMore={loadingMore}
          totalCount={totalCount}
          statusSlot={
            hasSession ? (
              <Suspense fallback={null}>
                <LazySystemStatusBadge />
              </Suspense>
            ) : null
          }
        />
      </Suspense>

      {playing && (
        <Suspense fallback={null}>
          <LazyVideoPlayer
            media={playing}
            playlist={[playing]}
            onAutoNext={setPlaying}
            onClose={() => setPlaying(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
