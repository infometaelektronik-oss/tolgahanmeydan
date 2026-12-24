import { useEffect, useState } from "react";
import {
  Bot,
  Cpu,
  Film,
  Globe2,
  Layers,
  Loader2,
  Play,
  Plus,
  Power,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";

type SeedRow = {
  id: string;
  url: string;
  hint: string | null;
  force_category: string | null;
  priority: number;
  disabled: boolean;
  last_scanned_at: string | null;
  last_error: string | null;
  success_count: number;
  failure_count: number;
};

export function AutonomousPanel({ onChanged }: { onChanged?: () => void }) {
  const [seeds, setSeeds] = useState<SeedRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [newUrl, setNewUrl] = useState("");
  const [newHint, setNewHint] = useState("");

  const [coreApiUrl, setCoreApiUrl] = useState("");
  const [coreApiKey, setCoreApiKey] = useState("");
  const [coreAutoSync, setCoreAutoSync] = useState(true);
  const [coreSyncing, setCoreSyncing] = useState(false);
  const [coreSaved, setCoreSaved] = useState(false);

  const [runningAgents, setRunningAgents] = useState(false);

  const [crawlInputMode, setCrawlInputMode] = useState<"url" | "raw">("url");
  const [crawlUrl, setCrawlUrl] = useState("");
  const [crawlRawText, setCrawlRawText] = useState("");
  const [crawlCategory, setCrawlCategory] = useState<"Live TV" | "Movies" | "Series" | "Radio">("Movies");
  const [crawlAutoImport, setCrawlAutoImport] = useState(true);
  const [crawlAiVision, setCrawlAiVision] = useState(true);
  const [crawling, setCrawling] = useState(false);
  const [crawlResults, setCrawlResults] = useState<any>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      const json = await adminJson("/api/admin/seeds");
      setSeeds(Array.isArray(json.seeds) ? json.seeds : []);
    } catch (e: any) {
      append(`Tohum listesi yüklenemedi: ${e?.message || "Hata"}`);
    } finally {
      setLoading(false);
    }
  };

  const loadCoreConfig = async () => {
    try {
      const data = await adminJson("/api/core-engine/config");
      setCoreApiUrl(data.apiUrl || "");
      setCoreApiKey(data.apiKey || "");
      setCoreAutoSync(data.autoSync !== false);
    } catch {}
  };

  useEffect(() => {
    refresh();
    loadCoreConfig();
  }, []);

  const append = (line: string) =>
    setLog((prev) => [`[${new Date().toLocaleTimeString("tr-TR")}] ${line}`, ...prev].slice(0, 30));

  const handleRunAgents = async () => {
    setRunningAgents(true);
    append("Çoklu Otonom Ajan Ağı başlatılıyor…");
    try {
      const data = await adminJson("/api/autonomous/run-agents", { method: "POST" });
      if (data.ok) {
        append(`Ajan Taraması Tamamlandı: ${data.totalIssuesFixed} işlem otonom olarak tamamlandı.`);
        if (data.summaryMessage) {
          append(`Sistem Özeti: "${data.summaryMessage}"`);
        }
        onChanged?.();
      } else {
        append(`Ajan hatası: ${data.error || "Bilinmeyen hata"}`);
      }
    } catch (e: any) {
      append(`Ajan ağı bağlantı hatası: ${e.message}`);
    } finally {
      setRunningAgents(false);
    }
  };

  const handleSaveCoreConfig = async () => {
    try {
      await adminJson("/api/core-engine/config", {
        method: "POST",
        body: JSON.stringify({
          apiUrl: coreApiUrl,
          apiKey: coreApiKey,
          autoSync: coreAutoSync,
        }),
      });
      setCoreSaved(true);
      append(`Core Stream Engine API adresi kaydedildi: ${coreApiUrl || "(boş)"}`);
      setTimeout(() => setCoreSaved(false), 3000);
    } catch (e: any) {
      append(`Kaydetme hatası: ${e.message}`);
    }
  };

  const handleSyncCoreEngine = async () => {
    if (!coreApiUrl.trim()) {
      append("Core Stream Engine API adresi boş. Lütfen önce API URL girin.");
      return;
    }
    setCoreSyncing(true);
    append(`Core Stream Engine ile canlı senkronizasyon başlatılıyor (${coreApiUrl})…`);
    try {
      const data = await adminJson("/api/core-engine/sync", {
        method: "POST",
        body: JSON.stringify({ apiUrl: coreApiUrl, apiKey: coreApiKey }),
      });
      if (data.ok) {
        append(
          `Senkronizasyon başarılı: ${data.stats.remoteActive || 0} uzak akış sorgulandı, ${data.stats.synced || 0} yerel akış güncellendi.`,
        );
        onChanged?.();
      } else {
        append(`Senkronizasyon hatası: ${data.error || "Bilinmeyen hata"}`);
      }
    } catch (e: any) {
      append(`Bağlantı hatası: ${e.message}`);
    } finally {
      setCoreSyncing(false);
    }
  };

  const handleRunCrawl = async () => {
    setCrawling(true);
    setCrawlResults(null);

    if (crawlInputMode === "raw") {
      if (!crawlRawText.trim()) {
        append("M3U veya link listesi metni boş.");
        setCrawling(false);
        return;
      }
      append(`M3U / Akış Metni İçe Aktarılıyor (Kategori: ${crawlCategory})…`);
      try {
        const data = await adminJson("/api/smart-tools/run", {
          method: "POST",
          body: JSON.stringify({
            action: "import-raw-m3u",
            content: crawlRawText,
            category: crawlCategory,
            enableAiVision: crawlAiVision,
          }),
        });
        if (data.ok) {
          append(
            data.summary ||
              `${data.count || 0} adet medya içeriği aktarıldı (${data.added || 0} yeni, ${data.updated || 0} güncellendi, ${data.activated || 0} aktifleştirildi).`,
          );
          await clearBootstrapCache().catch(() => {});
          window.dispatchEvent(new CustomEvent("tg-db-synced"));
          onChanged?.();
        } else {
          append(`İçe aktarma hatası: ${data.error || "İşlem başarısız"}`);
        }
      } catch (e: any) {
        append(`İçe aktarma hatası: ${e.message}`);
      } finally {
        setCrawling(false);
      }
      return;
    }

    if (!crawlUrl.trim()) {
      append("Hedef web URL adresi boş.");
      setCrawling(false);
      return;
    }

    append(`Media Crawler başlatıldı: ${crawlUrl} (Kategori: ${crawlCategory})…`);
    try {
      const data = await adminJson("/api/media-crawler/crawl", {
        method: "POST",
        body: JSON.stringify({
          url: crawlUrl.trim(),
          category: crawlCategory,
          importToStreams: crawlAutoImport,
        }),
      });
      setCrawlResults(data);
      if (data.ok) {
        append(
          `Media Crawler tamamlandı: ${data.media?.length || 0} akış tespit edildi, ${data.importedCount || 0} yayın aktarıldı.`,
        );
        onChanged?.();
      } else {
        append(`Media Crawler hatası: ${data.errors?.[0]?.reason || data.error || "Akış bulunamadı."}`);
      }
    } catch (e: any) {
      append(`Crawler bağlantı hatası: ${e.message}`);
    } finally {
      setCrawling(false);
    }
  };

  const handleRun = async () => {
    setRunning(true);
    append("Otonom kaynak taraması başlatıldı…");
    try {
      const res = await adminJson("/api/admin/autonomous/run", {
        method: "POST",
        body: JSON.stringify({ batchSize: 3 }),
      });
      if (!res.ok) throw new Error(res.error || "Tarama hatası");
      append(
        `Tamamlandı — ${res.processedSeeds ?? 0} tohum işlendi, ${res.savedItems ?? 0} yeni öğe eklendi, ${res.failed ?? 0} hata.`,
      );
      onChanged?.();
      refresh();
    } catch (e) {
      append(`Hata: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRunning(false);
    }
  };

  const handleBootstrap = async () => {
    setRunning(true);
    append("Kamuya açık Türkiye IPTV kaynakları taranıyor…");
    try {
      const res = await adminJson("/api/admin/autonomous/bootstrap", { method: "POST" });
      if (!res.ok) throw new Error(res.error || "Bootstrap hatası");
      append(
        `${res.bootstrapped ?? 0} kaynak hazır · ${res.processedSeeds ?? 0} tohum tarandı · ${res.savedItems ?? 0} yeni yayın · ${res.failed ?? 0} hata.`,
      );
      onChanged?.();
      refresh();
    } catch (e) {
      append(`Bootstrap hatası: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRunning(false);
    }
  };

  const handleAdd = async () => {
    if (!newUrl.trim()) return;
    try {
      const res = await adminJson("/api/admin/seeds/add", {
        method: "POST",
        body: JSON.stringify({ url: newUrl.trim(), hint: newHint.trim() || undefined }),
      });
      if (!res.ok) throw new Error(res.error || "Eklenemedi");
      append(`Tohum eklendi: ${newUrl}`);
      setNewUrl("");
      setNewHint("");
      refresh();
    } catch (e) {
      append(`Ekleme hatası: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-white/10 bg-[#121629] p-5">
        <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7049d7]/25 text-[#c8b2ff]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-white">Otonom Ajan Ağı &amp; Self-Healing</h3>
                <span className="rounded bg-[#7049d7]/25 px-2 py-0.5 text-[10px] font-semibold text-[#c8b2ff]">
                  NVIDIA NIM · 10 Uzman Model
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Yayın kırılmalarını, şema uyumsuzluklarını ve yanlış karantina kararlarını otonom olarak onarır ve sistem günlüğüne kaydeder.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleRunAgents}
              disabled={runningAgents}
              className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              {runningAgents ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              {runningAgents ? "Ajanlar Tarıyor…" : "Ajan Ağını Çalıştır"}
            </button>
          </div>
        </div>

        <div className="grid gap-3 pt-1 sm:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-[#171c32] p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              <span>Yayın Sağlığı &amp; Kurtarma</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Çoklu doğrulama ve çalışan yayınları otomatik kurtarma.</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#171c32] p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <Layers className="h-4 w-4" />
              <span>Kategori &amp; Şema Onarımı</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Veritabanı bütünlüğü ve doğru kategori eşleşmesi.</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#171c32] p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
              <Sparkles className="h-4 w-4" />
              <span>Otomatik İyileştirme</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Yedek kaynak aktivasyonu ve başlık/logo temizliği.</p>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#121629] p-5">
        <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Media Crawler &amp; M3U İçe Aktarma</h3>
              <p className="text-xs text-slate-400">
                Film/dizi sayfası, doğrudan .m3u8/.mp4 bağlantısı veya ham M3U metni yapıştırarak aktarım yapın.
              </p>
            </div>
          </div>
          <button
            onClick={handleRunCrawl}
            disabled={crawling}
            className="flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            {crawling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {crawling ? "İçerik Aktarılıyor…" : "Filmi / Akışı İçe Aktar"}
          </button>
        </div>

        <div className="mb-3 flex items-center gap-2">
          <button
            onClick={() => setCrawlInputMode("url")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${crawlInputMode === "url" ? "bg-cyan-500 text-slate-950" : "bg-[#171c32] text-slate-300"}`}
          >
            Web / Doğrudan Akış URL'si
          </button>
          <button
            onClick={() => setCrawlInputMode("raw")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${crawlInputMode === "raw" ? "bg-cyan-500 text-slate-950" : "bg-[#171c32] text-slate-300"}`}
          >
            Ham M3U / Çoklu Link Metni
          </button>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-400">Hedef Kategori:</span>
          {[
            { id: "Movies", label: "Film (Movies)" },
            { id: "Series", label: "Dizi (Series)" },
            { id: "Live TV", label: "Canlı TV" },
            { id: "Radio", label: "Radyo" },
          ].map((cat) => (
            <button
              key={cat.id}
              onClick={() => setCrawlCategory(cat.id as any)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                crawlCategory === cat.id ? "bg-gradient-to-r from-[#8053e8] to-[#6241c5] text-white" : "bg-[#171c32] text-slate-300 hover:bg-[#242c4c]"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {crawlInputMode === "url" ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <input
              value={crawlUrl}
              onChange={(e) => setCrawlUrl(e.target.value)}
              placeholder="Sayfa URL'si veya doğrudan .m3u8/.mp4 bağlantısı (https://...)"
              className="rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2 text-xs text-white"
            />
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2 text-xs text-slate-300">
              <input type="checkbox" checked={crawlAutoImport} onChange={(e) => setCrawlAutoImport(e.target.checked)} />
              Doğrudan Yayına Al
            </label>
          </div>
        ) : (
          <div className="space-y-2">
            <textarea
              value={crawlRawText}
              onChange={(e) => setCrawlRawText(e.target.value)}
              rows={4}
              placeholder="#EXTM3U veya her satırda bir akış linki olacak şekilde yapıştırın..."
              className="w-full rounded-lg border border-white/15 bg-[#171c32] p-3 font-mono text-xs text-white"
            />
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-cyan-200">
              <input
                type="checkbox"
                checked={crawlAiVision}
                onChange={(e) => setCrawlAiVision(e.target.checked)}
                className="accent-cyan-400"
              />
              İsimsiz kanalları canlı kare + AI görsel analiz ile tanımla
            </label>
          </div>
        )}

        {crawlResults && (
          <div className="mt-3 rounded-xl border border-white/10 bg-[#171c32] p-3 text-xs text-cyan-300">
            Keşif Sonucu: {crawlResults.media?.length || 0} akış tespit edildi ({crawlResults.importedCount || 0} yayına alındı).
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#121629] p-5">
        <div className="mb-3 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#171c32] text-[#c8b2ff]">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Core Stream Engine Bağlantısı</h3>
              <p className="text-xs text-slate-400">Harici HLS/TS çekirdek motoru ile canlı senkronizasyon.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSyncCoreEngine}
              disabled={coreSyncing}
              className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${coreSyncing ? "animate-spin" : ""}`} />
              {coreSyncing ? "Senkronize Ediliyor…" : "Şimdi Senkronize Et"}
            </button>
            <button
              onClick={handleSaveCoreConfig}
              className="rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2642]"
            >
              {coreSaved ? "Kaydedildi" : "Ayarları Kaydet"}
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1.5fr_1fr_auto]">
          <input
            value={coreApiUrl}
            onChange={(e) => setCoreApiUrl(e.target.value)}
            placeholder="Core Engine API URL"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          />
          <input
            type="password"
            value={coreApiKey}
            onChange={(e) => setCoreApiKey(e.target.value)}
            placeholder="API Güvenlik Anahtarı"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          />
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-slate-300">
            <input type="checkbox" checked={coreAutoSync} onChange={(e) => setCoreAutoSync(e.target.checked)} />
            Oto Senk
          </label>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#121629] p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Tam Otonom Sistem (URL-Specter)</h3>
              <p className="text-xs text-slate-400">Tohum M3U/IPTV kaynaklarını tarar ve yeni yayınları otomatik ayrıştırır.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleBootstrap}
              disabled={running}
              className="flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe2 className="h-4 w-4" />}
              Otomatik Kaynak Bul &amp; Tara
            </button>
            <button
              onClick={handleRun}
              disabled={running}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              {running ? "Taranıyor…" : "Şimdi Tara"}
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto]">
          <input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="Yeni tohum URL (https://…)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          />
          <input
            value={newHint}
            onChange={(e) => setNewHint(e.target.value)}
            placeholder="İpucu (opsiyonel)"
            className="rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white"
          />
          <button
            onClick={handleAdd}
            className="flex items-center gap-2 rounded-lg bg-[#171c32] px-4 py-2 text-xs font-semibold text-white hover:bg-[#242c4c]"
          >
            <Plus className="h-4 w-4" /> Tohum Ekle
          </button>
        </div>
      </div>

      {log.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-[#171c32] p-4 font-mono text-xs">
          <div className="mb-2 flex items-center gap-2 text-emerald-300">
            <Play className="h-3 w-3" /> Canlı Kayıt
          </div>
          <div className="max-h-48 space-y-1 overflow-auto">
            {log.map((l, i) => (
              <div key={i} className="text-slate-300">
                {l}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-white/10 bg-[#121629]">
        <div className="border-b border-white/10 px-4 py-3 text-xs font-semibold text-white">
          Tohum URL'ler ({seeds.length})
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400">Yükleniyor…</div>
        ) : seeds.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">Henüz tohum yok.</div>
        ) : (
          <div className="divide-y divide-white/10">
            {seeds.map((s) => (
              <div
                key={s.id}
                className={`grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-3 text-xs ${s.disabled ? "opacity-50" : ""}`}
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-white">{s.url}</div>
                  <div className="mt-1 flex flex-wrap gap-2 text-[10px] text-slate-400">
                    {s.hint && <span className="rounded bg-[#171c32] px-1.5 py-0.5">{s.hint}</span>}
                    {s.force_category && (
                      <span className="rounded bg-[#7049d7]/25 px-1.5 py-0.5 text-[#c8b2ff]">{s.force_category}</span>
                    )}
                    <span>öncelik {s.priority}</span>
                    <span className="text-emerald-300">✓ {s.success_count}</span>
                    <span className="text-red-300">✗ {s.failure_count}</span>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={async () => {
                      try {
                        await adminJson("/api/admin/seeds/toggle", {
                          method: "POST",
                          body: JSON.stringify({ id: s.id, disabled: !s.disabled }),
                        });
                        refresh();
                      } catch (e: any) {
                        append(`Tohum durum hatası: ${e.message}`);
                      }
                    }}
                    className="rounded-lg bg-[#171c32] p-2 hover:bg-[#242c4c]"
                    title={s.disabled ? "Etkinleştir" : "Devre dışı"}
                  >
                    <Power className={`h-4 w-4 ${s.disabled ? "text-slate-500" : "text-emerald-400"}`} />
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await adminJson("/api/admin/seeds/delete", {
                          method: "POST",
                          body: JSON.stringify({ id: s.id }),
                        });
                        refresh();
                      } catch (e: any) {
                        append(`Tohum silme hatası: ${e.message}`);
                      }
                    }}
                    className="rounded-lg bg-[#171c32] p-2 hover:bg-red-500/20"
                  >
                    <Trash2 className="h-4 w-4 text-red-300" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
