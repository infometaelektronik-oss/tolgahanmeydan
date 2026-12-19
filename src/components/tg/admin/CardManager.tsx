import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckSquare,
  Repeat2,
  Square,
  Trash2,
  Wand2,
  Tv,
  Film,
  Clapperboard,
  Radio,
  Layers,
  Search,
  RefreshCw,
} from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";
import type { StreamCategory, UserStream } from "@/lib/streams.functions";
import { countryLabel } from "@/lib/media-classifier";

type Props = {
  streams: UserStream[];
  onChanged: () => void;
};

type MainTab = "Tümü" | "Live TV" | "Movies" | "Series" | "Radio";

const MAIN_TABS: { id: MainTab; label: string; icon: any; color: string }[] = [
  { id: "Tümü", label: "Tüm İçerikler", icon: Layers, color: "text-white" },
  { id: "Live TV", label: "Canlı TV", icon: Tv, color: "text-emerald-400" },
  { id: "Movies", label: "Filmler (Sinema)", icon: Film, color: "text-amber-400" },
  { id: "Series", label: "Diziler", icon: Clapperboard, color: "text-purple-400" },
  { id: "Radio", label: "Radyolar", icon: Radio, color: "text-cyan-400" },
];

const TV_SUB_CATEGORIES = [
  "Tümü",
  "Ulusal",
  "Haber",
  "Spor",
  "Belgesel",
  "Sinema Kanalları",
  "Dizi Kanalları",
  "Çocuk",
  "Eğitim / EBA TV",
  "Müzik",
  "Digitürk Altyapı",
  "D-Smart Altyapı",
  "Yabancı TV",
];

const MOVIE_SUB_CATEGORIES = [
  "Tümü",
  "Yerli Sinema",
  "Yeşilçam Klasikleri",
  "Yabancı Sinema",
  "Komedi",
  "Aksiyon",
  "Dram",
  "Bilim Kurgu",
];

const SERIES_SUB_CATEGORIES = [
  "Tümü",
  "Kanal D",
  "Show TV",
  "Star TV",
  "ATV",
  "TRT 1",
  "NOW",
  "Efsaneler",
  "Yabancı Dizi",
];

const RADIO_SUB_CATEGORIES = [
  "Tümü",
  "Ulusal Radyo",
  "Pop Müzik",
  "Slow Müzik",
  "Haber / Spor",
];

const FALLBACK_POSTER = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";

