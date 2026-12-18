import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  Monitor,
  Phone,
  ShieldCheck,
  Smartphone,
  Tv,
} from "lucide-react";
import { detectRuntimePlatform, type RuntimePlatformInfo } from "@/lib/platform.client";
import { resolveApiUrl } from "@/lib/customer-session.client";
import heroShowcaseImg from "@/assets/images/tg_nexora_devices_showcase_1796600722798.jpg";

export const Route = createFileRoute("/indir")({
  head: () => ({
    meta: [
      { title: "TG NexoRA TV — İndir & Platformlar" },
      {
        name: "description",
        content:
          "TG NexoRA TV uygulamasını Windows, macOS, Linux, Android, Android TV / OTT Box, Samsung TizenOS ve LG webOS cihazlarınıza indirin.",
      },
    ],
  }),
  component: IndirShowcasePage,
});

type PlatformGroup = "all" | "desktop" | "tv" | "mobile" | "web";

type ResolvedPlatformItem = {
  id: "windows" | "macos" | "linux" | "android" | "android-tv" | "tizen" | "webos" | "web";
  group: "desktop" | "mobile" | "tv" | "web";
  name: string;
  shortLabel: string;
  tagline: string;
  packageFormat: string;
  minRequirements: string;
  downloadUrl: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  version: string;
  sourceKind: "github" | "override" | "builtin" | "pwa" | "guide";
  setupSteps: string[];
};

