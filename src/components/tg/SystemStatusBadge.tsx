import { useEffect, useState } from "react";
import { Activity } from "lucide-react";

function relativeTime(iso: string | null): string {
  if (!iso) return "henüz tarama yok";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "az önce";
  if (m < 60) return `${m} dk önce`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} sa önce`;
  return `${Math.floor(h / 24)} gün önce`;
}

export function SystemStatusBadge() {
  const [status, setStatus] = useState<{
    activeCount: number;
    quarantineCount: number;
    lastCheckAt: string | null;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/public/system-status")
        .then((r) => r.json())
        .then((s) => alive && s && typeof s.activeCount === "number" && setStatus(s))
        .catch(() => {});
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (!status) return null;

  return (
    <div className="hidden items-center gap-2.5 rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-1.5 text-xs sm:flex">
      <Activity className="h-3.5 w-3.5 text-emerald-400" />
      <span className="font-mono tabular-nums text-slate-200">
        {status.activeCount.toLocaleString("tr-TR")} aktif
      </span>
      <span className="text-slate-600">·</span>
      <span className="font-mono tabular-nums text-amber-400">
        {status.quarantineCount.toLocaleString("tr-TR")} karantina
      </span>
      <span className="hidden text-slate-500 xl:inline">· {relativeTime(status.lastCheckAt)}</span>
    </div>
  );
}
