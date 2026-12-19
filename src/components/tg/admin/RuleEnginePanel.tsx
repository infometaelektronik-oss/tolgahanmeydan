import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2, Wand2, Zap } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";

type RuleRow = {
  id: string;
  name: string;
  match_field: string;
  match_operator: string;
  match_value: string;
  set_category: string | null;
  set_sub_category: string | null;
  set_country: string | null;
  set_is_foreign: boolean | null;
  set_is_active: boolean | null;
  priority: number;
  hit_count: number;
};

const FIELDS = [
  { id: "url", label: "URL" },
  { id: "title", label: "Başlık" },
  { id: "group", label: "Grup / Alt kategori" },
  { id: "any", label: "Herhangi biri" },
] as const;

const OPS = [
  { id: "contains", label: "içeriyorsa" },
  { id: "starts_with", label: "ile başlıyorsa" },
  { id: "ends_with", label: "ile bitiyorsa" },
  { id: "equals", label: "eşitse" },
  { id: "regex", label: "regex eşleşiyorsa" },
] as const;

const CATEGORIES = ["", "Series", "Movies", "Live TV", "Radio"];

type Draft = {
  name: string;
  matchField: (typeof FIELDS)[number]["id"];
  matchOperator: (typeof OPS)[number]["id"];
  matchValue: string;
  setCategory: string;
  setSubCategory: string;
  setCountry: string;
  setIsForeign: "" | "true" | "false";
  setIsActive: "" | "true" | "false";
  priority: number;
};

const emptyDraft: Draft = {
  name: "",
  matchField: "url",
  matchOperator: "contains",
  matchValue: "",
  setCategory: "",
  setSubCategory: "",
  setCountry: "",
  setIsForeign: "",
  setIsActive: "",
  priority: 100,
};

