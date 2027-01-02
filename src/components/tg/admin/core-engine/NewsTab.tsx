import { useEffect, useState } from "react";
import { Newspaper, Play, RefreshCw } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import type { CoreEngineStreamRow } from "./types";

export function NewsTab({
  hideUnknown,
  onPlay,
}: {
  hideUnknown: boolean;
  onPlay?: (item: CoreEngineStreamRow) => void;
}) {
  const [items, setItems] = useState<CoreEngineStreamRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [crawling, setCrawling] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminJson<{ ok: boolean; items: CoreEngineStreamRow[]; total: number }>(
        `/api/core-engine/catalog-overview?tab=news&hideUnknown=${hideUnknown ? "1" : "0"}&limit=80`
      );
      if (res?.ok) {
        setItems(res.items || []);
        setTotal(Number(res.total || 0));
      }
    } finally {
      setLoading(false);
    }
  };

  const runNewsCrawl = async () => {
    setCrawling(true);
    setMsg(null);
    try {
      const res = await adminJson<any>("/api/core-engine/news/crawl", { method: "POST" });
      setMsg(res?.ok ? "Haber bot taraması tamamlandı." : res?.error || "Tarama başarısız.");
      await load();
    } catch (e: any) {
      setMsg(e?.message || "Tarama hatası");
    } finally {
      setCrawling(false);
    }
  };

  useEffect(() => {
    void load();
  }, [hideUnknown]);

  return (
    <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Newspaper className="h-4 w-4 text-purple-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">Haber Yayınları & Bültenler</h3>
            <p className="text-xs text-[#8c94b1]">Toplam {total.toLocaleString("tr-TR")} aktif haber akışı</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void runNewsCrawl()}
            disabled={crawling}
            className="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
          >
            {crawling ? "Taranıyor..." : "Haber Botu Çalıştır"}
          </button>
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
      </div>
      {msg ? <div className="mb-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200">{msg}</div> : null}

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-black/25 p-2.5">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-white">{row.title}</div>
              <div className="truncate text-[11px] text-[#8c94b1]">
                {row.broadcaster || row.category || "Haber"} · {row.source || "embedded_engine"}
              </div>
            </div>
            {onPlay && row.stream_url ? (
              <button
                type="button"
                onClick={() => onPlay(row)}
                className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-1.5 text-emerald-300 hover:bg-emerald-500/20"
                title="Yayın Testi"
              >
                <Play className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ))}
        {!loading && items.length === 0 ? (
          <div className="col-span-full py-6 text-center text-xs text-[#8c94b1]">Haber akışı bulunamadı.</div>
        ) : null}
      </div>
    </div>
  );
}
