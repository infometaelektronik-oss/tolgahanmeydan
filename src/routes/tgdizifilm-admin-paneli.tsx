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
    <div className="nexora-admin-shell min-h-screen w-full overflow-x-hidden">
      <Suspense
        fallback={
          <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#090b14] text-sm text-[#8c94b1]">
            <div className="flex h-[38px] w-[38px] items-center justify-center rounded-[12px] bg-[linear-gradient(135deg,#a06bff,#5634bc)] font-space text-[24px] font-bold text-white shadow-[0_8px_25px_#7447d94d]">
              N
            </div>
            <span>TG NEXORA yönetim konsolu yükleniyor…</span>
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
