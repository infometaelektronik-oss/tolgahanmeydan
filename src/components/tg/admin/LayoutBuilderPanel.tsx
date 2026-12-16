import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Save } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";

type LayoutSection = {
  id: string;
  key: string;
  title: string;
  position: number;
  enabled: boolean;
};

export function LayoutBuilderPanel() {
  const [sections, setSections] = useState<LayoutSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const json = await adminJson("/api/admin/layout");
        if (Array.isArray(json.sections)) {
          setSections(json.sections);
        }
      } catch (e) {
        setNote(`Hata: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const move = (index: number, dir: -1 | 1) => {
    setSections((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((s, i) => ({ ...s, position: i }));
    });
  };

  const save = async () => {
    setSaving(true);
    setNote("");
    try {
      await adminJson("/api/admin/layout", {
        method: "POST",
        body: JSON.stringify({
          sections: sections.map((s, i) => ({ ...s, position: i })),
        }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setNote("Ana sayfa düzeni kaydedildi. Ziyaretçiler yenilediğinde yeni sıralamayı görecek.");
    } catch (e) {
      setNote(`Hata: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-10 text-xs text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0F172A] p-4">
        <div>
          <h3 className="text-base font-semibold text-white">Canlı Görsel Düzenleyici</h3>
          <p className="text-xs text-slate-400">
            Ana sayfadaki şeritlerin sırasını, adını ve görünürlüğünü buradan yönetin.
          </p>
        </div>
        <button
          onClick={save}
          disabled={saving}
          className="flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Kaydet
        </button>
      </div>

      {note && (
        <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
          {note}
        </div>
      )}

      <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0F172A]">
        {sections.map((s, i) => (
          <div key={s.id} className={`flex items-center gap-3 p-3 ${s.enabled ? "" : "opacity-50"}`}>
            <span className="w-6 text-center font-mono text-xs text-slate-400 tabular-nums">{i + 1}</span>
            <input
              value={s.title}
              onChange={(e) =>
                setSections((prev) => prev.map((p) => (p.id === s.id ? { ...p, title: e.target.value } : p)))
              }
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-white"
            />
            <span className="hidden rounded border border-slate-800 bg-[#0B1120] px-2 py-1 font-mono text-[10px] text-slate-400 sm:block">
              {s.key}
            </span>
            <button
              onClick={() => setSections((prev) => prev.map((p) => (p.id === s.id ? { ...p, enabled: !p.enabled } : p)))}
              className="rounded-lg border border-slate-700 bg-[#0B1120] p-2 hover:bg-slate-800"
            >
              {s.enabled ? <Eye className="h-4 w-4 text-emerald-400" /> : <EyeOff className="h-4 w-4 text-slate-500" />}
            </button>
            <button onClick={() => move(i, -1)} className="rounded-lg border border-slate-700 bg-[#0B1120] p-2 hover:bg-slate-800">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button onClick={() => move(i, 1)} className="rounded-lg border border-slate-700 bg-[#0B1120] p-2 hover:bg-slate-800">
              <ArrowDown className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
