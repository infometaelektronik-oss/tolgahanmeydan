import { useEffect, useState } from "react";
import { Globe, Play, RefreshCw } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

export function TvBroEnginePanel({ onChanged }: { onChanged?: () => void }) {
  const [status, setStatus] = useState<any>(null);
  const [targetUrl, setTargetUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const res = await adminJson<any>("/api/core-engine/tvbro/status");
    if (res?.ok) setStatus(res.status || res);
  };

  useEffect(() => {
    void load();
  }, []);

  const runAgent = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await adminJson<any>("/api/core-engine/tvbro/run", {
        method: "POST",
        body: JSON.stringify(targetUrl.trim() ? { url: targetUrl.trim() } : {}),
      });
      setMsg(res?.ok ? "TV-Bro ajan döngüsü tamamlandı." : res?.error || "TV-Bro hatası");
      await load();
      onChanged?.();
    } catch (e: any) {
      setMsg(e?.message || "TV-Bro hatası");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-purple-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">TV-Bro Tarayıcı & Yakalama Motoru</h3>
            <p className="text-xs text-[#8c94b1]">HTTP + F12/CDP hibrit akış yakalama ajanı</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white hover:bg-white/10"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Durum
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          value={targetUrl}
          onChange={(e) => setTargetUrl(e.target.value)}
          placeholder="Opsiyonel hedef URL (https://...)"
          className="min-w-[240px] flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500"
        />
        <button
          type="button"
          onClick={() => void runAgent()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" />
          {busy ? "Çalışıyor..." : "TV-Bro Çalıştır"}
        </button>
      </div>

      {msg ? <div className="mt-2.5 text-xs text-emerald-300">{msg}</div> : null}

      <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div className="rounded-lg bg-black/25 p-2.5">
          <div className="text-[11px] text-[#8c94b1]">Yakalanan Akış</div>
          <div className="font-semibold text-white">{Number(status?.capturedCount ?? status?.totalCaptured ?? 0)}</div>
        </div>
        <div className="rounded-lg bg-black/25 p-2.5">
          <div className="text-[11px] text-[#8c94b1]">Playwright</div>
          <div className="font-semibold text-emerald-300">{status?.playwrightAvailable ? "Mevcut" : "HTTP Modu"}</div>
        </div>
        <div className="rounded-lg bg-black/25 p-2.5">
          <div className="text-[11px] text-[#8c94b1]">Çalışma Durumu</div>
          <div className="font-semibold text-purple-300">{status?.running ? "Aktif" : "Hazır"}</div>
        </div>
        <div className="rounded-lg bg-black/25 p-2.5">
          <div className="text-[11px] text-[#8c94b1]">Son Sonuç</div>
          <div className="truncate font-semibold text-white">{status?.lastSummary || "—"}</div>
        </div>
      </div>
    </div>
  );
}
