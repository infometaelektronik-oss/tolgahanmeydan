import { useCallback, useEffect, useState } from "react";
import { History, RefreshCw, Trash2 } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

type AuditRow = {
  id: string;
  level: string;
  source: string;
  action: string;
  message: string;
  entity?: string;
  entity_id?: string;
  created_at: string;
};

const LEVEL_STYLE: Record<string, string> = {
  info: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  success: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  warn: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  error: "border-red-400/40 bg-red-400/10 text-red-200",
};

export function AuditLogPanel() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [level, setLevel] = useState("all");
  const [source, setSource] = useState("all");
  const [loading, setLoading] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminJson("/api/audit-logs");
      const list: AuditRow[] = Array.isArray(data) ? data : [];
      setRows(
        list.filter((r) => {
          if (level !== "all" && r.level !== level) return false;
          if (source !== "all" && r.source !== source) return false;
          return true;
        })
      );
    } catch (e: any) {
      setError(e?.message || "Log kayıtları okunamadı.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [level, source]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30_000);
    return () => clearInterval(t);
  }, [refresh]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-200">
            <History className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-white">Sistem & Güvenlik Logu</h3>
            <p className="text-xs text-slate-400">
              7/24 otonom ajanlar, kazıyıcı işlemleri, müşteri kesimleri ve yönetici oturum kayıtları.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-white"
          >
            <option value="all">Tüm seviyeler</option>
            <option value="info">Bilgi</option>
            <option value="success">Başarılı</option>
            <option value="warn">Uyarı</option>
            <option value="error">Hata</option>
          </select>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-white"
          >
            <option value="all">Tüm kaynaklar</option>
            <option value="security">Güvenlik & Giriş</option>
            <option value="gemini_agent">AI Ajanlar</option>
            <option value="scraper">Kazıyıcı</option>
            <option value="admin">Admin</option>
            <option value="system">Sistem</option>
          </select>
          <button
            onClick={refresh}
            className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Yenile
          </button>
          {confirmClear ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminJson("/api/audit-logs/clear", { method: "POST" });
                    setConfirmClear(false);
                    refresh();
                  } catch (e: any) {
                    setError(e?.message || "Loglar temizlenemedi.");
                  }
                }}
                className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500"
              >
                Evet, Temizle
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-700"
              >
                İptal
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="flex items-center gap-2 rounded-lg border border-red-800/50 bg-red-950/30 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-950/60"
            >
              <Trash2 className="h-3.5 w-3.5" /> Temizle
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-800/70 bg-red-950/40 px-3.5 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">Yükleniyor…</div>
        ) : rows.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">Kayıt bulunamadı.</div>
        ) : (
          <ol className="space-y-2.5">
            {rows.map((r) => (
              <li key={r.id} className="rounded-lg border border-slate-800 bg-[#0B1120] p-3">
                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  <span className={`rounded border px-1.5 py-0.5 font-bold uppercase ${LEVEL_STYLE[r.level] ?? LEVEL_STYLE["info"]}`}>
                    {r.level}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">{r.source}</span>
                  <span className="font-mono text-slate-400">{r.action}</span>
                  <span className="ml-auto font-mono text-slate-500 tabular-nums">
                    {new Date(r.created_at).toLocaleString("tr-TR")}
                  </span>
                </div>
                <div className="mt-1.5 text-xs text-slate-200">{r.message}</div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
