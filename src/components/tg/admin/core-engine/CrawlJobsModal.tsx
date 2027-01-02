import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { formatShortDate } from "./types";

export function CrawlJobsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [items, setItems] = useState<any[]>([]);
  const [counts, setCounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminJson<any>("/api/core-engine/catalog-overview?tab=jobs&limit=80");
      if (res?.ok) {
        setItems(res.items || []);
        setCounts(res.counts || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-white/10 bg-[#121629] p-5 text-white shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold">Tarama Kuyruğu (Crawl Jobs)</h3>
            <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-[#8c94b1]">
              {counts.map((c: any) => (
                <span key={c.status} className="rounded bg-white/5 px-2 py-0.5 text-[#c8cde0]">
                  {c.status}: {c.c}
                </span>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void load()} className="rounded-lg border border-white/10 bg-white/5 p-1.5 hover:bg-white/10">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button type="button" onClick={onClose} className="rounded p-1 text-[#8c94b1] hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] text-[#8c94b1]">
                <th className="py-2 pr-3 font-medium">URL</th>
                <th className="py-2 pr-3 font-medium">Durum</th>
                <th className="py-2 pr-3 font-medium">Deneme</th>
                <th className="py-2 font-medium">Güncelleme</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {items.map((j: any) => (
                <tr key={j.id}>
                  <td className="max-w-[360px] truncate py-2 pr-3 text-[#d0d5e6]">{j.url}</td>
                  <td className="py-2 pr-3 text-purple-300">{j.status}</td>
                  <td className="py-2 pr-3 text-[#8c94b1]">{j.attempts || 0}</td>
                  <td className="py-2 text-[#8c94b1]">{formatShortDate(j.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