export function CardManager({ streams, onChanged }: Props) {
  const [mainTab, setMainTab] = useState<MainTab>("Tümü");
  const [subFilter, setSubFilter] = useState<string>("Tümü");
  const [countryFilter, setCountryFilter] = useState<string>("Tümü");
  const [q, setQ] = useState("");
  const [local, setLocal] = useState<UserStream[]>(streams);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkCategory, setBulkCategory] = useState<StreamCategory | "">("");
  const [bulkSub, setBulkSub] = useState("");
  const [bulkGroup, setBulkGroup] = useState("");
  const [bulkCountry, setBulkCountry] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [swapId, setSwapId] = useState<string | null>(null);
  const [swapUrl, setSwapUrl] = useState("");
  const [swapBusy, setSwapBusy] = useState(false);

  const notifySynced = async () => {
    await clearBootstrapCache().catch(() => {});
    window.dispatchEvent(new Event("tg-db-synced"));
  };

  const reloadFromServer = useCallback(async () => {
    try {
      const data = await adminJson("/api/admin/streams/search", {
        method: "POST",
        body: JSON.stringify({
          q: q.trim() || undefined,
          category: mainTab !== "Tümü" ? mainTab : undefined,
          country: countryFilter !== "Tümü" ? countryFilter : undefined,
          offset: 0,
          limit: 250,
        }),
      });
      if (Array.isArray(data.items)) {
        setLocal(data.items);
        return;
      }
    } catch {
      // Fallback to props streams
    }
    if (streams) setLocal(streams);
  }, [q, mainTab, countryFilter, streams]);

  useEffect(() => {
    if (streams && streams.length > 0 && !q && mainTab === "Tümü" && countryFilter === "Tümü") {
      setLocal(streams);
    } else {
      const t = setTimeout(reloadFromServer, 200);
      return () => clearTimeout(t);
    }
  }, [streams, q, mainTab, countryFilter, reloadFromServer]);

  const counts = useMemo(() => {
    const c = { Tümü: local.length, "Live TV": 0, Movies: 0, Series: 0, Radio: 0 };
    local.forEach((s) => {
      if (s.category === "Live TV") c["Live TV"]++;
      else if (s.category === "Movies") c.Movies++;
      else if (s.category === "Series") c.Series++;
      else if (s.category === "Radio") c.Radio++;
    });
    return c;
  }, [local]);

  const activeSubCategories = useMemo(() => {
    if (mainTab === "Live TV") return TV_SUB_CATEGORIES;
    if (mainTab === "Movies") return MOVIE_SUB_CATEGORIES;
    if (mainTab === "Series") return SERIES_SUB_CATEGORIES;
    if (mainTab === "Radio") return RADIO_SUB_CATEGORIES;
    return [];
  }, [mainTab]);

  const countries = useMemo(() => {
    const set = new Set<string>();
    local.forEach((s) => s.country && set.add(s.country));
    return ["Tümü", ...Array.from(set).sort()];
  }, [local]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return local.filter((s) => {
      if (mainTab !== "Tümü" && s.category !== mainTab) return false;
      if (subFilter !== "Tümü") {
        const subLow = (s.subCategory || "").toLowerCase();
        const grpLow = (s.channelGroup || "").toLowerCase();
        const filterLow = subFilter.toLowerCase();
        if (filterLow === "spor") {
          const match = (subLow.includes("spor") || grpLow.includes("spor")) && !s.isForeign;
          if (!match) return false;
        } else {
          const match = subLow.includes(filterLow) || grpLow.includes(filterLow);
          if (!match) return false;
        }
      }
      if (countryFilter !== "Tümü" && (s.country || "") !== countryFilter) return false;
      if (term) {
        const hay = [s.title, s.subCategory, s.channelGroup, s.country, ...(s.tags || [])]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [local, mainTab, subFilter, countryFilter, q]);

  const allSelected = filtered.length > 0 && filtered.every((s) => selected.has(s.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((prev) => {
      if (allSelected) {
        const next = new Set(prev);
        filtered.forEach((s) => next.delete(s.id));
        return next;
      }
      const next = new Set(prev);
      filtered.forEach((s) => next.add(s.id));
      return next;
    });

  const runBulk = async (patch: Record<string, unknown>, label: string) => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setNote(null);
    try {
      const json = await adminJson("/api/admin/streams/bulk-update", {
        method: "POST",
        body: JSON.stringify({ ids, patch }),
      });
      await notifySynced();
      setNote(`${json.updated} içerik başarıyla güncellendi (${label}).`);
      setSelected(new Set());
      onChanged();
      await reloadFromServer();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Toplu güncelleme başarısız");
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkDelete = async () => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setNote(null);
    try {
      const json = await adminJson("/api/admin/streams/soft-delete", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      await notifySynced();
      setNote(`${json.deleted} içerik geri dönüşüm kutusuna taşındı.`);
      setSelected(new Set());
      onChanged();
      await reloadFromServer();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Silinemedi");
    } finally {
      setBulkBusy(false);
    }
  };

  const applySwap = async (id: string) => {
    const url = swapUrl.trim();
    if (!url) return;
    setSwapBusy(true);
    setNote(null);
    try {
      await adminJson("/api/admin/streams/hot-swap", {
        method: "POST",
        body: JSON.stringify({ id, sourceUrl: url }),
      });
      await notifySynced();
      setNote("Yayın kaynağı anında güncellendi ve yayına alındı.");
      setSwapId(null);
      setSwapUrl("");
      onChanged();
      await reloadFromServer();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Kaynak değiştirilemedi");
    } finally {
      setSwapBusy(false);
    }
  };

  const onDelete = async (id: string) => {
    setBusyId(id);
    setNote(null);
    try {
      await adminJson("/api/admin/streams/soft-delete", {
        method: "POST",
        body: JSON.stringify({ id }),
      });
      await notifySynced();
      onChanged();
      setLocal((prev) => prev.filter((s) => s.id !== id));
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Silinemedi");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl border border-white/10 bg-[#121629] p-4 md:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-semibold text-white">Kart ve İçerik Yönetimi</h3>
            <span className="rounded-md bg-[#171c32] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#c8b2ff]">
              {filtered.length} / {local.length} İçerik
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Canlı TV kanallarını, sinema filmlerini ve dizileri kategorize edin; anlık akış adresi değiştirin.
          </p>
        </div>

        <button
          onClick={async () => {
            localStorage.removeItem("tg_nexora_tv_db");
            localStorage.removeItem("tg_dizi_db");
            await notifySynced();
            reloadFromServer();
            onChanged();
          }}
          className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-[#9565ff]/60"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Senkronize Et
        </button>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
        {MAIN_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = mainTab === tab.id;
          const count = counts[tab.id as keyof typeof counts] || 0;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setMainTab(tab.id);
                setSubFilter("Tümü");
                setSelected(new Set());
              }}
              className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                active
                  ? "border-[#9565ff] bg-[#7049d7]/20"
                  : "border-white/10 bg-[#171c32] hover:border-white/15"
              }`}
            >
              <div className="flex items-center gap-2">
                <Icon className={`h-4 w-4 ${tab.color}`} />
                <span className="text-xs font-semibold text-white">{tab.label}</span>
              </div>
              <span
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                  active ? "bg-[#8053e8] text-slate-950" : "bg-[#171c32] text-slate-400"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {activeSubCategories.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-[#171c32] p-2.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {mainTab === "Series" ? "Kanal Filtresi:" : mainTab === "Movies" ? "Tür:" : "Grup:"}
          </span>
          {activeSubCategories.map((sub) => {
            const active = subFilter === sub;
            return (
              <button
                key={sub}
                onClick={() => setSubFilter(sub)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  active ? "bg-gradient-to-r from-[#8053e8] to-[#6241c5] text-white" : "bg-[#1a2038]/80 text-slate-300 hover:bg-[#242c4c]"
                }`}
              >
                {sub}
              </button>
            );
          })}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Başlık, etiket veya kategori ara…"
            className="w-full rounded-lg border border-white/15 bg-[#171c32] py-2 pl-9 pr-3 text-xs text-white outline-none focus:border-[#9565ff]"
          />
        </div>

        <select
          value={countryFilter}
          onChange={(e) => setCountryFilter(e.target.value)}
          className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
        >
          {countries.map((c) => (
            <option key={c} value={c} className="bg-[#121629] text-white">
              {c === "Tümü" ? "Tüm Ülkeler" : countryLabel(c)}
            </option>
          ))}
        </select>

        {selected.size > 0 && <span className="text-xs text-[#c8b2ff]">{selected.size} seçildi</span>}
      </div>

      <div className="mb-4 rounded-xl border border-white/10 bg-[#171c32] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <button
            onClick={toggleAll}
            className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#242c4c]"
          >
            {allSelected ? <CheckSquare className="h-4 w-4 text-[#b89aff]" /> : <Square className="h-4 w-4" />}
            {allSelected ? "Seçimi Kaldır" : "Görünenlerin Tümünü Seç"}
          </button>

          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400">Hızlı Ata:</span>
              {mainTab === "Series" &&
                ["Kanal D", "Show TV", "Star TV", "ATV", "TRT 1", "NOW", "Efsaneler"].map((ch) => (
                  <button
                    key={ch}
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulk({ category: "Series", channelGroup: ch, subCategory: `${ch} Dizileri` }, `${ch} Dizisi`)
                    }
                    className="rounded bg-purple-600/25 px-2 py-1 text-[11px] font-semibold text-purple-200 hover:bg-purple-600/40"
                  >
                    {ch}
                  </button>
                ))}
              {mainTab === "Movies" &&
                ["Yerli Sinema", "Yeşilçam Klasikleri", "Yabancı Sinema", "Komedi", "Aksiyon"].map((m) => (
                  <button
                    key={m}
                    disabled={bulkBusy}
                    onClick={() => runBulk({ category: "Movies", channelGroup: m, subCategory: m }, m)}
                    className="rounded bg-amber-600/25 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-600/40"
                  >
                    {m}
                  </button>
                ))}
              {mainTab === "Live TV" &&
                ["Ulusal", "Spor", "Belgesel", "Sinema Kanalları", "Çocuk", "Eğitim / EBA TV", "Haber"].map((g) => (
                  <button
                    key={g}
                    disabled={bulkBusy}
                    onClick={() => runBulk({ category: "Live TV", channelGroup: g, subCategory: g }, g)}
                    className="rounded bg-emerald-600/25 px-2 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-600/40"
                  >
                    {g}
                  </button>
                ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2">
          <select
            value={bulkCategory}
            onChange={(e) => setBulkCategory(e.target.value as StreamCategory | "")}
            className="rounded-lg border border-white/15 bg-[#121629] px-2.5 py-1.5 text-xs text-white outline-none"
          >
            <option value="">Kategori Değiştir…</option>
            <option value="Live TV">Canlı TV</option>
            <option value="Movies">Filmler (Sinema)</option>
            <option value="Series">Diziler</option>
            <option value="Radio">Radyolar</option>
          </select>

          <input
            value={bulkGroup}
            onChange={(e) => setBulkGroup(e.target.value)}
            placeholder="Kanal Grubu…"
            className="w-40 rounded-lg border border-white/15 bg-[#121629] px-2.5 py-1.5 text-xs text-white outline-none"
          />

          <input
            value={bulkSub}
            onChange={(e) => setBulkSub(e.target.value)}
            placeholder="Alt Kategori…"
            className="w-40 rounded-lg border border-white/15 bg-[#121629] px-2.5 py-1.5 text-xs text-white outline-none"
          />

          <input
            value={bulkCountry}
            onChange={(e) => setBulkCountry(e.target.value)}
            placeholder="Ülke…"
            className="w-32 rounded-lg border border-white/15 bg-[#121629] px-2.5 py-1.5 text-xs text-white outline-none"
          />

          <button
            disabled={bulkBusy || selected.size === 0 || (!bulkCategory && !bulkSub && !bulkGroup && !bulkCountry)}
            onClick={() => {
              const patch: Record<string, unknown> = {};
              if (bulkCategory) patch.category = bulkCategory;
              if (bulkSub) patch.subCategory = bulkSub;
              if (bulkGroup) patch.channelGroup = bulkGroup;
              if (bulkCountry) patch.country = bulkCountry;
              runBulk(patch, "alan güncelleme");
            }}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-40"
          >
            <Wand2 className="h-3.5 w-3.5" /> Seçilileri Güncelle
          </button>

          <button
            disabled={bulkBusy || selected.size === 0}
            onClick={() => runBulk({ isActive: true }, "yayına al")}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            Yayına Al
          </button>

          <button
            disabled={bulkBusy || selected.size === 0}
            onClick={() => runBulk({ isActive: false }, "yayından kaldır")}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
          >
            Yayından Kaldır
          </button>

          <button
            disabled={bulkBusy || selected.size === 0}
            onClick={bulkDelete}
            className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-40"
          >
            Çöpe Taşı
          </button>

          {note && <span className="ml-auto text-xs font-medium text-[#c8b2ff]">{note}</span>}
        </div>
      </div>

      <div className="grid max-h-[680px] grid-cols-1 gap-2 overflow-y-auto pr-1">
        {filtered.slice(0, 250).map((s) => {
          const isSel = selected.has(s.id);
          const isMovie = s.category === "Movies";
          const isSeries = s.category === "Series";
          const isTV = s.category === "Live TV";

          return (
            <div
              key={s.id}
              className={`rounded-xl border p-3 transition ${
                isSel ? "border-[#9565ff] bg-[#7049d7]/15" : "border-white/10 bg-[#171c32] hover:border-white/15"
              }`}
            >
              <div className="flex items-center gap-3">
                <button
                  onClick={() => toggle(s.id)}
                  className="text-slate-400 transition hover:text-white"
                  aria-label="Seç"
                >
                  {isSel ? <CheckSquare className="h-5 w-5 text-[#b89aff]" /> : <Square className="h-5 w-5" />}
                </button>

                <img
                  loading="lazy"
                  src={s.posterUrl || FALLBACK_POSTER}
                  alt={s.title}
                  className={
                    isTV || s.category === "Radio"
                      ? "h-12 w-16 rounded-lg border border-white/15 bg-black object-contain p-0.5"
                      : "h-12 w-10 rounded-lg border border-white/15 bg-[#121629] object-cover"
                  }
                />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-white">{s.title}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        isMovie
                          ? "bg-amber-500/20 text-amber-300"
                          : isSeries
                          ? "bg-purple-500/20 text-purple-300"
                          : isTV
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-cyan-500/20 text-cyan-300"
                      }`}
                    >
                      {isMovie ? "Film" : isSeries ? "Dizi" : isTV ? "Canlı TV" : "Radyo"}
                    </span>
                    {s.channelGroup && (
                      <span className="rounded bg-[#171c32] px-1.5 py-0.5 text-[10px] text-slate-300">
                        {s.channelGroup}
                      </span>
                    )}
                    {s.subCategory && s.subCategory !== s.channelGroup && (
                      <span className="rounded bg-[#1a2038]/80 px-1.5 py-0.5 text-[10px] text-[#c8b2ff]">
                        {s.subCategory}
                      </span>
                    )}
                    {s.isActive === false && (
                      <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                        Karantina
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="max-w-md truncate font-mono text-[10px] text-slate-500">{s.sourceUrl}</span>
                    {s.country && <span>· {countryLabel(s.country)}</span>}
                    {s.streamType && <span>· {s.streamType}</span>}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      setSwapId(swapId === s.id ? null : s.id);
                      setSwapUrl(swapId === s.id ? "" : s.sourceUrl || "");
                    }}
                    className="rounded-lg border border-cyan-700/60 bg-cyan-950/40 p-2 text-cyan-300 hover:bg-cyan-900/50"
                    title="Yayın akış kaynağını değiştir (Hot-Swap)"
                  >
                    <Repeat2 className="h-4 w-4" />
                  </button>

                  <button
                    onClick={() => onDelete(s.id)}
                    disabled={busyId === s.id}
                    className="rounded-lg border border-red-800/60 bg-red-950/40 p-2 text-red-300 hover:bg-red-900/50 disabled:opacity-50"
                    title="Çöpe taşı"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {swapId === s.id && (
                <div className="mt-3 rounded-lg border border-cyan-700/50 bg-[#121629] p-3">
                  <div className="mb-2 text-xs font-semibold text-cyan-300">
                    Yayın Akışı Kaynağını Değiştir (Hot-Swap)
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={swapUrl}
                      onChange={(e) => setSwapUrl(e.target.value)}
                      placeholder="Yeni m3u8, mp4 veya YouTube adresi girin…"
                      className="min-w-[280px] flex-1 rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-cyan-500"
                    />
                    <button
                      onClick={() => applySwap(s.id)}
                      disabled={swapBusy || !swapUrl.trim()}
                      className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
                    >
                      {swapBusy ? "Kaydediliyor…" : "Anında Değiştir"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="rounded-xl border border-dashed border-white/15 p-12 text-center text-sm text-slate-400">
            Arama kriterlerine uygun içerik bulunamadı.
          </div>
        )}
      </div>
    </section>
  );
}
