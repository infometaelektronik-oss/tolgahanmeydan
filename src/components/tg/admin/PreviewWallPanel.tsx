import { useEffect, useRef, useState } from "react";
import { Check, Grid2X2, Grid3X3, Loader2, RefreshCw, X } from "lucide-react";
import Hls from "hls.js";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";

type PreviewItem = {
  id: string;
  title: string;
  category?: string;
  sourceUrl?: string;
  source_url?: string;
  quality_label?: string | null;
  bitrate_kbps?: number | null;
  fps?: number | null;
  backup_count?: number;
  backupUrls?: string[];
};

function MiniPlayer({ url }: { url: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || !url) {
      setError(true);
      return;
    }
    setError(false);
    const proxied = `/api/public/stream-proxy?url=${encodeURIComponent(url)}`;
    let hls: Hls | null = null;
    const isHls = /\.m3u8(\?|$)/i.test(url);
    if (isHls && Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 6, enableWorker: true });
      hls.loadSource(proxied);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_e, d) => {
        if (d.fatal) setError(true);
      });
    } else {
      video.src = proxied;
    }
    video.muted = true;
    video.play().catch(() => undefined);
    return () => {
      hls?.destroy();
      video.removeAttribute("src");
    };
  }, [url]);

  if (error) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-red-950/40 text-xs text-red-300">
        Yayın açılmadı
      </div>
    );
  }
  return <video ref={ref} className="h-full w-full bg-black object-cover" muted playsInline />;
}

export function PreviewWallPanel({ onChanged }: { onChanged?: () => void }) {
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cols, setCols] = useState(3);
  const [onlyQuarantine, setOnlyQuarantine] = useState(true);

  const refresh = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const json = await adminJson<{ items?: PreviewItem[] }>("/api/admin/streams/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: onlyQuarantine ? "quarantine" : "all",
          limit: cols * cols,
          offset: 0,
        }),
      });
      setItems(Array.isArray(json?.items) ? json.items : []);
    } catch (e: any) {
      setErrorMsg(e?.message || "Çoklu izleme listesi alınamadı.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cols, onlyQuarantine]);

  const decide = async (id: string, action: "approve" | "reject") => {
    const prev = items;
    setItems((cur) => cur.filter((i) => i.id !== id));
    setErrorMsg(null);
    try {
      await adminJson("/api/admin/streams/bulk-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: [id],
          patch: {
            isActive: action === "approve",
          },
        }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new CustomEvent("tg-db-synced"));
      onChanged?.();
    } catch (e: any) {
      setItems(prev);
      setErrorMsg(e?.message || "İşlem uygulanamadı.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#121629] p-4">
        <div>
          <h3 className="text-base font-semibold text-white">Çoklu İzleme Duvarı</h3>
          <p className="text-xs text-[#8c94b1]">
            Yayınları aynı anda sessizce izleyip tek tıkla onayla ya da ele. Onaylananlar anında yayına girer.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setOnlyQuarantine((v) => !v)}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              onlyQuarantine
                ? "border-[#f2b85c]/50 bg-[#f2b85c]/15 text-[#f4c477]"
                : "border-white/10 bg-[#171c32] text-[#cbd0e7]"
            }`}
          >
            {onlyQuarantine ? "Bekleyenler" : "Tümü"}
          </button>
          <button onClick={() => setCols(2)} className={`rounded-xl border p-2 transition ${cols === 2 ? "border-[#9565ff]/60 bg-[#7049d7]/25 text-white" : "border-white/10 bg-[#171c32] text-[#8c94b1]"}`}>
            <Grid2X2 className="h-4 w-4" />
          </button>
          <button onClick={() => setCols(3)} className={`rounded-xl border p-2 transition ${cols === 3 ? "border-[#9565ff]/60 bg-[#7049d7]/25 text-white" : "border-white/10 bg-[#171c32] text-[#8c94b1]"}`}>
            <Grid3X3 className="h-4 w-4" />
          </button>
          <button onClick={refresh} className="rounded-xl border border-white/10 bg-[#171c32] p-2 text-[#cbd0e7] hover:border-white/25 hover:text-white">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between rounded-xl border border-red-800/70 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
          <span>{errorMsg}</span>
          <button type="button" onClick={refresh} className="rounded bg-red-700 px-2.5 py-1 text-[11px] font-semibold text-white">
            Tekrar Dene
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-[#8c94b1]">
          <Loader2 className="h-4 w-4 animate-spin text-[#b89aff]" /> Yükleniyor…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#121629] p-10 text-center text-[#8c94b1]">
          Şu an izlenecek yayın yok.
        </div>
      ) : (
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
          {items.map((item) => {
            const url = item.sourceUrl || item.source_url || "";
            const backupCount = item.backup_count ?? (Array.isArray(item.backupUrls) ? item.backupUrls.length : 0);
            return (
              <div key={item.id} className="overflow-hidden rounded-2xl border border-white/10 bg-[#121629]">
                <div className="aspect-video bg-black">
                  <MiniPlayer url={url} />
                </div>
                <div className="space-y-2 p-3">
                  <div className="truncate text-sm font-bold">{item.title}</div>
                  <div className="flex flex-wrap gap-1 text-[10px] text-white/50">
                    {item.category && <span className="rounded bg-white/5 px-1.5 py-0.5">{item.category}</span>}
                    {item.quality_label && <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-200">{item.quality_label}</span>}
                    {item.bitrate_kbps ? <span>{item.bitrate_kbps} kbps</span> : null}
                    {item.fps ? <span>{item.fps} fps</span> : null}
                    {backupCount > 0 && <span className="text-[#c8b2ff]">+{backupCount} yedek</span>}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => decide(item.id, "approve")}
                      className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-400 py-2 text-xs font-black text-black"
                    >
                      <Check className="h-3.5 w-3.5" /> Onayla
                    </button>
                    <button
                      onClick={() => decide(item.id, "reject")}
                      className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-red-500/80 py-2 text-xs font-black"
                    >
                      <X className="h-3.5 w-3.5" /> Ele
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
