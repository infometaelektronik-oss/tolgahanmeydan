import { useEffect, useState } from "react";
import { Play, RefreshCw, Tv } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import type { CoreEngineStreamRow } from "./types";

export function TvProgramsTab({
  hideUnknown,
  onPlay,
}: {
  hideUnknown: boolean;
  onPlay?: (item: CoreEngineStreamRow) => void;
}) {
  const [items, setItems] = useState<CoreEngineStreamRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminJson<{ ok: boolean; items: CoreEngineStreamRow[]; total: number }>(
        `/api/core-engine/catalog-overview?tab=tv_programs&hideUnknown=${hideUnknown ? "1" : "0"}&limit=80`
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
        <div className="flex items-center gap-2">
          <Tv className="h-4 w-4 text-purple-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">TV Programları</h3>
            <p className="text-xs text-[#8c94b1]">Toplam {total.toLocaleString("tr-TR")} aktif program</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white hover:bg-white/10"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Yenile
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-xs">
          <thead>
            <tr className="border-b border-white/10 text-[11px] text-[#8c94b1]">
              <th className="py-2 pr-3 font-medium">Program</th>
              <th className="py-2 pr-3 font-medium">Yayıncı</th>
              <th className="py-2 pr-3 font-medium">Kaynak</th>
              <th className="py-2 text-right font-medium">Test</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {items.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-[#8c94b1]">
                  {loading ? "Yükleniyor..." : "TV programı bulunamadı."}
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={row.id} className="hover:bg-white/[0.03]">
                  <td className="py-2 pr-3 font-medium text-white max-w-[300px] truncate">{row.title}</td>
                  <td className="py-2 pr-3 text-[#c8cde0]">{row.broadcaster || row.category || "—"}</td>
                  <td className="py-2 pr-3 text-[#8c94b1]">{row.source || "embedded_engine"}</td>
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
