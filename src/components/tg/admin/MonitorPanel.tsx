import { useCallback, useEffect, useState } from "react";
import { Activity, Cpu, Database, Gauge, RefreshCw, Wifi } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

type MonitorLoad = {
  streams: { active: number; quarantine: number; trashed: number; total: number };
  seeds: { total: number; disabled: number; failing: number };
  logs24h: { total: number; errors: number; warns: number };
  proxy24h: { requests: number; bytes: number };
  latestScanAt: string | null;
  dbLatencyMs: number;
  sqlConfigured?: boolean;
  gpu?: {
    requestedMode: string;
    gpuAvailable: boolean;
    accelerator: string;
    region: string;
    gpuRegionSupported: boolean;
    recommendedGpuRegion: string;
    cpuCores: number;
    ffmpegVideoCodec: string;
  };
};

function bytesLabel(n: number) {
  if (n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(1)} ${units[i]}`;
}

function Metric({
  icon,
  label,
  value,
  sub,
  tone = "cyan",
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  tone?: "cyan" | "emerald" | "amber" | "rose";
}) {
  const tones: Record<string, string> = {
    cyan: "border-cyan-500/25 text-cyan-200",
    emerald: "border-emerald-500/25 text-emerald-200",
    amber: "border-amber-500/25 text-amber-200",
    rose: "border-rose-500/25 text-rose-200",
  };
  return (
    <div className={`rounded-xl border bg-[#0F172A] p-4 ${tones[tone]}`}>
      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider opacity-80">
        {icon} {label}
      </div>
      <div className="mt-2 font-mono text-2xl font-black text-white tabular-nums">{value}</div>
      {sub && <div className="mt-1 text-[11px] text-white/50">{sub}</div>}
    </div>
  );
}

export function MonitorPanel() {
  const [data, setData] = useState<MonitorLoad | null>(null);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await adminJson("/api/admin/monitor");
      setData(json);
    } catch (e: any) {
      setError(e?.message || "Metrikler alınamadı.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30_000);
    return () => clearInterval(t);
  }, [refresh]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-200">
            <Gauge className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-semibold text-white">Sistem Kaynak & Bant Genişliği İzleme</h3>
              {data?.sqlConfigured !== undefined && (
                <span
                  className={`font-mono text-[11px] ${
                    data.sqlConfigured ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  · {data.sqlConfigured ? "Cloud SQL Aktif" : "Yerel Depo"}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Veritabanı yanıt süresi, gerçek proxy trafiği ve son 24 saatlik API kullanımı.
            </p>
          </div>
        </div>
        <button
          onClick={refresh}
          className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Yenile
        </button>
      </div>

      {!data ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-8 text-center text-xs text-slate-400">
          {loading ? "Metrikler yükleniyor…" : error || "Metrikler alınamadı."}
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              icon={<Activity className="h-3.5 w-3.5" />}
              label="Yayındaki içerik"
              value={data.streams.active.toLocaleString("tr-TR")}
              sub={`${data.streams.quarantine.toLocaleString("tr-TR")} karantinada · toplam ${data.streams.total.toLocaleString("tr-TR")}`}
              tone="emerald"
            />
            <Metric
              icon={<Database className="h-3.5 w-3.5" />}
              label="Veritabanı gecikmesi"
              value={`${data.dbLatencyMs} ms`}
              sub={`${data.streams.trashed} kayıt geri dönüşümde`}
              tone="cyan"
            />
            <Metric
              icon={<Wifi className="h-3.5 w-3.5" />}
              label="Proxy trafiği"
              value={data.proxy24h.requests.toLocaleString("tr-TR")}
              sub={`${bytesLabel(data.proxy24h.bytes)} bant genişliği`}
              tone="amber"
            />
            <Metric
              icon={<Gauge className="h-3.5 w-3.5" />}
              label="Log olayları"
              value={data.logs24h.total.toLocaleString("tr-TR")}
              sub={`${data.logs24h.errors} hata · ${data.logs24h.warns} uyarı`}
              tone={data.logs24h.errors > 0 ? "rose" : "cyan"}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="mb-3 text-sm font-semibold text-white">Kazıyıcı kaynakları</div>
              <Bar label="Aktif tohum" value={data.seeds.total - data.seeds.disabled} max={Math.max(1, data.seeds.total)} tone="bg-emerald-400" />
              <Bar label="Devre dışı" value={data.seeds.disabled} max={Math.max(1, data.seeds.total)} tone="bg-white/30" />
              <Bar label="Hata veren" value={data.seeds.failing} max={Math.max(1, data.seeds.total)} tone="bg-rose-400" />
              <div className="mt-3 text-[11px] text-slate-400">
                Son tarama: {data.latestScanAt ? new Date(data.latestScanAt).toLocaleString("tr-TR") : "henüz yok"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="mb-3 text-sm font-semibold text-white">İçerik havuzu dağılımı</div>
              <Bar label="Yayında" value={data.streams.active} max={Math.max(1, data.streams.total)} tone="bg-emerald-400" />
              <Bar label="Karantina" value={data.streams.quarantine} max={Math.max(1, data.streams.total)} tone="bg-amber-400" />
              <Bar label="Çöp kutusu" value={data.streams.trashed} max={Math.max(1, data.streams.total)} tone="bg-rose-400" />
            </div>
          </div>

          {data.gpu && (
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Cpu className={`h-4 w-4 ${data.gpu.gpuAvailable ? "text-emerald-400" : "text-amber-300"}`} />
                  <span>Donanım &amp; Video İşleme Modu</span>
                </div>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    data.gpu.gpuAvailable
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/20 text-amber-200"
                  }`}
                >
                  {data.gpu.gpuAvailable
                    ? `NVIDIA GPU Aktif (${data.gpu.accelerator})`
                    : "CPU Modu (Fiziksel GPU Donanımı Yok)"}
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                {data.gpu.gpuAvailable
                  ? `Sunucu üzerinde NVIDIA donanım hızlandırma algılandı (${data.gpu.ffmpegVideoCodec}). Bölge: ${data.gpu.region}, ${data.gpu.cpuCores} çekirdek.`
                  : `Bu çalışma ortamında (${data.gpu.region}, ${data.gpu.cpuCores} vCPU) fiziksel NVIDIA GPU takılı değil. Yayınlar orijinal kalitesinde doğrudan tarayıcıya aktarılır; GPU dönüştürme/upscale yalnızca GPU destekli sunucuda (ör. ${data.gpu.recommendedGpuRegion}) etkinleşir.`}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Bar({ label, value, max, tone }: { label: string; value: number; max: number; tone: string }) {
  const pct = Math.min(100, Math.round((value / max) * 100));
  return (
    <div className="mb-2">
      <div className="mb-1 flex justify-between text-[11px] text-slate-400">
        <span>{label}</span>
        <span className="font-mono tabular-nums">{value.toLocaleString("tr-TR")} ({pct}%)</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
