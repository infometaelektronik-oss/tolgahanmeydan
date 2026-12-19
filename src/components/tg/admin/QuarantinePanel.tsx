import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";

export type QuarantinedItem = {
  id: string;
  title: string;
  sourceUrl: string;
  category: string;
  subCategory?: string;
  country?: string;
  isForeign?: boolean;
  quarantineReason?: string;
  failureCount?: number;
  lastError?: string;
  posterUrl?: string;
  logoUrl?: string;
  lastCheckedAt?: string;
};

export function QuarantinePanel({ onChanged }: { onChanged?: () => void }) {
  const [items, setItems] = useState<QuarantinedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterReason, setFilterReason] = useState<string>("all");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [previewItem, setPreviewItem] = useState<QuarantinedItem | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState<"all" | "selected" | null>(null);

  const showToast = (text: string, type: "success" | "error" = "success") => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const notifySynced = async () => {
    await clearBootstrapCache().catch(() => {});
    window.dispatchEvent(new Event("tg-db-synced"));
  };

  const loadQuarantine = useCallback(async () => {
    setLoading(true);
    try {
      const db = await adminJson("/api/db/data");
      const streams = (db.user_streams || []) as any[];
      const quarantined = streams
        .filter((s) => !s.deleted_at && (s.is_active === false || Boolean(s.quarantine_reason)))
        .map((s) => ({
          id: s.id,
          title: s.title || "İsimsiz",
          sourceUrl: s.source_url || "",
          category: s.category || "Live TV",
          subCategory: s.sub_category || undefined,
          country: s.country || undefined,
          isForeign: Boolean(s.is_foreign),
          quarantineReason: s.quarantine_reason || (s.failure_count > 0 ? "link_health_failed" : "manual"),
          failureCount: s.failure_count || 0,
          lastError: s.last_error || undefined,
          posterUrl: s.poster_url || s.logo_url || undefined,
          lastCheckedAt: s.last_checked_at || undefined,
        }));
      setItems(quarantined);
      setSelectedIds(new Set());
    } catch (e: any) {
      showToast(e.message || "Karantina listesi yüklenemedi", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQuarantine();
  }, [loadQuarantine]);

  const handleAction = async (id: string, action: "approve" | "delete" | "unquarantine") => {
    setBusyAction(`${id}-${action}`);
    try {
      const data = await adminJson("/api/quarantine/action", {
        method: "POST",
        body: JSON.stringify({ id, action }),
      });
      if (data.ok === false) throw new Error(data.error || "İşlem başarısız");

      setItems((prev) => prev.filter((i) => i.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      showToast(
        action === "approve" || action === "unquarantine"
          ? "İçerik onaylandı ve ana sayfada yayına alındı!"
          : "İçerik sistemden tamamen kaldırıldı.",
      );
      await notifySynced();
      onChanged?.();
    } catch (e: any) {
      showToast(e.message || "İşlem sırasında hata oluştu", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkAction = async (action: "approve_all" | "delete_all", targetIdsOverride?: string[]) => {
    const isAll = !targetIdsOverride || targetIdsOverride.length === 0;
    const ids = !isAll ? targetIdsOverride : items.map((i) => i.id);
    if (ids.length === 0) return;

    setConfirmBulkDelete(null);
    setBusyAction(action);
    try {
      const data = await adminJson("/api/quarantine/bulk", {
        method: "POST",
        body: JSON.stringify({ action, ids, confirmAll: isAll }),
      });
      if (data.ok === false) throw new Error(data.error || "Toplu işlem başarısız");

      const idSet = new Set(ids);
      setItems((prev) => prev.filter((i) => !idSet.has(i.id)));
      setSelectedIds(new Set());
      showToast(
        action === "approve_all"
          ? `${data.count || ids.length} içerik onaylanıp yayına alındı!`
          : `${data.count || ids.length} içerik kalıcı silindi.`,
      );
      await notifySynced();
      onChanged?.();
    } catch (e: any) {
      showToast(e.message || "Hata oluştu", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunHealthSweep = async () => {
    setBusyAction("sweep");
    try {
      const data = await adminJson("/api/smart-tools/run", {
        method: "POST",
        body: JSON.stringify({ action: "quarantine-sweep" }),
      });
      if (data.ok === false) throw new Error(data.error || "Tarama başarısız");

      showToast(
        data.summary ||
          `Tarama tamamlandı: ${data.restored || 0} çalışan yayın kurtarıldı, ${data.quarantined || 0} link karantinaya alındı.`,
      );
      await notifySynced();
      loadQuarantine();
      onChanged?.();
    } catch (e: any) {
      showToast(e.message || "Tarama hatası", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const isLowQualityReason = (r?: string) => Boolean(r && r.startsWith("low_quality"));
  const isHealthReason = (r?: string, fails?: number) =>
    Boolean(
      r === "link_health_failed" ||
        r === "dead_upstream_link" ||
        r === "http_5xx_error" ||
        r === "broken_ts_404" ||
        r === "stream_offline" ||
        r?.startsWith("youtube_") ||
        (fails && fails > 0),
    );

  const filtered = items.filter((item) => {
    const matchSearch =
      !search ||
      item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.sourceUrl.toLowerCase().includes(search.toLowerCase());
    const matchReason =
      filterReason === "all" ||
      (filterReason === "link_health_failed" && isHealthReason(item.quarantineReason, item.failureCount)) ||
      (filterReason === "low_quality" && isLowQualityReason(item.quarantineReason)) ||
      (filterReason === "duplicate" && item.quarantineReason === "duplicate_merged") ||
      (filterReason === "manual" &&
        !isHealthReason(item.quarantineReason, item.failureCount) &&
        !isLowQualityReason(item.quarantineReason) &&
        item.quarantineReason !== "duplicate_merged");
    return matchSearch && matchReason;
  });

  const countHealthFailed = items.filter((i) => isHealthReason(i.quarantineReason, i.failureCount)).length;
  const countLowQuality = items.filter((i) => isLowQualityReason(i.quarantineReason)).length;
  const countDuplicate = items.filter((i) => i.quarantineReason === "duplicate_merged").length;
  const countManual = items.length - countHealthFailed - countLowQuality - countDuplicate;

  const reasonBadge = (reason?: string, fails?: number) => {
    if (isHealthReason(reason, fails)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-xs font-bold text-red-300">
          <AlertTriangle className="h-3 w-3" /> {reason && reason !== "link_health_failed" ? reason : "Bozuk Link"} ({fails || 1} hata)
        </span>
      );
    }
    if (isLowQualityReason(reason)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-300">
          Düşük Çözünürlük
        </span>
      );
    }
    if (reason === "duplicate_merged") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#9565ff]/40 bg-[#7049d7]/20 px-2.5 py-0.5 text-xs font-bold text-[#c8b2ff]">
          Mükerrer Kopya
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-purple-500/40 bg-purple-500/15 px-2.5 py-0.5 text-xs font-bold text-purple-300">
        Onay Bekliyor
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-2xl px-5 py-3 shadow-2xl backdrop-blur transition-all ${
            toast.type === "success"
              ? "border border-emerald-500/50 bg-emerald-950/90 text-emerald-200"
              : "border border-red-500/50 bg-red-950/90 text-red-200"
          }`}
        >
          {toast.type === "success" ? <Check className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          <span className="text-sm font-bold">{toast.text}</span>
        </div>
      )}

      {/* Header & Stats Banner */}
      <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-r from-amber-950/40 via-slate-900/60 to-purple-950/40 p-6 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-black text-white">Karantina & Onay Mekanizması</h2>
              <p className="text-xs text-white/60">
                Oynatılamayan, HTTP hatası veren veya yönetici onayı bekleyen engellenmiş içerikler.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleRunHealthSweep}
              disabled={busyAction !== null}
              className="flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-black hover:bg-amber-400 disabled:opacity-50"
            >
              {busyAction === "sweep" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Çoklu Doğrulama Tara &amp; Kurtar
            </button>
            <button
              onClick={() => handleBulkAction("approve_all")}
              disabled={items.length === 0 || busyAction !== null}
              className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {busyAction === "approve_all" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Tümünü Yayına Al ({items.length})
            </button>
            {confirmBulkDelete === "all" ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-red-500/50 bg-red-950/80 px-3 py-1.5">
                <span className="text-xs font-bold text-red-200">{items.length} kayıt kalıcı silinsin mi?</span>
                <button
                  type="button"
                  onClick={() => handleBulkAction("delete_all")}
                  disabled={busyAction !== null}
                  className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-black text-white hover:bg-red-500"
                >
                  Evet, Sil
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(null)}
                  className="rounded-lg bg-[#171c32] px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-[#242c4c]"
                >
                  İptal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBulkDelete("all")}
                disabled={items.length === 0 || busyAction !== null}
                className="flex items-center gap-2 rounded-xl bg-red-600/80 px-4 py-2 text-xs font-black text-white hover:bg-red-600 disabled:opacity-50"
              >
                {busyAction === "delete_all" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                Tümünü Kalıcı Sil
              </button>
            )}
          </div>
        </div>

        {/* Metric Cards */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div
            onClick={() => setFilterReason("all")}
            className={`cursor-pointer rounded-2xl border p-3 transition ${
              filterReason === "all" ? "border-amber-500 bg-amber-500/15" : "border-white/10 bg-black/40 hover:bg-white/5"
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/50">Toplam Karantinada</div>
            <div className="mt-1 text-2xl font-black text-amber-300">{items.length}</div>
          </div>
          <div
            onClick={() => setFilterReason("link_health_failed")}
            className={`cursor-pointer rounded-2xl border p-3 transition ${
              filterReason === "link_health_failed"
                ? "border-red-500 bg-red-500/15"
                : "border-white/10 bg-black/40 hover:bg-white/5"
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-red-300/80">Bozuk Linkler</div>
            <div className="mt-1 text-2xl font-black text-red-400">{countHealthFailed}</div>
          </div>
          <div
            onClick={() => setFilterReason("low_quality")}
            className={`cursor-pointer rounded-2xl border p-3 transition ${
              filterReason === "low_quality"
                ? "border-amber-400 bg-amber-400/15"
                : "border-white/10 bg-black/40 hover:bg-white/5"
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300/80">Düşük Kalite</div>
            <div className="mt-1 text-2xl font-black text-amber-400">{countLowQuality}</div>
          </div>
          <div
            onClick={() => setFilterReason("manual")}
            className={`cursor-pointer rounded-2xl border p-3 transition ${
              filterReason === "manual"
                ? "border-purple-400 bg-purple-400/15"
                : "border-white/10 bg-black/40 hover:bg-white/5"
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-purple-300/80">Onay Bekleyen</div>
            <div className="mt-1 text-2xl font-black text-purple-300">{countManual}</div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Karantinadaki içeriklerde ara (başlık, URL)..."
            className="w-full rounded-xl border border-white/15 bg-black/50 py-2.5 pl-10 pr-4 text-sm text-white placeholder-white/40 outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: "all", label: "Tümü" },
            { id: "link_health_failed", label: "Bozuk Linkler" },
            { id: "low_quality", label: "Düşük Kalite" },
            { id: "duplicate", label: "Mükerrer" },
            { id: "manual", label: "Bekleyenler" },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilterReason(f.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                filterReason === f.id
                  ? "bg-amber-500 text-black shadow-lg shadow-amber-500/20"
                  : "bg-white/10 text-white/70 hover:bg-white/15"
              }`}
            >
              {f.label}
            </button>
          ))}
          <button
            onClick={loadQuarantine}
            className="flex items-center gap-1 rounded-xl bg-white/10 p-2 text-white/70 hover:bg-white/20"
            title="Yenile"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* List / Table Component */}
      <div className="rounded-3xl border border-white/10 bg-black/40 p-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 text-white/60">
            <Loader2 className="mb-3 h-8 w-8 animate-spin text-amber-400" />
            <p className="text-sm">Karantinadaki içerikler yükleniyor...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center text-white/60">
            <CheckCircle2 className="mb-3 h-12 w-12 text-emerald-400/80" />
            <h3 className="text-base font-bold text-white">Karantinada İçerik Yok!</h3>
            <p className="mt-1 max-w-md text-xs text-white/50">
              Tüm yayınlar aktif ve onaylanmış durumda. Bozuk linkleri tespit etmek için yukarıdaki "Bozuk Linkleri Tara"
              butonuna tıklayabilirsiniz.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {selectedIds.size > 0 && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-[#121629] px-3 py-2 text-xs">
                <span className="font-semibold text-slate-200 tabular-nums">
                  {selectedIds.size} içerik seçildi
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleBulkAction("approve_all", Array.from(selectedIds))}
                    disabled={busyAction !== null}
                    className="rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    Seçilenleri Onayla ({selectedIds.size})
                  </button>
                  {confirmBulkDelete === "selected" ? (
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-rose-200">Emin misiniz?</span>
                      <button
                        type="button"
                        onClick={() => handleBulkAction("delete_all", Array.from(selectedIds))}
                        disabled={busyAction !== null}
                        className="rounded-md bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500"
                      >
                        Evet, Sil ({selectedIds.size})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmBulkDelete(null)}
                        className="rounded-md bg-[#171c32] px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-[#242c4c]"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDelete("selected")}
                      disabled={busyAction !== null}
                      className="rounded-md bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      Seçilenleri Sil ({selectedIds.size})
                    </button>
                  )}
                </div>
              </div>
            )}
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[11px] font-black uppercase tracking-wider text-white/40">
                  <th className="pb-3 pl-2 w-8">
                    <input
                      type="checkbox"
                      checked={filtered.length > 0 && filtered.every((i) => selectedIds.has(i.id))}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedIds(new Set(filtered.map((i) => i.id)));
                        else setSelectedIds(new Set());
                      }}
                      className="h-4 w-4 accent-amber-500"
                    />
                  </th>
                  <th className="pb-3 pl-2">İçerik Başlığı</th>
                  <th className="pb-3">Kategori &amp; Ülke</th>
                  <th className="pb-3">Karantina Nedeni</th>
                  <th className="pb-3">Kaynak Adresi</th>
                  <th className="pb-3 pr-2 text-right">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filtered.map((item) => {
                  const isBusyThis = busyAction?.startsWith(item.id);
                  const isSelected = selectedIds.has(item.id);
                  return (
                    <tr key={item.id} className="transition hover:bg-white/[0.02]">
                      <td className="py-3.5 pl-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(item.id)) next.delete(item.id);
                              else next.add(item.id);
                              return next;
                            })
                          }
                          className="h-4 w-4 accent-amber-500"
                        />
                      </td>
                      <td className="py-3.5 pl-2">
                        <div className="flex items-center gap-3">
                          <div className="relative h-10 w-14 flex-shrink-0 overflow-hidden rounded-xl bg-black/70 p-0.5">
                            {item.posterUrl ? (
                              <img src={item.posterUrl} alt={item.title} className="h-full w-full object-contain" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-xs font-black text-white/40">
                                TG
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 max-w-[260px]">
                            <div className="truncate font-black text-white">{item.title}</div>
                            {item.lastError && (
                              <div className="truncate text-[10px] text-red-300/80">{item.lastError}</div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 text-xs">
                        <div className="flex flex-col gap-1">
                          <span className="font-bold text-purple-300">{item.category}</span>
                          <span className="text-[10px] text-white/50">
                            {item.isForeign ? "🌍 Yabancı" : "🇹🇷 Türkiye"}
                            {item.subCategory ? ` · ${item.subCategory}` : ""}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5">{reasonBadge(item.quarantineReason, item.failureCount)}</td>

                      <td className="py-3.5 font-mono text-xs">
                        <div className="flex max-w-[260px] items-center gap-2">
                          <span className="truncate text-white/60">{item.sourceUrl}</span>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(item.sourceUrl);
                              showToast("Kaynak adresi panoya kopyalandı!");
                            }}
                            className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-white"
                            title="Kopyala"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </div>
                      </td>

                      <td className="py-3.5 pr-2 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setPreviewItem(item)}
                            className="rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white/80 hover:bg-white/20"
                            title="Önizle"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleAction(item.id, "approve")}
                            disabled={isBusyThis}
                            className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-black text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" /> Onayla
                          </button>
                          <button
                            onClick={() => handleAction(item.id, "unquarantine")}
                            disabled={isBusyThis}
                            className="flex items-center gap-1 rounded-xl bg-amber-500/20 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
                            title="Karantinadan çıkar"
                          >
                            <Undo2 className="h-3.5 w-3.5" /> Çıkar
                          </button>
                          <button
                            onClick={() => handleAction(item.id, "delete")}
                            disabled={isBusyThis}
                            className="rounded-xl bg-red-500/20 p-1.5 text-red-300 hover:bg-red-500/40 disabled:opacity-50"
                            title="Kalıcı Sil"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Video Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-3xl border border-white/20 bg-[#090b14] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-black text-white">{previewItem.title}</h3>
                <p className="truncate text-xs text-white/50">{previewItem.sourceUrl}</p>
              </div>
              <button
                onClick={() => setPreviewItem(null)}
                className="rounded-full bg-white/10 p-2 text-white/80 hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="relative aspect-video overflow-hidden rounded-2xl bg-black">
              <QuarantineVideoPreview url={previewItem.sourceUrl} />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => {
                  handleAction(previewItem.id, "approve");
                  setPreviewItem(null);
                }}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white"
              >
                <Check className="h-4 w-4" /> Onayla ve Yayına Al
              </button>
              <button
                onClick={() => setPreviewItem(null)}
                className="rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white/70"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function extractYouTubeId(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.hostname.includes("youtu.be")) return u.pathname.slice(1).split("/")[0] || null;
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    const m = u.pathname.match(/\/(?:embed|shorts|live)\/([^/?#]+)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function QuarantineVideoPreview({ url }: { url: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytId = extractYouTubeId(url);

  useEffect(() => {
    if (ytId) return;
    const video = videoRef.current;
    if (!video) return;
    const proxied = `/api/public/stream-proxy?url=${encodeURIComponent(url)}`;
    const isHls = /\.m3u8(\?|$|#)/i.test(url) || url.toLowerCase().includes("m3u8");
    let hls: Hls | null = null;

    if (isHls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false, maxBufferLength: 30, fragLoadingMaxRetry: 4 });
      hls.loadSource(proxied);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
    } else {
      video.src = proxied;
      video.play().catch(() => {});
    }

    return () => {
      hls?.destroy();
    };
  }, [url, ytId]);

  if (ytId) {
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0`}
        title="Önizleme"
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        className="h-full w-full border-0"
      />
    );
  }

  return (
    <video
      ref={videoRef}
      controls
      autoPlay
      playsInline
      className="h-full w-full object-contain"
    />
  );
}
