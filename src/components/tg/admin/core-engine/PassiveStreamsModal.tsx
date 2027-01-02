import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { formatShortDate, type CoreEngineStreamRow } from "./types";

export function PassiveStreamsModal({
  open,
  onClose,
  hideUnknown,
}: {
  open: boolean;
  onClose: () => void;
  hideUnknown: boolean;
}) {
  const [items, setItems] = useState<CoreEngineStreamRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminJson<{ ok: boolean; items: CoreEngineStreamRow[] }>(
        `/api/core-engine/catalog-overview?tab=passive&hideUnknown=${hideUnknown ? "1" : "0"}&limit=80`
      );
      if (res?.ok) setItems(res.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open, hideUnknown]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-white/10 bg-[#121629] p-5 text-white shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold">Pasif & Bekleyen Yayınlar</h3>
            <p className="text-xs text-[#8c94b1]">{items.length} kayıt listeleniyor</p>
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
                <th className="py-2 pr-3 font-medium">Yayın</th>
                <th className="py-2 pr-3 font-medium">Durum</th>
                <th className="py-2 pr-3 font-medium">Hata / HTTP</th>
                <th className="py-2 font-medium">Güncelleme</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {items.map((row) => (
                <tr key={row.id}>
                  <td className="max-w-[260px] truncate py-2 pr-3 text-white">{row.title}</td>
                  <td className="py-2 pr-3 text-amber-300">{row.status}</td>
                  <td className="py-2 pr-3 text-[#8c94b1]">
                    {row.failure_count || 0}x {row.last_http_status ? `(${row.last_http_status})` : ""}
                  </td>
                  <td className="py-2 text-[#8c94b1]">{formatShortDate(row.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
