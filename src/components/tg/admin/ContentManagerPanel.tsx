import { useCallback, useEffect, useState } from "react";
import { CheckSquare, Lock, Pencil, Play, Save, Square, Trash2, X } from "lucide-react";
import type { AdminStream, HomeRowWithItems } from "@/lib/home-layout.functions";
import type { StreamCategory } from "@/lib/streams.functions";
import { clearBootstrapCache, streamToMedia } from "@/lib/stream-client";
import { adminJson } from "@/lib/admin-session.client";
import type { Media } from "../data";

const CATS: { v: StreamCategory; l: string }[] = [
  { v: "Live TV", l: "Canlı TV" },
  { v: "Series", l: "Dizi" },
  { v: "Movies", l: "Film" },
  { v: "TV Programs", l: "TV Programı" },
  { v: "Radio", l: "Radyo" },
];
const PAGE = 60;
const input =
  "rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-white outline-none focus:border-sky-500";

type Facets = { countries: { value: string; n: number }[]; subCategories: { value: string; n: number }[] };

export function ContentManagerPanel({ onPick }: { onPick: (m: Media) => void }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [country, setCountry] = useState("");
  const [sub, setSub] = useState("");
  const [origin, setOrigin] = useState<"all" | "local" | "foreign">("all");
  const [status, setStatus] = useState<"all" | "active" | "quarantine">("all");
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<AdminStream[]>([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState<Facets>({ countries: [], subCategories: [] });
  const [homeRows, setHomeRows] = useState<HomeRowWithItems[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<AdminStream | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [bCat, setBCat] = useState("");
  const [bCountry, setBCountry] = useState("");
  const [bSub, setBSub] = useState("");
  const [bOrigin, setBOrigin] = useState("");
  const [bRow, setBRow] = useState("");
  const [activePreset, setActivePreset] = useState("all");

  const notifySynced = async () => {
    await clearBootstrapCache().catch(() => {});
    window.dispatchEvent(new Event("tg-db-synced"));
  };

  const loadFacetsAndRows = useCallback(async () => {
    try {
      const [fr, hr] = await Promise.all([
        adminJson("/api/admin/streams/facets").catch(() => null),
        adminJson("/api/admin/home-rows").catch(() => null),
      ]);
      if (fr) setFacets(fr);
      if (hr) setHomeRows(Array.isArray(hr.rows) ? hr.rows : []);
    } catch {}
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await adminJson("/api/admin/streams/search", {
        method: "POST",
        body: JSON.stringify({
          q: q || undefined,
          category: category || undefined,
          country: country || undefined,
          subCategory: sub || undefined,
          origin,
          status,
          offset,
          limit: PAGE,
        }),
      });
      setItems(Array.isArray(data.items) ? data.items : []);
      setTotal(Number(data.total || 0));
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Veriler yüklenemedi");
    }
  }, [q, category, country, sub, origin, status, offset]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    setOffset(0);
  }, [q, category, country, sub, origin, status]);

  useEffect(() => {
    loadFacetsAndRows();
  }, [loadFacetsAndRows]);

  const ids = Array.from(selected);
  const allOnPage = items.length > 0 && items.every((s) => selected.has(s.id));
  const toggle = (id: string) =>
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setNote(null);
    try {
      setNote(await fn());
      setSelected(new Set());
      await load();
      await loadFacetsAndRows();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      setBusy(false);
    }
  };

  const bulkPatch = async (patch: Record<string, unknown>, msgSuffix: string) => {
    const j = await adminJson("/api/admin/streams/bulk-update", {
      method: "POST",
      body: JSON.stringify({ ids, patch }),
    });
    await notifySynced();
    return `${j.updated} kayıt ${msgSuffix}`;
  };

  const applyBulk = () =>
    run(async () => {
      const patch: Record<string, unknown> = {};
      if (bCat) patch.category = bCat;
      if (bCountry) patch.country = bCountry;
      if (bSub) patch.subCategory = bSub;
      if (bOrigin) patch.isForeign = bOrigin === "f";
      return bulkPatch(patch, "güncellendi ve kilitlendi.");
    });

  const applyPreset = (presetKey: string) => {
    setActivePreset(presetKey);
    setOffset(0);
    if (presetKey === "all") {
      setCategory(""); setOrigin("all"); setSub(""); setStatus("all");
    } else if (presetKey === "tr-national") {
      setCategory("Live TV"); setOrigin("local"); setSub("Ulusal"); setStatus("active");
    } else if (presetKey === "tr-news") {
      setCategory("Live TV"); setOrigin("local"); setSub("Haber"); setStatus("active");
    } else if (presetKey === "tr-sports") {
      setCategory("Live TV"); setOrigin("local"); setSub("Spor"); setStatus("active");
    } else if (presetKey === "tr-doc") {
      setCategory("Live TV"); setOrigin("local"); setSub("Belgesel"); setStatus("active");
    } else if (presetKey === "tr-eba") {
      setCategory("Live TV"); setOrigin("local"); setSub("Eğitim / EBA TV"); setStatus("active");
    } else if (presetKey === "foreign-tv") {
      setCategory("Live TV"); setOrigin("foreign"); setSub(""); setStatus("active");
    } else if (presetKey === "movies") {
      setCategory("Movies"); setOrigin("all"); setSub(""); setStatus("active");
    } else if (presetKey === "movies-yesilcam") {
      setCategory("Movies"); setOrigin("local"); setSub("Yeşilçam Klasikleri"); setStatus("active");
    } else if (presetKey === "movies-doc") {
      setCategory("Movies"); setOrigin("all"); setSub("Belgesel"); setStatus("active");
    } else if (presetKey === "movies-edu") {
      setCategory("Movies"); setOrigin("all"); setSub("Eğitim"); setStatus("active");
    } else if (presetKey === "series") {
      setCategory("Series"); setOrigin("all"); setSub(""); setStatus("active");
    } else if (presetKey === "tvprograms") {
      setCategory("TV Programs"); setOrigin("all"); setSub(""); setStatus("active");
    } else if (presetKey === "radio-local") {
      setCategory("Radio"); setOrigin("local"); setSub("Yerli Radyo"); setStatus("active");
    } else if (presetKey === "radio-foreign") {
      setCategory("Radio"); setOrigin("foreign"); setSub("Yabancı Radyo"); setStatus("active");
    } else if (presetKey === "radio") {
      setCategory("Radio"); setOrigin("all"); setSub(""); setStatus("active");
    } else if (presetKey === "quarantine") {
      setCategory(""); setOrigin("all"); setSub(""); setStatus("quarantine");
    }
  };

  const handleAiCategorize = async () => {
    setBusy(true);
    setNote(null);
    try {
      const data = await adminJson("/api/smart-tools/run", {
        method: "POST",
        body: JSON.stringify({ action: "ai-categorize" }),
      });
      await notifySynced();
      setNote(data.summary || "AI kanal sınıflandırması tamamlandı.");
      await loadFacetsAndRows();
      await load();
    } catch (e: any) {
      setNote(e.message || "Sınıflandırma hatası");
    } finally {
      setBusy(false);
    }
  };

  const addSelectedToRow = () =>
    run(async () => {
      const row = homeRows.find((r) => r.id === bRow);
      const existingIds = row ? row.items.map((x) => x.id) : [];
      const merged = Array.from(new Set([...existingIds, ...ids]));
      await adminJson("/api/admin/home-rows/items", {
        method: "POST",
        body: JSON.stringify({ rowId: bRow, streamIds: merged }),
      });
      await notifySynced();
      return `${ids.length} kayıt şeride eklendi.`;
    });

  const hardDeleteSelected = () =>
    run(async () => {
      const j = await adminJson("/api/admin/streams/hard-delete", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      await notifySynced();
      return `${j.deleted} kayıt kalıcı olarak silindi.`;
    });

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-[#0F172A] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">İçerik Yöneticisi &amp; Kategori Ağacı</h3>
            <p className="text-xs text-slate-400">
              Canlı TV, Dizi, Film, Belgesel, Eğitim, TV Programları ve Yerli/Yabancı Radyo kategorilerini tek ekrandan yönetin.
            </p>
          </div>
          <button
            onClick={handleAiCategorize}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            AI ile Kanalları Ayrıştır
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-800 pt-3">
          {[
            { id: "all", label: "Tümü" },
            { id: "tr-national", label: "Türk Ulusal TV" },
            { id: "tr-news", label: "Türk Haber" },
            { id: "tr-sports", label: "Türk Spor" },
            { id: "tr-doc", label: "Türk Belgesel" },
            { id: "tr-eba", label: "Eğitim / EBA TV" },
            { id: "foreign-tv", label: "Yabancı TV" },
            { id: "movies", label: "Film" },
            { id: "movies-yesilcam", label: "Yeşilçam" },
            { id: "movies-doc", label: "Film Belgesel" },
            { id: "movies-edu", label: "Eğitim" },
            { id: "series", label: "Dizi" },
            { id: "tvprograms", label: "TV Programları" },
            { id: "radio-local", label: "Yerli Radyo" },
            { id: "radio-foreign", label: "Yabancı Radyo" },
            { id: "quarantine", label: "Karantina" },
          ].map((p) => (
            <button
              key={p.id}
              onClick={() => applyPreset(p.id)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                activePreset === p.id ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <input className={`${input} min-w-[200px] flex-1`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ada göre ara…" />
          <select className={input} value={category} onChange={(e) => { setCategory(e.target.value); setActivePreset("custom"); }}>
            <option value="">Tüm kategoriler</option>
            {CATS.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}
          </select>
          <select className={input} value={origin} onChange={(e) => { setOrigin(e.target.value as typeof origin); setActivePreset("custom"); }}>
            <option value="all">Yerli + Yabancı</option>
            <option value="local">Sadece yerli (TR)</option>
            <option value="foreign">Sadece yabancı</option>
          </select>
          <select className={input} value={country} onChange={(e) => { setCountry(e.target.value); setActivePreset("custom"); }}>
            <option value="">Tüm ülkeler</option>
            <option value="__none">Ülkesi boş</option>
            {facets.countries.map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}
          </select>
          <select className={input} value={sub} onChange={(e) => { setSub(e.target.value); setActivePreset("custom"); }}>
            <option value="">Tüm alt kategoriler</option>
            <option value="__none">Alt kategorisi boş</option>
            {facets.subCategories.map((c) => <option key={c.value} value={c.value}>{c.value} ({c.n})</option>)}
          </select>
          <select className={input} value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setActivePreset("custom"); }}>
            <option value="all">Yayında + karantina</option>
            <option value="active">Sadece yayında</option>
            <option value="quarantine">Sadece karantina</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-[#0F172A] p-3">
        <button
          onClick={() =>
            setSelected((p) => {
              const n = new Set(p);
              items.forEach((s) => (allOnPage ? n.delete(s.id) : n.add(s.id)));
              return n;
            })
          }
          className="flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white"
        >
          {allOnPage ? <CheckSquare className="h-4 w-4 text-sky-400" /> : <Square className="h-4 w-4" />} Sayfadakileri seç
        </button>
        <span className="text-xs text-slate-400">{selected.size} seçili</span>
        <select className={input} value={bCat} onChange={(e) => setBCat(e.target.value)}>
          <option value="">Kategori…</option>
          {CATS.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}
        </select>
        <input className={`${input} w-32`} list="cm-countries" value={bCountry} onChange={(e) => setBCountry(e.target.value)} placeholder="Ülke…" />
        <datalist id="cm-countries">{facets.countries.map((c) => <option key={c.value} value={c.value} />)}</datalist>
        <input className={`${input} w-32`} list="cm-subs" value={bSub} onChange={(e) => setBSub(e.target.value)} placeholder="Alt kategori…" />
        <datalist id="cm-subs">{facets.subCategories.map((c) => <option key={c.value} value={c.value} />)}</datalist>
        <select className={input} value={bOrigin} onChange={(e) => setBOrigin(e.target.value)}>
          <option value="">Yerli/Yabancı…</option>
          <option value="l">Yerli</option>
          <option value="f">Yabancı</option>
        </select>
        <button
          disabled={busy || !ids.length || (!bCat && !bCountry && !bSub && !bOrigin)}
          onClick={applyBulk}
          className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
        >
          Uygula
        </button>
        <button
          disabled={busy || !ids.length}
          onClick={() => run(() => bulkPatch({ isActive: true }, "yayına alındı."))}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
        >
          Yayına al
        </button>
        <button
          disabled={busy || !ids.length}
          onClick={() => run(() => bulkPatch({ isActive: false }, "yayından kaldırıldı."))}
          className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
        >
          Yayından kaldır
        </button>
        <select className={input} value={bRow} onChange={(e) => setBRow(e.target.value)}>
          <option value="">Şeride ekle…</option>
          {homeRows.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
        <button
          disabled={busy || !ids.length || !bRow}
          onClick={addSelectedToRow}
          className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
        >
          Ekle
        </button>
        <button
          disabled={busy || !ids.length}
          onClick={hardDeleteSelected}
          className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" /> Kalıcı sil
        </button>
        {note && <span className="w-full text-xs text-sky-300">{note}</span>}
      </div>

      <div className="space-y-2">
        {items.map((s) => {
          const sel = selected.has(s.id);
          return (
            <div key={s.id} className={`flex items-center gap-3 rounded-xl border p-3 ${sel ? "border-sky-500 bg-sky-600/15" : "border-slate-800 bg-[#0F172A]"}`}>
              <button onClick={() => toggle(s.id)} className="text-slate-300" aria-label="Seç">
                {sel ? <CheckSquare className="h-5 w-5 text-sky-400" /> : <Square className="h-5 w-5" />}
              </button>
              {s.posterUrl ? (
                <img loading="lazy" src={s.posterUrl} alt="" className="h-10 w-10 rounded-lg bg-slate-900 object-contain" />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800 text-xs font-bold">{s.title.slice(0, 1)}</div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 truncate text-sm font-semibold text-white">
                  {s.title}
                  {s.manualLock && <Lock className="h-3.5 w-3.5 text-amber-300" aria-label="Elle kilitli" />}
                </div>
                <div className="truncate text-[11px] text-slate-400">
                  {CATS.find((c) => c.v === s.category)?.l || s.category}
                  {s.subCategory ? ` · ${s.subCategory}` : ""} · {s.country || "ülke yok"} · {s.isForeign ? "Yabancı" : "Yerli"}
                  {s.isActive ? "" : " · karantina"}
                </div>
              </div>
              <button onClick={() => onPick(streamToMedia(s))} className="rounded-lg bg-slate-800 p-2 text-slate-200 hover:bg-slate-700" title="Oynat">
                <Play className="h-4 w-4" />
              </button>
              <button onClick={() => setEditing(s)} className="rounded-lg bg-sky-600/30 p-2 text-sky-200 hover:bg-sky-600/50" title="Düzenle">
                <Pencil className="h-4 w-4" />
              </button>
            </div>
          );
        })}
        {items.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">Sonuç yok.</div>
        )}
      </div>

      <div className="flex items-center justify-center gap-3 text-xs">
        <button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} className="rounded-lg bg-slate-800 px-4 py-2 text-white disabled:opacity-30">
          ‹ Önceki
        </button>
        <span className="font-mono text-slate-400">
          {total === 0 ? 0 : offset + 1}–{Math.min(offset + PAGE, total)} / {total}
        </span>
        <button disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)} className="rounded-lg bg-slate-800 px-4 py-2 text-white disabled:opacity-30">
          Sonraki ›
        </button>
      </div>

      {editing && (
        <EditDialog
          stream={editing}
          facets={facets}
          onClose={(changed) => {
            setEditing(null);
            if (changed) load();
          }}
        />
      )}
    </section>
  );
}

function EditDialog({ stream, facets, onClose }: { stream: AdminStream; facets: Facets; onClose: (changed: boolean) => void }) {
  const [f, setF] = useState({
    title: stream.title,
    category: stream.category,
    subCategory: (stream.subCategory as string) || "",
    country: stream.country || "",
    isForeign: Boolean(stream.isForeign),
    isActive: stream.isActive !== false,
    posterUrl: stream.posterUrl || "",
    sourceUrl: stream.sourceUrl,
    seriesTitle: stream.seriesTitle || "",
    season: stream.season ?? null,
    episode: stream.episode ?? null,
    description: stream.description || "",
    manualLock: true,
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await adminJson("/api/admin/streams/edit-full", {
        method: "POST",
        body: JSON.stringify({ id: stream.id, ...f }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      onClose(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, el: React.ReactNode, wide = false) => (
    <label className={`block ${wide ? "md:col-span-2" : ""}`}>
      <span className="mb-1 block text-xs font-semibold text-slate-300">{label}</span>
      {el}
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur">
      <div className="mt-10 w-full max-w-2xl rounded-2xl border border-slate-700 bg-[#0F172A] p-6">
        <div className="mb-4 flex items-center">
          <h3 className="text-base font-semibold text-white">Kaydı düzenle</h3>
          <button onClick={() => onClose(false)} className="ml-auto rounded-lg bg-slate-800 p-2 text-slate-300"><X className="h-4 w-4" /></button>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {field("Ad", <input className={`${input} w-full`} value={f.title} onChange={(e) => set({ title: e.target.value })} />, true)}
          {field(
            "Kategori",
            <select className={`${input} w-full`} value={f.category} onChange={(e) => set({ category: e.target.value as StreamCategory })}>
              {CATS.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}
            </select>,
          )}
          {field(
            "Alt kategori",
            <>
              <input className={`${input} w-full`} list="ed-subs" value={f.subCategory} onChange={(e) => set({ subCategory: e.target.value })} placeholder="Ulusal, Haber, Spor…" />
              <datalist id="ed-subs">{facets.subCategories.map((c) => <option key={c.value} value={c.value} />)}</datalist>
            </>,
          )}
          {field(
            "Ülke",
            <>
              <input className={`${input} w-full`} list="ed-countries" value={f.country} onChange={(e) => set({ country: e.target.value })} placeholder="Türkiye, Almanya…" />
              <datalist id="ed-countries">{facets.countries.map((c) => <option key={c.value} value={c.value} />)}</datalist>
            </>,
          )}
          {field(
            "Yerli / Yabancı",
            <select className={`${input} w-full`} value={f.isForeign ? "f" : "l"} onChange={(e) => set({ isForeign: e.target.value === "f" })}>
              <option value="l">Yerli</option>
              <option value="f">Yabancı</option>
            </select>,
          )}
          {field("Logo / afiş adresi", <input className={`${input} w-full`} value={f.posterUrl} onChange={(e) => set({ posterUrl: e.target.value })} />, true)}
          {field("Yayın adresi", <input className={`${input} w-full`} value={f.sourceUrl} onChange={(e) => set({ sourceUrl: e.target.value })} />, true)}
          {f.category === "Series" && (
            <>
              {field("Dizi adı", <input className={`${input} w-full`} value={f.seriesTitle} onChange={(e) => set({ seriesTitle: e.target.value })} />, true)}
              {field("Sezon", <input type="number" className={`${input} w-full`} value={f.season ?? ""} onChange={(e) => set({ season: e.target.value ? Number(e.target.value) : null })} />)}
              {field("Bölüm", <input type="number" className={`${input} w-full`} value={f.episode ?? ""} onChange={(e) => set({ episode: e.target.value ? Number(e.target.value) : null })} />)}
            </>
          )}
          {field("Açıklama", <textarea className={`${input} w-full`} rows={3} value={f.description} onChange={(e) => set({ description: e.target.value })} />, true)}
          <label className="flex items-center gap-2 text-xs text-slate-200">
            <input type="checkbox" checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} /> Yayında
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-200">
            <input type="checkbox" checked={f.manualLock} onChange={(e) => set({ manualLock: e.target.checked })} /> Otomatik sistem dokunmasın (kilitli)
          </label>
        </div>
        {err && <div className="mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-200">{err}</div>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => onClose(false)} className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white">Vazgeç</button>
          <button onClick={save} disabled={busy} className="flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">
            <Save className="h-4 w-4" /> Kaydet
          </button>
        </div>
      </div>
    </div>
  );
}