export function RuleEnginePanel() {
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [confirmRuleId, setConfirmRuleId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const json = await adminJson("/api/admin/rules");
      setRules(Array.isArray(json.rules) ? json.rules : []);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Kurallar yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const save = async () => {
    if (!draft.name.trim() || !draft.matchValue.trim()) return;
    setBusy(true);
    setNote(null);
    try {
      await adminJson("/api/admin/rules/save", {
        method: "POST",
        body: JSON.stringify({
          name: draft.name.trim(),
          matchField: draft.matchField,
          matchOperator: draft.matchOperator,
          matchValue: draft.matchValue.trim(),
          setCategory: draft.setCategory || null,
          setSubCategory: draft.setSubCategory || null,
          setCountry: draft.setCountry || null,
          setIsForeign: draft.setIsForeign === "" ? null : draft.setIsForeign === "true",
          setIsActive: draft.setIsActive === "" ? null : draft.setIsActive === "true",
          priority: draft.priority,
          enabled: true,
        }),
      });
      setDraft(emptyDraft);
      setNote("Kural kaydedildi.");
      refresh();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  };

  const applyExisting = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await adminJson("/api/admin/rules/apply", { method: "POST" });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setNote(`Kurallar uygulandı: ${r.updated || 0}/${r.scanned || 0} kayıt güncellendi.`);
      refresh();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Uygulanamadı");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/10 bg-[#121629] p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#7049d7]/25 text-[#c8b2ff]">
              <Wand2 className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-white">Otomasyon Kuralları (Eğer / İse)</h3>
              <p className="text-xs text-slate-400">
                URL veya kanal adına göre otomatik kategori, alt tür ve yayın durumunu belirleyen kurallar oluşturun.
              </p>
            </div>
          </div>
          <button
            onClick={applyExisting}
            disabled={busy}
            className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
            Mevcut kayıtlara uygula
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Kural adı"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          />
          <select
            value={draft.matchField}
            onChange={(e) => setDraft({ ...draft, matchField: e.target.value as Draft["matchField"] })}
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          >
            {FIELDS.map((f) => (
              <option key={f.id} value={f.id}>EĞER {f.label}</option>
            ))}
          </select>
          <select
            value={draft.matchOperator}
            onChange={(e) => setDraft({ ...draft, matchOperator: e.target.value as Draft["matchOperator"] })}
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          >
            {OPS.map((o) => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </select>
          <input
            value={draft.matchValue}
            onChange={(e) => setDraft({ ...draft, matchValue: e.target.value })}
            placeholder="Değer (örn. trt.net.tr)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          />

          <select
            value={draft.setCategory}
            onChange={(e) => setDraft({ ...draft, setCategory: e.target.value })}
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c ? `İSE Kategori: ${c}` : "İSE Kategori: değiştirme"}</option>
            ))}
          </select>
          <input
            value={draft.setSubCategory}
            onChange={(e) => setDraft({ ...draft, setSubCategory: e.target.value })}
            placeholder="İSE Alt kategori (örn. Spor, Belgesel)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          />
          <input
            value={draft.setCountry}
            onChange={(e) => setDraft({ ...draft, setCountry: e.target.value })}
            placeholder="İSE Ülke (örn. Türkiye)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              value={draft.setIsForeign}
              onChange={(e) => setDraft({ ...draft, setIsForeign: e.target.value as Draft["setIsForeign"] })}
              className="rounded-lg border border-white/15 bg-[#171c32] px-2 py-2 text-xs text-white"
            >
              <option value="">Yabancı: —</option>
              <option value="true">Yabancı: evet</option>
              <option value="false">Yabancı: hayır</option>
            </select>
            <select
              value={draft.setIsActive}
              onChange={(e) => setDraft({ ...draft, setIsActive: e.target.value as Draft["setIsActive"] })}
              className="rounded-lg border border-white/15 bg-[#171c32] px-2 py-2 text-xs text-white"
            >
              <option value="">Yayın: —</option>
              <option value="true">Yayına al</option>
              <option value="false">Karantina</option>
            </select>
            <input
              type="number"
              value={draft.priority}
              onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) || 0 })}
              className="rounded-lg border border-white/15 bg-[#171c32] px-2 py-2 font-mono text-xs text-white"
              title="Öncelik"
            />
          </div>
        </div>

        <button
          onClick={save}
          disabled={busy}
          className="mt-3 flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2642] disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" /> Kuralı Kaydet
        </button>
        {note && <div className="mt-3 text-xs text-emerald-300">{note}</div>}
      </div>

      <div className="rounded-xl border border-white/10 bg-[#121629]">
        <div className="border-b border-white/10 px-4 py-3 text-xs font-semibold text-white">
          Kurallar ({rules.length})
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400">Yükleniyor…</div>
        ) : rules.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">Henüz kural yok.</div>
        ) : (
          <div className="divide-y divide-white/10">
            {rules.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white">{r.name}</div>
                  <div className="mt-1 truncate text-[11px] text-slate-400">
                    EĞER <span className="text-[#c8b2ff]">{r.match_field}</span>{" "}
                    {OPS.find((o) => o.id === r.match_operator)?.label ?? r.match_operator}{" "}
                    <span className="text-[#c8b2ff]">"{r.match_value}"</span> İSE →{" "}
                    {[
                      r.set_category && `kategori: ${r.set_category}`,
                      r.set_sub_category && `alt: ${r.set_sub_category}`,
                      r.set_country && `ülke: ${r.set_country}`,
                      r.set_is_foreign !== null && `yabancı: ${r.set_is_foreign ? "evet" : "hayır"}`,
                      r.set_is_active !== null && (r.set_is_active ? "yayına al" : "karantina"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-500 tabular-nums">
                    öncelik {r.priority} · {r.hit_count} eşleşme
                  </div>
                </div>
                {confirmRuleId === r.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminJson("/api/admin/rules/delete", {
                            method: "POST",
                            body: JSON.stringify({ id: r.id }),
                          });
                          setConfirmRuleId(null);
                          refresh();
                        } catch (e) {
                          setNote(e instanceof Error ? e.message : "Kural silinemedi");
                        }
                      }}
                      className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-red-500"
                    >
                      Sil
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRuleId(null)}
                      className="rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-[#242c4c]"
                    >
                      İptal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRuleId(r.id)}
                    className="rounded-lg border border-white/10 p-2 text-red-400 hover:bg-red-950/40"
                    title="Kuralı Sil"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
