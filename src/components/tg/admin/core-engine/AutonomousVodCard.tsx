import { useState } from "react";
import { Film, PlayCircle } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

export function AutonomousVodCard({
  vodOverview,
  onDone,
}: {
  vodOverview?: Record<string, any>;
  onDone?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const runVodCrawl = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await adminJson<any>("/api/core-engine/vod/crawl", { method: "POST" });
      setMsg(res?.ok ? "Otonom VOD tarama döngüsü tamamlandı." : res?.error || "VOD tarama hatası.");
      onDone?.();
    } catch (e: any) {
      setMsg(e?.message || "VOD tarama hatası");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-purple-400" />
          <h3 className="text-sm font-semibold text-white">Otonom VOD Motoru</h3>
        </div>
        <button
          type="button"
          onClick={() => void runVodCrawl()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
        >
          <PlayCircle className="h-3.5 w-3.5" />
          {busy ? "Taranıyor..." : "VOD Tarama Başlat"}
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg bg-black/25 p-2.5">
          <div className="text-[11px] text-[#8c94b1]">Toplam Film</div>
          <div className="text-base font-bold text-white">{Number(vodOverview?.totalMovies || 0).toLocaleString("tr-TR")}</div>
        </div>
        <div className="rounded-lg bg-black/25 p-2.5">
          <div className="text-[11px] text-[#8c94b1]">Toplam Dizi</div>
          <div className="text-base font-bold text-white">{Number(vodOverview?.totalSeries || 0).toLocaleString("tr-TR")}</div>
        </div>
        <div className="rounded-lg bg-black/25 p-2.5">
          <div className="text-[11px] text-[#8c94b1]">Yeşilçam</div>
          <div className="text-base font-bold text-purple-300">{Number(vodOverview?.totalYesilcam || 0).toLocaleString("tr-TR")}</div>
        </div>
        <div className="rounded-lg bg-black/25 p-2.5">
          <div className="text-[11px] text-[#8c94b1]">Türk Sineması</div>
          <div className="text-base font-bold text-emerald-300">{Number(vodOverview?.totalTurkSinema || 0).toLocaleString("tr-TR")}</div>
        </div>
      </div>

      {msg ? <div className="mt-2.5 text-xs text-emerald-300">{msg}</div> : null}
    </div>
  );
}