type ShowcasePayload = {
  ok: boolean;
  appName: string;
  version: string;
  releaseNotes: string;
  githubRepo: string | null;
  githubReleaseUrl: string | null;
  publishedAt: string | null;
  stats: {
    totalActive: number;
    liveTvCount: number;
    moviesCount: number;
    seriesCount: number;
    radioCount: number;
    supportedPlatforms: number;
  };
  platforms: ResolvedPlatformItem[];
  packages: Array<{
    slug: string;
    name: string;
    description: string;
    priceLabel: string;
    durationDays: number;
    maxDevices: number;
    featuresCount: number;
  }>;
  contact: {
    renewalPhone: string;
    renewalUrl: string;
    contactMessage: string;
  };
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function formatBytes(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function platformIcon(id: ResolvedPlatformItem["id"]) {
  switch (id) {
    case "windows":
    case "macos":
    case "linux":
      return Laptop;
    case "android-tv":
    case "tizen":
    case "webos":
      return Tv;
    case "android":
      return Smartphone;
    case "web":
    default:
      return Globe;
  }
}

function mapRuntimeToDownloadId(runtime: RuntimePlatformInfo | null): ResolvedPlatformItem["id"] {
  if (!runtime) return "web";
  if (runtime.id === "ott") return "android-tv";
  if (runtime.id === "ios") return "web";
  return runtime.id as ResolvedPlatformItem["id"];
}

function IndirShowcasePage() {
  const [data, setData] = useState<ShowcasePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [groupFilter, setGroupFilter] = useState<PlatformGroup>("all");
  const [expandedGuides, setExpandedGuides] = useState<Record<string, boolean>>({});
  const [runtime, setRuntime] = useState<RuntimePlatformInfo | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaNotice, setPwaNotice] = useState<string | null>(null);

  useEffect(() => {
    setRuntime(detectRuntimePlatform());

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    fetch(resolveApiUrl("/api/public/showcase"))
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok) setData(json);
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

  const triggerPwaInstall = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const res = await installPrompt.userChoice;
      if (res.outcome === "accepted") {
        setPwaNotice("TG NexoRA TV cihazınızın uygulama ekranına eklendi.");
        setInstallPrompt(null);
      }
      return;
    }
    setPwaNotice(
      "Tarayıcı adres çubuğundaki 'Uygulamayı Yükle' simgesini veya Paylaş → Ana Ekrana Ekle seçeneğini kullanarak anında kurabilirsiniz.",
    );
  };

  const detectedPlatformId = useMemo(() => mapRuntimeToDownloadId(runtime), [runtime]);

  const detectedPlatform = useMemo(() => {
    if (!data?.platforms) return null;
    return data.platforms.find((p) => p.id === detectedPlatformId) || data.platforms[0] || null;
  }, [data, detectedPlatformId]);

  const filteredPlatforms = useMemo(() => {
    if (!data?.platforms) return [];
    if (groupFilter === "all") return data.platforms;
    return data.platforms.filter((p) => p.group === groupFilter);
  }, [data, groupFilter]);

  const toggleGuide = (id: string) => {
    setExpandedGuides((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="min-h-screen bg-[#050508] text-slate-100 selection:bg-violet-600/40">
      {/* 3-Zone Quiet Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#050508]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <Link to="/indir" className="flex items-center gap-3">
            <img
              src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
              alt="TG NexoRA TV"
              className="h-9 w-9 rounded-lg border border-slate-800 bg-black object-contain p-0.5"
            />
            <span
              className="text-base font-bold tracking-wider text-white sm:text-lg"
              style={{ fontFamily: "Orbitron, sans-serif" }}
            >
              TG NexoRA TV
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-300 md:flex">
            <a href="#platformlar" className="transition hover:text-white">
              Platformlar
            </a>
            <a href="#altyapi" className="transition hover:text-white">
              Altyapı
            </a>
            <a href="#paketler" className="transition hover:text-white">
              Paketler
            </a>
          </nav>

          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-violet-500 sm:text-sm"
          >
            Üye Girişi Yap
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 sm:px-8">
        {/* Hero Section */}
        <section className="grid items-center gap-10 border-b border-slate-800/80 py-12 lg:grid-cols-[1.05fr_0.95fr] lg:py-20">
          <div className="space-y-6">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-400">
              {data ? `Sürüm ${data.version} · 8 Platform Tek Çekirdek` : "Çoklu Platform Yayın İstemcisi"}
            </p>

            <h1
              className="font-bold tracking-tight text-white"
              style={{
                fontFamily: "Orbitron, sans-serif",
                fontSize: "clamp(2.15rem, 3.8vw, 3.4rem)",
                lineHeight: 1.12,
              }}
            >
              Tek Üyelik ile Televizyon, Masaüstü ve Mobilde Akıcı Yayın.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-300">
              {data?.releaseNotes ||
                "Canlı TV kanalları, diziler, sinema filmleri ve 7/24 TG TV yayınlarını düşük bellek tüketimi ve tam uzaktan kumanda uyumuyla her ekranınızda izleyin."}
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              {detectedPlatform?.downloadUrl ? (
                <a
                  href={detectedPlatform.downloadUrl}
                  download={detectedPlatform.downloadUrl.startsWith("/api/") ? (detectedPlatform.fileName || undefined) : undefined}
                  target={detectedPlatform.downloadUrl.startsWith("/api/") ? undefined : "_blank"}
                  rel={detectedPlatform.downloadUrl.startsWith("/api/") ? undefined : "noreferrer"}
                  onClick={() =>
                    setPwaNotice(
                      `${detectedPlatform.name} kurulum paketi (${detectedPlatform.fileName || detectedPlatform.packageFormat}) indiriliyor.`,
                    )
                  }
                  className="inline-flex items-center gap-2.5 rounded-xl bg-violet-600 px-6 py-3.5 text-sm font-bold text-white transition hover:bg-violet-500"
                >
                  <Download className="h-4 w-4" />
                  {detectedPlatform.name} İçin İndir ({detectedPlatform.packageFormat.split(" ")[0]})
                </a>
              ) : (
                <button
                  type="button"
                  onClick={triggerPwaInstall}
                  className="inline-flex items-center gap-2.5 rounded-xl bg-violet-600 px-6 py-3.5 text-sm font-bold text-white transition hover:bg-violet-500"
                >
                  <Download className="h-4 w-4" />
                  {runtime ? `${runtime.label} Uygulamasını Yükle` : "Uygulamayı Cihaza Kur"}
                </button>
              )}

              <a
                href="#platformlar"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#0B1120] px-5 py-3.5 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                Tüm Platformları Gör
              </a>
            </div>

            {pwaNotice && (
              <div className="max-w-lg rounded-xl border border-emerald-700/60 bg-emerald-950/40 px-4 py-3 text-xs leading-relaxed text-emerald-200">
                {pwaNotice}
              </div>
            )}

            {detectedPlatformId === "windows" && (
              <p className="max-w-lg rounded-xl border border-amber-500/30 bg-amber-950/30 px-4 py-2.5 text-xs leading-relaxed text-amber-200">
                Windows uyarı verirse &quot;Daha fazla bilgi&quot; ardından &quot;Yine de çalıştır&quot; seçeneğini kullanın.
              </p>
            )}

            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 font-mono text-xs text-slate-400">
              <span>Windows · macOS · Linux</span>
              <span>Android · Android TV / OTT</span>
              <span>Samsung TizenOS · LG webOS</span>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0B1120]">
            <img
              src={heroShowcaseImg}
              alt="TG NexoRA TV Smart TV, dizüstü bilgisayar ve mobil uygulama önizlemesi"
              className="aspect-video w-full object-cover"
            />
          </div>
        </section>

        {/* Section 01: Multi-Platform Download Matrix */}
        <section id="platformlar" className="border-b border-slate-800/80 py-14 lg:py-20">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="font-mono text-xs font-semibold tracking-widest text-violet-400">01</span>
              <h2
                className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl"
                style={{ fontFamily: "Orbitron, sans-serif" }}
              >
                Platform İndirme ve Kurulum Merkezi
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-slate-400">
                GitHub Actions derleme hattından çıkan kurulum paketlerini doğrudan indirebilir veya Smart TV yan yükleme adımlarını izleyebilirsiniz.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-800 bg-[#0B1120] p-1">
              {(
                [
                  { id: "all", label: "Tümü (8)" },
                  { id: "tv", label: "Smart TV & OTT" },
                  { id: "desktop", label: "Masaüstü" },
                  { id: "mobile", label: "Android Mobil" },
                  { id: "web", label: "Web / PWA" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGroupFilter(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    groupFilter === tab.id
                      ? "bg-violet-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-56 animate-pulse rounded-2xl border border-slate-800 bg-[#0B1120]" />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredPlatforms.map((plat, index) => {
                const Icon = platformIcon(plat.id);
                const isDetected = plat.id === detectedPlatformId;
                const isExpanded = Boolean(expandedGuides[plat.id]);
                const sizeText = formatBytes(plat.fileSizeBytes);
                const highlightSpan =
                  groupFilter === "all" && (index === 0 || plat.id === "android-tv")
                    ? "lg:col-span-2"
                    : "";

                return (
                  <article
                    key={plat.id}
                    className={`flex flex-col justify-between rounded-2xl border bg-[#0B1120] p-5 transition ${
                      isDetected ? "border-violet-500/70" : "border-slate-800 hover:border-slate-700"
                    } ${highlightSpan}`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-[#050508] text-violet-400">
                            <Icon className="h-5 w-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-white">{plat.name}</h3>
                            <p className="text-xs text-slate-400">{plat.shortLabel}</p>
                          </div>
                        </div>

                        {isDetected && (
                          <span className="rounded border border-violet-500/40 bg-violet-950/60 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-200">
                            Cihazınız
                          </span>
                        )}
                      </div>

                      <p className="mt-3 text-xs leading-relaxed text-slate-300">{plat.tagline}</p>

                      <div className="mt-4 space-y-1 border-t border-slate-800/80 pt-3 font-mono text-[11px] text-slate-400">
                        <div>Paket: {plat.packageFormat}</div>
                        <div>Gereksinim: {plat.minRequirements}</div>
                        {plat.fileName && (
                          <div className="text-emerald-400">
                            Dosya: {plat.fileName} {sizeText ? `(${sizeText})` : ""}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-5 space-y-2.5">
                      {plat.id === "windows" && (
                        <p className="rounded-lg border border-amber-500/25 bg-amber-950/25 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
                          Windows uyarı verirse &quot;Daha fazla bilgi&quot; ardından &quot;Yine de çalıştır&quot; seçeneğini kullanın.
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {plat.id === "web" ? (
                          <button
                            type="button"
                            onClick={triggerPwaInstall}
                            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-500"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Tarayıcıda / PWA Olarak Kur
                          </button>
                        ) : plat.downloadUrl ? (
                          <a
                            href={plat.downloadUrl}
                            download={plat.downloadUrl.startsWith("/api/") ? (plat.fileName || undefined) : undefined}
                            target={plat.downloadUrl.startsWith("/api/") ? undefined : "_blank"}
                            rel={plat.downloadUrl.startsWith("/api/") ? undefined : "noreferrer"}
                            onClick={() =>
                              setPwaNotice(
                                `${plat.name} paketi (${plat.fileName || plat.packageFormat}) indiriliyor.`,
                              )
                            }
                            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-violet-500"
                          >
                            <Download className="h-3.5 w-3.5" />
                            İndir ({plat.sourceKind === "builtin" ? (plat.fileName?.split(".").pop()?.toUpperCase() || "PAKET") : `v${plat.version}`})
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleGuide(plat.id)}
                            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-[#050508] px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:border-slate-500"
                          >
                            <Monitor className="h-3.5 w-3.5" />
                            Kurulum Adımlarını Aç
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => toggleGuide(plat.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-800"
                        >
                          Rehber
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>
                      </div>

                      {isExpanded && (
                        <ol className="space-y-1.5 rounded-xl border border-slate-800 bg-[#050508] p-3 text-xs leading-relaxed text-slate-300">
                          {plat.setupSteps.map((step, i) => (
                            <li key={i} className="flex gap-2">
                              <span className="font-mono text-violet-400">{i + 1}.</span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 02: Concrete Proof & Architecture Guarantees */}
        <section id="altyapi" className="border-b border-slate-800/80 py-14 lg:py-20">
          <div className="mb-8">
            <span className="font-mono text-xs font-semibold tracking-widest text-violet-400">02</span>
            <h2
              className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl"
              style={{ fontFamily: "Orbitron, sans-serif" }}
            >
              Ölçülebilir Yayın Altyapısı ve TV Optimizasyonu
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-5">
              <div className="font-mono text-3xl font-bold text-white tabular-nums">
                {data ? data.stats.totalActive.toLocaleString("tr-TR") : "—"}
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-200">Aktif Doğrulanmış Akış</div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Canlı TV, radyo, yerli/yabancı diziler ve sinema arşivini tek merkezde birleştirir.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-5">
              <div className="flex items-center gap-2 font-mono text-3xl font-bold text-emerald-400 tabular-nums">
                <ShieldCheck className="h-6 w-6" />
                <span>7/24</span>
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-200">Otonom YouTube Denetimi</div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Açılmayan veya gömme engelli dizi/film bağlantıları otomatik karantinaya alınır.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-5">
              <div className="flex items-center gap-2 font-mono text-3xl font-bold text-violet-400 tabular-nums">
                <Cpu className="h-6 w-6" />
                <span>D-Pad</span>
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-200">Akıllı TV & Kutu Uyumluluğu</div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                TizenOS (10009), webOS (461) ve Android TV Leanback kumanda tuşlarına tam tepki verir.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-5">
              <div className="font-mono text-3xl font-bold text-white tabular-nums">8</div>
              <div className="mt-1 text-sm font-semibold text-slate-200">Resmi Derleme Hedefi</div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Windows, macOS, Linux, Android, Android TV, TizenOS, webOS ve Web/PWA aynı sürümde.
              </p>
            </div>
          </div>
        </section>

        {/* Section 03: Packages & Membership CTA */}
        <section id="paketler" className="py-14 lg:py-20">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="font-mono text-xs font-semibold tracking-widest text-violet-400">03</span>
              <h2
                className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl"
                style={{ fontFamily: "Orbitron, sans-serif" }}
              >
                Üyelik Paketleri ve Aktivasyon
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-slate-400">
                Müşteri erişim kodunuzu aldıktan sonra tüm desteklenen cihazlarınızdan aynı üyelikle giriş yapabilirsiniz.
              </p>
            </div>

            {(data?.contact.renewalPhone || data?.contact.renewalUrl) && (
              <div className="flex flex-wrap items-center gap-2.5">
                {data.contact.renewalPhone && (
                  <span className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#0B1120] px-4 py-2.5 font-mono text-xs text-white">
                    <Phone className="h-3.5 w-3.5 text-emerald-400" />
                    {data.contact.renewalPhone}
                  </span>
                )}
                {data.contact.renewalUrl && (
                  <a
                    href={data.contact.renewalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-500"
                  >
                    Yeni Üyelik Talep Et
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {(data?.packages || []).map((pkg) => (
              <div
                key={pkg.slug}
                className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0B1120] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-white">{pkg.name}</h3>
                    <span className="font-mono text-xs text-slate-400">{pkg.maxDevices} Cihaz</span>
                  </div>
                  <div className="mt-3 font-mono text-2xl font-bold text-violet-300">{pkg.priceLabel}</div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">{pkg.description}</p>
                </div>

                <div className="mt-5 border-t border-slate-800/80 pt-4">
                  <div className="mb-3 flex items-center gap-2 text-xs text-slate-300">
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span>{pkg.featuresCount} aktif modül dahil</span>
                  </div>
                  <Link
                    to="/"
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#050508] py-2 text-xs font-semibold text-white transition hover:border-violet-500"
                  >
                    Kod ile Giriş Yap
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 bg-[#040407]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-7 text-xs text-slate-500 sm:px-8">
          <div className="flex items-center gap-2.5 text-slate-300">
            <span className="font-bold tracking-wider" style={{ fontFamily: "Orbitron, sans-serif" }}>
              TG NexoRA TV
            </span>
            <span>· Çoklu Platform Yayın Sistemi</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link to="/" className="hover:text-slate-300">
              Üye Girişi
            </Link>
            <Link to="/admin" className="hover:text-slate-300">
              Yönetim Konsolu
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
