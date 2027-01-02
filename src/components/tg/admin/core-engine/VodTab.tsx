import { useEffect, useState } from "react";
import { Film, Play, RefreshCw, Search, Sparkles } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import type { CoreEngineStreamRow } from "./types";

export function VodTab({
  hideUnknown,
  onPlay,
}: {
  hideUnknown: boolean;
  onPlay?: (item: CoreEngineStreamRow) => void;
}) {
  const [items, setItems] = useState<CoreEngineStreamRow[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        tab: "vod",
        hideUnknown: hideUnknown ? "1" : "0",
        limit: "80",
      });
      if (q.trim()) qs.set("q", q.trim());
      const res = await adminJson<{ ok: boolean; items: CoreEngineStreamRow[]; total: number }>(
        `/api/core-engine/catalog-overview?${qs.toString()}`
      );
      if (res?.ok) {
        setItems(res.items || []);
        setTotal(Number(res.total || 0));
      }
    } finally {
      setLoading(false);
    }
  };

  const runAction = async (endpoint: string, label: string) => {
    setActionMsg(`${label} çalışıyor...`);
    try {
      const res = await adminJson<any>(endpoint, { method: "POST" });
      setActionMsg(res?.ok ? `${label} tamamlandı.` : res?.error || `${label} hatası.`);
      await load();
    } catch (e: any) {
      setActionMsg(e?.message || `${label} hatası`);
    }
  };

  useEffect(() => {
    void load();
  }, [hideUnknown]);

  return (
    <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-purple-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">VOD (Film & Dizi) Yönetimi</h3>
            <p className="text-xs text-[#8c94b1]">Toplam {total.toLocaleString("tr-TR")} aktif VOD içeriği</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8c94b1]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void load()}
              placeholder="Film veya dizi ara..."
              className="w-44 rounded-lg border border-white/10 bg-black/30 py-1.5 pl-8 pr-2.5 text-xs text-white outline-none focus:border-purple-500"
            />
          </div>
          <button
            type="button"
            onClick={() => void runAction("/api/core-engine/vod/upgrade-quality", "Kalite Yükseltme")}
            className="inline-flex items-center gap-1 rounded-lg bg-purple-600/80 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-purple-500"
          >
            <Sparkles className="h-3.5 w-3.5" />
            1080p Yükselt
          </button>
          <button
            type="button"
            onClick={() => void runAction("/api/core-engine/posters/resolve", "Poster Çözümleme")}
            className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white hover:bg-white/10"
          >
            Poster Tamamla
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>
      {actionMsg ? (
        <div className="mb-3 rounded-lg border border-purple-500/20 bg-purple-500/10 px-3 py-1.5 text-xs text-purple-200">
          {actionMsg}
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead>
            <tr className="border-b border-white/10 text-[11px] text-[#8c94b1]">
              <th className="py-2 pr-3 font-medium">Başlık</th>
              <th className="py-2 pr-3 font-medium">Tür</th>
              <th className="py-2 pr-3 font-medium">Kalite</th>
              <th className="py-2 pr-3 font-medium">Platform</th>
              <th className="py-2 text-right font-medium">Test</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {items.map((row) => (
              <tr key={row.id} className="hover:bg-white/[0.03]">
                <td className="py-2 pr-3 font-medium text-white max-w-[280px] truncate">{row.title}</td>
                <td className="py-2 pr-3 text-[#c8cde0]">{row.type === "series" ? "Dizi" : "Film"}</td>
                <td className="py-2 pr-3">
                  <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">
                    {row.quality_tier || row.resolution || "HD"}
                  </span>
                </td>
                <td className="py-2 pr-3 text-[#8c94b1]">{row.platform_brand || row.source || "—"}</td>
                <td className="py-2 text-right">
                  {onPlay && row.stream_url ? (
                    <button
                      type="button"
                      onClick={() => onPlay(row)}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <Play className="h-3 w-3" />
                      Test Et
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
            {!loading && items.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[#8c94b1]">VOD kaydı bulunamadı.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
