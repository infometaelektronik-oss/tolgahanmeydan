import { useEffect, useState } from "react";
import { RefreshCw, RotateCcw, ShieldAlert } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { formatShortDate, type CoreEngineStreamRow } from "./types";

export function QuarantineTab({
  hideUnknown,
  onChanged,
}: {
  hideUnknown: boolean;
  onChanged?: () => void;
}) {
  const [items, setItems] = useState<CoreEngineStreamRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminJson<{ ok: boolean; items: CoreEngineStreamRow[]; total: number }>(
        `/api/core-engine/catalog-overview?tab=quarantine&hideUnknown=${hideUnknown ? "1" : "0"}&limit=80`
      );
      if (res?.ok) {
        setItems(res.items || []);
        setTotal(Number(res.total || 0));
      }
    } finally {
      setLoading(false);
    }
  };

  const restore = async (id: string) => {
    setMsg(null);
    const res = await adminJson<any>("/api/core-engine/quarantine/restore", {
      method: "POST",
      body: JSON.stringify({ id }),
    });
    if (res?.ok) {
      setMsg("Yayın karantinadan çıkarılıp yeniden aktif kuyruğa alındı.");
      await load();
      onChanged?.();
    } else {
      setMsg(res?.error || "Geri alma başarısız.");
    }
  };

  useEffect(() => {
    void load();
  }, [hideUnknown]);

  return (
    <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">Karantina Havuzu (Sıfır Silme)</h3>
            <p className="text-xs text-[#8c94b1]">Toplam {total.toLocaleString("tr-TR")} karantinada kayıt</p>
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
      {msg ? <div className="mb-3 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">{msg}</div> : null}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[660px] text-left text-xs">
          <thead>
            <tr className="border-b border-white/10 text-[11px] text-[#8c94b1]">
              <th className="py-2 pr-3 font-medium">Yayın</th>
              <th className="py-2 pr-3 font-medium">Karantina Nedeni</th>
              <th className="py-2 pr-3 font-medium">Hata / HTTP</th>
              <th className="py-2 pr-3 font-medium">Tarih</th>
              <th className="py-2 text-right font-medium">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {items.map((row) => (
              <tr key={row.id} className="hover:bg-white/[0.03]">
                <td className="py-2 pr-3 font-medium text-white max-w-[200px] truncate">{row.title}</td>
                <td className="py-2 pr-3 text-[#c8cde0] max-w-[260px] truncate">{row.quarantine_reason || "—"}</td>
                <td className="py-2 pr-3 text-amber-300">
                  {row.failure_count || 0}x {row.last_http_status ? `(${row.last_http_status})` : ""}
                </td>
                <td className="py-2 pr-3 text-[#8c94b1]">{formatShortDate(row.updated_at)}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => void restore(row.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Kurtar
                  </button>
                </td>
              </tr>
            ))}
            {!loading && items.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[#8c94b1]">Karantinada kayıt yok.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
