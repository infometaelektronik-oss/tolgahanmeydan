import { useEffect, useState } from "react";
import { Bot, RefreshCw } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { formatShortDate } from "./types";

export function AiProcessesTab() {
  const [data, setData] = useState<{
    roles: any[];
    providers: any[];
    roleStats: Record<string, any>;
    logs: any[];
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminJson<any>("/api/core-engine/catalog-overview?tab=ai_processes");
      if (res?.ok) setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-purple-400" />
            <h3 className="text-sm font-semibold text-white">Yapay Zeka Sağlayıcıları & 12 Rol</h3>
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

        <div className="mb-4 grid gap-2 sm:grid-cols-3">
          {(data?.providers || []).map((p: any) => (
            <div key={p.provider} className="rounded-lg border border-white/10 bg-black/25 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">{p.label}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    p.configured && !p.coolingDown
                      ? "bg-emerald-500/20 text-emerald-300"
                      : p.coolingDown
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-slate-500/20 text-slate-300"
                  }`}
                >
                  {p.coolingDown ? `Beklemede (${p.cooldownRemainingSec}s)` : p.configured ? "Hazır" : "Anahtar Yok"}
                </span>
              </div>
              {typeof p.rateLimitPerMin === "number" ? (
                <div className="mt-1 text-[11px] text-[#8c94b1]">
                  Kota: {p.remainingThisMin}/{p.rateLimitPerMin} dk
                </div>
              ) : null}
              {p.lastError ? <div className="mt-1 truncate text-[10px] text-amber-300/80">{p.lastError}</div> : null}
            </div>
          ))}
        </div>

        <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
          {(data?.roles || []).map((role: any) => {
            const st = data?.roleStats?.[role.roleId];
            return (
              <div key={role.roleId} className="rounded-lg border border-white/5 bg-black/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-white">{role.label}</span>
                  <span className={`h-2 w-2 shrink-0 rounded-full ${role.enabled ? "bg-emerald-400" : "bg-slate-500"}`} />
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-[#8c94b1]">{role.description}</p>
                <div className="mt-2 flex items-center justify-between text-[10px] text-[#c8cde0]">
                  <span>Çağrı: {st?.calls || 0}</span>
                  <span>Son: {st?.lastProvider || role.primaryProvider}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
        <h4 className="mb-2 text-xs font-semibold text-white">Son Ajan Günlükleri</h4>
        <div className="max-h-60 space-y-1.5 overflow-y-auto text-[11px]">
          {(data?.logs || []).map((log: any) => (
            <div key={log.id} className="flex items-start justify-between gap-3 rounded bg-black/25 px-2.5 py-1.5">
              <div className="min-w-0">
                <span className="mr-2 rounded bg-purple-500/20 px-1 py-0.5 text-[10px] text-purple-300">{log.phase}</span>
                <span className="text-[#c8cde0]">{log.message}</span>
              </div>
              <span className="shrink-0 text-[10px] text-[#8c94b1]">{formatShortDate(log.created_at)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
