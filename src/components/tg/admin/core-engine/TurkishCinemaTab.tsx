import { useEffect, useState } from "react";
import { Play, RefreshCw, Search } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import type { CoreEngineStreamRow } from "./types";

interface CatalogListProps {
  tab: "turkish_cinema" | "foreign_series" | "news" | "tv_programs" | "vod";
  title: string;
  subtitle: string;
  hideUnknown: boolean;
  onPlay?: (item: CoreEngineStreamRow) => void;
}

function CatalogStreamTable({ tab, title, subtitle, hideUnknown, onPlay }: CatalogListProps) {
  const [items, setItems] = useState<CoreEngineStreamRow[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        tab,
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
  }, [tab, hideUnknown]);

  return (
    <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          <p className="text-xs text-[#8c94b1]">
            {subtitle} · Toplam {total.toLocaleString("tr-TR")} kayıt
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8c94b1]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void load()}
              placeholder="Başlık veya kaynak ara..."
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
              <th className="py-2 pr-3 font-medium">Başlık</th>
              <th className="py-2 pr-3 font-medium">Kategori / Platform</th>
              <th className="py-2 pr-3 font-medium">Kalite</th>
              <th className="py-2 pr-3 font-medium">Kaynak</th>
              <th className="py-2 text-right font-medium">Test</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[#8c94b1]">
                  {loading ? "Yükleniyor..." : "Kayıt bulunamadı."}
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={row.id} className="hover:bg-white/[0.03]">
                  <td className="py-2 pr-3 font-medium text-white">
                    <div className="max-w-[280px] truncate">{row.title}</div>
                    {row.release_year || row.season_number ? (
                      <div className="text-[10px] text-[#8c94b1]">
                        {row.release_year ? `${row.release_year}` : ""}
                        {row.season_number ? ` · S${row.season_number}B${row.episode_number || 1}` : ""}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3 text-[#c8cde0]">
                    {row.platform_brand || row.broadcaster || row.category || "—"}
                  </td>
                  <td className="py-2 pr-3">
                    <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">
                      {row.quality_tier || row.resolution || "STD"}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-[#8c94b1]">
                    <span className="max-w-[160px] truncate block">{row.source || "embedded_engine"}</span>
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

export function TurkishCinemaTab({
  hideUnknown,
  onPlay,
}: {
  hideUnknown: boolean;
  onPlay?: (item: CoreEngineStreamRow) => void;
}) {
  return (
    <CatalogStreamTable
      tab="turkish_cinema"
      title="Türk Sineması & Yeşilçam"
      subtitle="Gömülü motordaki aktif yerli ve Yeşilçam filmleri"
      hideUnknown={hideUnknown}
      onPlay={onPlay}
    />
  );
}
