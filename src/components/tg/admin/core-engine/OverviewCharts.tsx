import { useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

function BarList({ title, rows, labelKey }: { title: string; rows: Array<{ c: number; [k: string]: any }>; labelKey: string }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.c || 0)));
  return (
    <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
      <div className="mb-3 flex items-center gap-2">
        <BarChart3 className="h-4 w-4 text-purple-400" />
        <h4 className="text-xs font-semibold text-white">{title}</h4>
      </div>
      <div className="space-y-2">
        {rows.length === 0 ? (
          <div className="text-xs text-[#8c94b1]">Veri yok.</div>
        ) : (
          rows.map((r) => {
            const val = Number(r.c || 0);
            const pct = Math.max(3, Math.round((val / max) * 100));
            return (
              <div key={String(r[labelKey])} className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="truncate text-[#c8cde0]">{String(r[labelKey] || "Diğer")}</span>
                  <span className="font-semibold text-white">{val.toLocaleString("tr-TR")}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
                  <div className="h-full rounded-full bg-gradient-to-r from-purple-500 to-emerald-400" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function OverviewCharts() {
  const [data, setData] = useState<{
    byType: any[];
    byStatus: any[];
    byQuality: any[];
    bySource: any[];
  } | null>(null);

  useEffect(() => {
    void adminJson<any>("/api/core-engine/catalog-overview?tab=overview_charts").then((res) => {
      if (res?.ok) setData(res);
    });
  }, []);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <BarList title="Yayın Türü Dağılımı (Aktif)" rows={data?.byType || []} labelKey="type" />
      <BarList title="Durum Dağılımı (Tümü)" rows={data?.byStatus || []} labelKey="status" />
      <BarList title="Çözünürlük / Kalite" rows={data?.byQuality || []} labelKey="q" />
      <BarList title="Kaynak Dağılımı" rows={data?.bySource || []} labelKey="s" />
    </div>
  );
}
