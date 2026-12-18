import { useCallback, useEffect, useState } from "react";
import { Bot, CheckCircle2, Loader2, Play, Power, ShieldCheck } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";

type AgentRun = {
  id: number | string;
  tabScope: string;
  agentName: string;
  triggerMode: string;
  status: string;
  summary: string;
  fixedCount: number;
  scannedCount: number;
  detailsJson?: string | null;
  createdAt: string;
};

type Props = {
  tabScope: string;
  tabTitle?: string;
  onAgentFinished?: () => void;
};

export function AgentTabBanner({ tabScope, tabTitle, onAgentFinished }: Props) {
  const [enabled, setEnabled] = useState(true);
  const [lastRun, setLastRun] = useState<AgentRun | null>(null);
  const [running, setRunning] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const json = await adminJson(`/api/admin/agents/24-7?tab=${encodeURIComponent(tabScope)}`);
      if (json.toggles && typeof json.toggles[tabScope] === "boolean") {
        setEnabled(json.toggles[tabScope]);
      } else {
        setEnabled(true);
      }
      if (Array.isArray(json.runs) && json.runs.length > 0) {
        setLastRun(json.runs[0]);
      } else {
        setLastRun(null);
      }
    } catch {
      // ignore transient offline state
    }
  }, [tabScope]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const handleToggle = async () => {
    setToggling(true);
    const next = !enabled;
    try {
      await adminJson("/api/admin/agents/24-7/toggle", {
        method: "POST",
        body: JSON.stringify({ tabScope, enabled: next }),
      });
      setEnabled(next);
      setToast(next ? "7/24 otonom ajan bu sekme için etkinleştirildi." : "Bu sekme ajanı duraklatıldı.");
      setTimeout(() => setToast(null), 3500);
    } catch (e: any) {
      setToast(e?.message || "Ajan durumu güncellenemedi.");
    } finally {
      setToggling(false);
    }
  };

  const handleRunNow = async () => {
    setRunning(true);
    setToast(null);
    try {
      const json = await adminJson("/api/admin/agents/24-7/run", {
        method: "POST",
        body: JSON.stringify({ tabScope, deep: true }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setToast(`${json.summary || "Tamamlandı."}`);
      await loadState();
      onAgentFinished?.();
    } catch (e: any) {
      setToast(e?.message || "Ajan isteği sırasında hata oluştu.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="mb-4 rounded-xl border border-white/10 bg-[#121629] px-4 py-3 shadow-[0_8px_24px_rgba(9,11,20,0.35)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#9565ff]/35 bg-[#171c32] text-[#b89aff]">
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-white">
                <span>7/24 Otonom Ajan</span>
                {tabTitle ? <span>{` · ${tabTitle}`}</span> : null}
              </span>
              <span className="text-slate-600">·</span>
              <span className={enabled ? "font-medium text-[#3bd6a0]" : "font-medium text-[#f2b85c]"}>
                <span>{enabled ? "Otomatik İzleme Açık" : "Duraklatıldı"}</span>
              </span>
              {lastRun ? (
                <span className="inline-flex items-center gap-2">
                  <span className="text-slate-600">·</span>
                  <span className="font-mono text-[11px] text-[#8c94b1] tabular-nums">
                    {`Son: ${new Date(lastRun.createdAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })} · ${lastRun.scannedCount} taranan / ${lastRun.fixedCount} onarım`}
                  </span>
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-[#8c94b1]">
              <span>
                {toast ||
                  lastRun?.summary ||
                  "Bu sekmedeki verileri otomatik tarar, tutarsızlıkları onarır ve veritabanı denetim günlüğüne kaydeder."}
              </span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleToggle}
            disabled={toggling}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
              enabled
                ? "border-[#3bd6a0]/40 bg-[#12372d]/55 text-[#80dfbd] hover:bg-[#12372d]/80"
                : "border-white/10 bg-[#171c32] text-[#8c94b1] hover:text-white"
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>{enabled ? "7/24 Aktif" : "Pasif"}</span>
          </button>

          <button
            type="button"
            onClick={handleRunNow}
            disabled={running}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#946bff] bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3 py-1.5 text-[11px] font-semibold text-white shadow-[0_6px_18px_rgba(116,70,217,0.28)] transition hover:brightness-110 disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>{running ? "Taranıyor…" : "Şimdi Tara / Onar"}</span>
          </button>
        </div>
      </div>

      {lastRun && lastRun.status === "ok" && toast ? (
        <div className="mt-2 flex items-center gap-1.5 border-t border-white/10 pt-2 text-[11px] text-[#80dfbd]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{toast}</span>
          <ShieldCheck className="ml-auto h-3.5 w-3.5 shrink-0 text-[#8c94b1]" />
        </div>
      ) : null}
    </div>
  );
}
