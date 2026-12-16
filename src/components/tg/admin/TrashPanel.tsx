import { useCallback, useEffect, useState } from "react";
import { RotateCcw, Trash2, Undo2 } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";

type TrashItem = {
  id: string;
  kind: "stream" | "seed";
  title: string;
  detail: string;
  deletedAt: string;
  daysLeft: number;
};

export function TrashPanel({ onChanged }: { onChanged?: () => void }) {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmPurgeKey, setConfirmPurgeKey] = useState<string | null>(null);
  const [note, setNote] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const json = await adminJson("/api/admin/trash");
      setItems(Array.isArray(json.items) ? json.items : []);
    } catch (e: any) {
      setNote({ type: "err", text: e?.message || "Geri dönüşüm kutusu yüklenemedi." });
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300">
            <Undo2 className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-white">Geri Dönüşüm Kutusu</h3>
            <p className="text-xs text-slate-400">
              Silinen kanal, dizi ve tohum kaynaklar 30 gün boyunca burada saklanır ve geri alınabilir.
            </p>
          </div>
        </div>
        {confirmEmpty ? (
          <div className="flex items-center gap-2">
            <span className="text-xs text-red-200">30+ gün dolanlar kalıcı silinsin mi?</span>
            <button
              type="button"
              onClick={async () => {
                try {
                  await adminJson("/api/admin/trash/empty-expired", { method: "POST" });
                  setConfirmEmpty(false);
                  setNote({ type: "ok", text: "Süresi dolan kayıtlar kalıcı olarak temizlendi." });
                  refresh();
                } catch (e: any) {
                  setNote({ type: "err", text: e?.message || "Temizleme başarısız." });
                }
              }}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
            >
              Evet, Temizle
            </button>
            <button
              type="button"
              onClick={() => setConfirmEmpty(false)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
            >
              İptal
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmEmpty(true)}
            className="rounded-lg border border-red-800/60 bg-red-950/30 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-950/60"
          >
            Süresi dolanları temizle
          </button>
        )}
      </div>

      {note && (
        <div
          className={`rounded-lg border px-3.5 py-2 text-xs ${
            note.type === "ok"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-red-800/70 bg-red-950/40 text-red-200"
          }`}
        >
          {note.text}
        </div>
      )}

      <div className="rounded-xl border border-slate-800 bg-[#0F172A]">
        <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">
          Silinen kayıtlar ({items.length})
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400">Yükleniyor…</div>
        ) : items.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">Geri dönüşüm kutusu boş.</div>
        ) : (
          <div className="divide-y divide-slate-800">
            {items.map((it) => (
              <div key={`${it.kind}-${it.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white">
                    <span className="mr-2 rounded border border-slate-700 bg-[#0B1120] px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                      {it.kind === "stream" ? "yayın" : "tohum"}
                    </span>
                    {it.title}
                  </div>
                  <div className="mt-1 truncate text-[11px] text-slate-400">{it.detail}</div>
                  <div className="mt-1 font-mono text-[10px] text-amber-300/80 tabular-nums">
                    {new Date(it.deletedAt).toLocaleString("tr-TR")} · {it.daysLeft} gün sonra kalıcı silinir
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      try {
                        await adminJson("/api/admin/trash/restore", {
                          method: "POST",
                          body: JSON.stringify({ id: it.id, kind: it.kind }),
                        });
                        await clearBootstrapCache().catch(() => {});
                        window.dispatchEvent(new Event("tg-db-synced"));
                        setNote({ type: "ok", text: `"${it.title}" geri alındı.` });
                        refresh();
                        onChanged?.();
                      } catch (e: any) {
                        setNote({ type: "err", text: e?.message || "Geri alma başarısız." });
                      }
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Geri al
                  </button>
                  {confirmPurgeKey === `${it.kind}-${it.id}` ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminJson("/api/admin/trash/purge", {
                              method: "POST",
                              body: JSON.stringify({ id: it.id, kind: it.kind }),
                            });
                            setConfirmPurgeKey(null);
                            setNote({ type: "ok", text: `"${it.title}" kalıcı olarak silindi.` });
                            refresh();
                          } catch (e: any) {
                            setNote({ type: "err", text: e?.message || "Kalıcı silme başarısız." });
                          }
                        }}
                        className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
                      >
                        Kalıcı Sil
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmPurgeKey(null)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmPurgeKey(`${it.kind}-${it.id}`)}
                      className="rounded-lg border border-slate-800 p-2 text-red-400 hover:bg-red-950/40"
                      title="Kalıcı sil"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
