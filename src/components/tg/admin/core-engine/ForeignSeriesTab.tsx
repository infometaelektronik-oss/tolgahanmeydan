import { useEffect, useState } from "react";
import { Play, RefreshCw, Search } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import type { CoreEngineStreamRow } from "./types";

export function ForeignSeriesTab({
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

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        tab: "foreign_series",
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

  useEffect(() => {
    void load();
  }, [hideUnknown]);

  return (
    <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Yabancı Diziler</h3>
          <p className="text-xs text-[#8c94b1]">
            Platform bazlı yabancı dizi bölümleri · Toplam {total.toLocaleString("tr-TR")} kayıt
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8c94b1]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void load()}
              placeholder="Dizi veya platform ara..."
              className="w-52 rounded-lg border border-white/10 bg-black/30 py-1.5 pl-8 pr-2.5 text-xs text-white placeholder-[#8c94b1]/70 outline-none focus:border-purple-500"
            />
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Yenile
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead>
            <tr className="border-b border-white/10 text-[11px] text-[#8c94b1]">
              <th className="py-2 pr-3 font-medium">Dizi / Bölüm</th>
              <th className="py-2 pr-3 font-medium">Platform</th>
              <th className="py-2 pr-3 font-medium">Sezon / Bölüm</th>
              <th className="py-2 pr-3 font-medium">Kalite</th>
              <th className="py-2 text-right font-medium">Test</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[#8c94b1]">
                  {loading ? "Yükleniyor..." : "Yabancı dizi kaydı bulunamadı."}
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={row.id} className="hover:bg-white/[0.03]">
                  <td className="py-2 pr-3 font-medium text-white max-w-[280px] truncate">{row.title}</td>
                  <td className="py-2 pr-3 text-[#c8cde0]">{row.platform_brand || row.category || "—"}</td>
                  <td className="py-2 pr-3 text-[#8c94b1]">
                    {row.season_number ? `S${row.season_number}B${row.episode_number || 1}` : "—"}
                  </td>
                  <td className="py-2 pr-3">
                    <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">
                      {row.quality_tier || "HD"}
                    </span>
                  </td>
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
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
