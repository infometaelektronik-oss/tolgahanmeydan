// SERVER-ONLY: Public Release Distribution & GitHub Releases Synchronizer
// Exposes ONLY non-sensitive release metadata, validated https:// installer links,
// platform setup guides, and public subscription tier summaries.
// NEVER exposes stream URLs, customer PII, or admin credentials.

import { getKvSetting, setKvSetting } from "./cloudsql-sync.server.ts";
import { ensureDefaultPackages, getCustomerGateConfig } from "./customers.server.ts";
import { loadStore } from "../db/native-db.ts";
import { resolveGithubToken } from "./github-sync.server.ts";

export type PlatformDownloadId =
  | "windows"
  | "macos"
  | "linux"
  | "android"
  | "android-tv"
  | "tizen"
  | "webos"
  | "web";

export type ReleaseDistributionConfig = {
  githubRepo: string;
  appVersion: string;
  releaseNotes: string;
  overrides: Partial<Record<PlatformDownloadId, string>>;
  updatedAt?: string;
};

export type GitHubReleaseAsset = {
  id: number;
  name: string;
  browserDownloadUrl: string;
  size: number;
  updatedAt: string;
};

export type ResolvedPlatformItem = {
  id: PlatformDownloadId;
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

const RELEASE_CONFIG_KV_KEY = "release_distribution_config";

const DEFAULT_RELEASE_CONFIG: ReleaseDistributionConfig = {
  githubRepo: "infometaelektronik-oss/tolgahan-meydan",
  appVersion: "1.0.0",
  releaseNotes:
    "TG NexoRA TV v1.0.0 — Windows, macOS (Apple Silicon & Intel), Linux, Android, Android TV / OTT Box, Samsung TizenOS ve LG webOS çoklu platform sürümü.",
  overrides: {},
};

export function validateSafeExternalHttpsUrl(raw: string | undefined | null): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Geçersiz indirme URL formatı: ${trimmed}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error("İndirme bağlantıları güvenlik gereği yalnızca https:// protokolünü kullanmalıdır.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error("Yerel ağ veya özel IP adresleri herkese açık indirme bağlantısı olarak kullanılamaz.");
  }
  return parsed.toString();
}

export function normalizeGithubRepoSlug(raw: string | undefined | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const cleaned = s
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleaned)) {
    throw new Error("GitHub depo formatı 'kullanici/depo-adi' şeklinde olmalıdır.");
  }
  return cleaned;
}

export async function getReleaseDistributionConfig(): Promise<ReleaseDistributionConfig> {
  const saved = await getKvSetting<Partial<ReleaseDistributionConfig>>(RELEASE_CONFIG_KV_KEY, {});
  return {
    githubRepo: saved?.githubRepo || DEFAULT_RELEASE_CONFIG.githubRepo,
    appVersion: saved?.appVersion || DEFAULT_RELEASE_CONFIG.appVersion,
    releaseNotes: saved?.releaseNotes || DEFAULT_RELEASE_CONFIG.releaseNotes,
    overrides: saved?.overrides && typeof saved.overrides === "object" ? saved.overrides : {},
    updatedAt: saved?.updatedAt,
  };
}

export async function saveReleaseDistributionConfig(
  patch: Partial<ReleaseDistributionConfig>,
): Promise<ReleaseDistributionConfig> {
  const current = await getReleaseDistributionConfig();
  const nextRepo =
    patch.githubRepo !== undefined ? normalizeGithubRepoSlug(patch.githubRepo) : current.githubRepo;
  const nextVersion =
    typeof patch.appVersion === "string" && patch.appVersion.trim()
      ? patch.appVersion.trim().slice(0, 32)
      : current.appVersion;
  const nextNotes =
    typeof patch.releaseNotes === "string" ? patch.releaseNotes.trim().slice(0, 600) : current.releaseNotes;

  const mergedOverrides: Partial<Record<PlatformDownloadId, string>> = { ...current.overrides };
  if (patch.overrides && typeof patch.overrides === "object") {
    const allowedIds: PlatformDownloadId[] = [
      "windows",
      "macos",
      "linux",
      "android",
      "android-tv",
      "tizen",
      "webos",
      "web",
    ];
    for (const id of allowedIds) {
      if (patch.overrides[id] !== undefined) {
        const cleanUrl = validateSafeExternalHttpsUrl(patch.overrides[id]);
        if (cleanUrl) mergedOverrides[id] = cleanUrl;
        else delete mergedOverrides[id];
      }
    }
  }

  const next: ReleaseDistributionConfig = {
    githubRepo: nextRepo,
    appVersion: nextVersion,
    releaseNotes: nextNotes,
    overrides: mergedOverrides,
    updatedAt: new Date().toISOString(),
  };

  await setKvSetting(RELEASE_CONFIG_KV_KEY, next);
  releaseCache = null;
  return next;
}

let releaseCache: {
  repo: string;
  fetchedAt: number;
  tagName: string;
  htmlUrl: string;
  publishedAt: string | null;
  isPrivateRepo: boolean;
  assets: GitHubReleaseAsset[];
  error?: string;
} | null = null;

async function fetchLatestGitHubRelease(repo: string, forceRefresh = false) {
  if (!repo) return null;
  const now = Date.now();
  if (!forceRefresh && releaseCache && releaseCache.repo === repo && now - releaseCache.fetchedAt < 5 * 60_000) {
    return releaseCache;
  }

  const { token } = resolveGithubToken();
  const hdrs: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "TG-NexoRA-TV-Release-Sync/2.0",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  try {
    const [repoRes, latestRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${repo}`, {
        headers: hdrs,
        signal: AbortSignal.timeout(6500),
      }).catch(() => null),
      fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: hdrs,
        signal: AbortSignal.timeout(6500),
      }),
    ]);

    const repoJson: any = repoRes?.ok ? await repoRes.json().catch(() => null) : null;
    const isPrivateRepo = Boolean(repoJson?.private);

    let data: any = null;
    if (latestRes.ok) {
      data = await latestRes.json().catch(() => null);
    } else if (latestRes.status === 404) {
      // Fallback: check recent non-draft releases (handles prereleases or releases without make_latest)
      const listRes = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=5`, {
        headers: hdrs,
        signal: AbortSignal.timeout(6500),
      }).catch(() => null);
      if (listRes?.ok) {
        const listJson: any = await listRes.json().catch(() => []);
        if (Array.isArray(listJson)) {
          const nonDrafts = listJson.filter((r: any) => r && !r.draft);
          data = nonDrafts.find((r: any) => Array.isArray(r.assets) && r.assets.length > 0) || nonDrafts[0] || null;
        }
      }
    }

    if (!data) {
      const statusMsg =
        latestRes.status === 404 || latestRes.ok
          ? "Henüz yayınlanmış GitHub Release bulunamadı"
          : `GitHub HTTP ${latestRes.status}`;
      const fallback = {
        repo,
        fetchedAt: now,
        tagName: "",
        htmlUrl: `https://github.com/${repo}/releases`,
        publishedAt: null,
        isPrivateRepo,
        assets: [] as GitHubReleaseAsset[],
        error: statusMsg,
      };
      releaseCache = fallback;
      return fallback;
    }

    const assets: GitHubReleaseAsset[] = Array.isArray(data.assets)
      ? data.assets
          .filter(
            (a: any) =>
              Number.isFinite(Number(a?.id)) &&
              typeof a?.browser_download_url === "string" &&
              a.browser_download_url.startsWith("https://"),
          )
          .map((a: any) => ({
            id: Number(a.id),
            name: String(a.name || ""),
            browserDownloadUrl: String(a.browser_download_url),
            size: Number(a.size || 0),
            updatedAt: String(a.updated_at || ""),
          }))
      : [];

    releaseCache = {
      repo,
      fetchedAt: now,
      tagName: String(data.tag_name || ""),
      htmlUrl: String(data.html_url || `https://github.com/${repo}/releases`),
      publishedAt: data.published_at ? String(data.published_at) : null,
      isPrivateRepo,
      assets,
    };
    return releaseCache;
  } catch (err: any) {
    return {
      repo,
      fetchedAt: now,
      tagName: "",
      htmlUrl: `https://github.com/${repo}/releases`,
      publishedAt: null,
      isPrivateRepo: false,
      assets: [],
      error: err?.message || "GitHub bağlantısı zaman aşımı",
    };
  }
}

export async function resolveVerifiedGithubAsset(
  assetId: number,
): Promise<{ repo: string; asset: GitHubReleaseAsset; token: string } | null> {
  if (!Number.isInteger(assetId) || assetId <= 0) return null;
  const config = await getReleaseDistributionConfig();
  if (!config.githubRepo) return null;
  const ghRelease = await fetchLatestGitHubRelease(config.githubRepo, false);
  const asset = ghRelease?.assets?.find((a) => a.id === assetId);
  if (!asset) return null;
  const { token } = resolveGithubToken();
  return { repo: config.githubRepo, asset, token };
}

function matchAssetForPlatform(id: PlatformDownloadId, assets: GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  const lower = (s: string) => s.toLowerCase();
  if (id === "windows") {
    return (
      assets.find((a) => /ozel[-_.]?kurulum.*\.exe$/i.test(lower(a.name))) ||
      assets.find((a) => /setup.*\.exe$/i.test(lower(a.name))) ||
      assets.find((a) => /\.(exe|msi)$/i.test(a.name)) ||
      assets.find((a) => /win.*\.zip$/i.test(lower(a.name))) ||
      null
    );
  }
  if (id === "macos") {
    return (
      assets.find((a) => /arm64.*\.dmg$/i.test(lower(a.name))) ||
      assets.find((a) => /\.dmg$/i.test(a.name)) ||
      assets.find((a) => /(mac|darwin).*\.zip$/i.test(lower(a.name))) ||
      null
    );
  }
  if (id === "linux") {
    return (
      assets.find((a) => /\.appimage$/i.test(a.name)) ||
      assets.find((a) => /\.deb$/i.test(a.name)) ||
      assets.find((a) => /linux.*\.(tar\.gz|zip)$/i.test(lower(a.name))) ||
      null
    );
  }
  if (id === "android-tv") {
    return (
      assets.find((a) => /(android[-_.]?tv|tv|leanback).*\.apk$/i.test(lower(a.name))) ||
      assets.find((a) => /\.apk$/i.test(a.name)) ||
      null
    );
  }
  if (id === "android") {
    return (
      assets.find((a) => /mobile.*\.apk$/i.test(lower(a.name))) ||
      assets.find((a) => !/(tv|leanback)/i.test(a.name) && /\.apk$/i.test(a.name)) ||
      assets.find((a) => /\.apk$/i.test(a.name)) ||
      assets.find((a) => /\.aab$/i.test(a.name)) ||
      null
    );
  }
  if (id === "tizen") {
    return assets.find((a) => /\.wgt$/i.test(a.name)) || null;
  }
  if (id === "webos") {
    return assets.find((a) => /\.ipk$/i.test(a.name)) || null;
  }
  return null;
}

const PLATFORM_BLUEPRINTS: Array<
  Omit<ResolvedPlatformItem, "downloadUrl" | "fileName" | "fileSizeBytes" | "version" | "sourceKind">
> = [
  {
    id: "windows",
    group: "desktop",
    name: "Windows Masaüstü",
    shortLabel: "Windows 10 / 11",
    tagline: "Donanım hızlandırmalı 64-bit tam ekran yayın istemcisi ve TGTV özel kurulum sihirbazı.",
    packageFormat: ".exe (NSIS Kurulum, Özel Sihirbaz & Taşınabilir)",
    minRequirements: "Windows 10 / 11 (x64 / ARM64) · 2 GB RAM",
    setupSteps: [
      "TG NexoRA TV kurulum .exe dosyasını indirin ve çalıştırın.",
      "Windows uyarı verirse \"Daha fazla bilgi\" ardından \"Yine de çalıştır\" seçeneğini kullanın.",
      "Kurulum tamamlandığında masaüstü kısayolundan açın ve erişim kodunuzla giriş yapın.",
    ],
  },
  {
    id: "macos",
    group: "desktop",
    name: "macOS Evrensel",
    shortLabel: "Apple Silicon (M1-M4) & Intel",
    tagline: "Apple Silicon (arm64) ve Intel (x64) Mac'ler için akıcı yerel DMG paketi.",
    packageFormat: ".dmg (arm64 & x64)",
    minRequirements: "macOS 12 Monterey ve üzeri · Apple Silicon veya Intel",
    setupSteps: [
      "Cihazınıza uygun .dmg disk kalıbını (Apple Silicon için arm64, Intel için x64) indirin ve açın.",
      "TG NexoRA TV simgesini Uygulamalar (Applications) klasörüne sürükleyin.",
      "İlk açılışta macOS sistem doğrulamasını onaylayıp hesabınızla giriş yapın.",
    ],
  },
  {
    id: "linux",
    group: "desktop",
    name: "Linux Masaüstü",
    shortLabel: "Ubuntu · Debian · Fedora · Arch",
    tagline: "Kurulumsuz AppImage ve sistem geneli DEB paketi.",
    packageFormat: ".AppImage / .deb",
    minRequirements: "x86_64 Linux · Wayland veya X11",
    setupSteps: [
      "AppImage dosyasını indirin veya Debian/Ubuntu için .deb paketini seçin.",
      "AppImage için chmod +x komutuyla çalıştırma izni verin veya Dosya Yöneticisi → Özellikler'den çalıştırılabilir yapın.",
      "Çift tıklayarak açın ve müşteri kodunuzu girin.",
    ],
  },
  {
    id: "android-tv",
    group: "tv",
    name: "Android TV & OTT Box",
    shortLabel: "TV Kumanda & D-Pad",
    tagline: "Mi Box, Nvidia Shield, Sony, TCL ve tüm Android TV kutuları için.",
    packageFormat: ".apk (Leanback TV Manifest)",
    minRequirements: "Android TV 8.0+ · D-Pad Uzaktan Kumanda · 1 GB RAM",
    setupSteps: [
      "TV uygulamanızdaki Downloader aracına veya USB belleğe APK dosyasını alın.",
      "Ayarlar > Güvenlik > Bilinmeyen Kaynaklar iznini ilgili dosya yöneticisine verin.",
      "Kurulum sonrası Ana Ekran TV Launcher üzerinden açıp kumandayla kontrol edin.",
    ],
  },
  {
    id: "android",
    group: "mobile",
    name: "Android Mobil & Tablet",
    shortLabel: "Telefon & Tablet",
    tagline: "Yatay/dikey uyumlu, düşük pil tüketimli mobil akış deneyimi.",
    packageFormat: ".apk",
    minRequirements: "Android 8.0 Oreo ve üzeri · ARM64 / ARMv7",
    setupSteps: [
      "TG-NexoRA-TV-Mobile.apk paketini cihazınıza indirin.",
      "İndirilen dosyaya dokunup paket yükleyici ile kurulumu tamamlayın.",
      "Müşteri kodunuz veya ön kayıtlı Google hesabınızla hemen izlemeye başlayın.",
    ],
  },
  {
    id: "tizen",
    group: "tv",
    name: "Samsung Smart TV",
    shortLabel: "TizenOS 5.5+",
    tagline: "Samsung TV kumanda tuşlarıyla (Geri/Medya) doğrudan uyumlu widget.",
    packageFormat: ".wgt (Tizen TV Widget)",
    minRequirements: "Samsung TizenOS 5.5 ve üzeri (2020+ Modeller)",
    setupSteps: [
      "Samsung TV Apps ekranında 1-2-3-4-5 tuşlayarak Geliştirici Modunu açın ve PC IP'nizi girin.",
      "TG-NexoRA-TV.wgt paketini USB veya Tizen Studio / tizen install ile TV'ye gönderin.",
      "Geri (Return 10009) ve Oynat/Duraklat kumanda tuşları otomatik etkinleşir.",
    ],
  },
  {
    id: "webos",
    group: "tv",
    name: "LG Smart TV",
    shortLabel: "webOS 5.0+",
    tagline: "LG Sihirli Kumanda ve webOS Back tuşu tam entegrasyonlu TV paketi.",
    packageFormat: ".ipk (LG webOS Paketi)",
    minRequirements: "LG webOS 5.0 ve üzeri · ARM TV WebEngine",
    setupSteps: [
      "LG Content Store üzerinden Developer Mode uygulamasını kurup Dev Mode'u etkinleştirin.",
      "webOS Dev Manager veya ares-install ile TG-NexoRA-TV.ipk dosyasını TV'ye yükleyin.",
      "Uygulama 1080p/4K düşük bellek profiliyle otomatik başlatılır.",
    ],
  },
  {
    id: "web",
    group: "web",
    name: "Tarayıcı & PWA Uygulaması",
    shortLabel: "Anında Kurulum (Chrome · Edge · Safari)",
    tagline: "Ek dosya indirmeden masaüstü/mobil ana ekrana uygulama olarak sabitleyin.",
    packageFormat: "Web App / Workbox PWA",
    minRequirements: "Modern Chrome, Edge, Safari veya Firefox tarayıcı",
    setupSteps: [
      "Tarayıcı adres çubuğundaki 'Uygulamayı Yükle' simgesine veya aşağıdaki yükleme butonuna tıklayın.",
      "Uygulama bağımsız pencere olarak cihazınıza sabitlenir.",
      "Üye girişi yaparak tüm kanallara ve arşivlere anında ulaşın.",
    ],
  },
];

let cachedShowcase: { payload: any; expiresAt: number } | null = null;
let inflightShowcase: Promise<any> | null = null;

export async function getPublicShowcasePayload(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedShowcase && cachedShowcase.expiresAt > now) {
    return cachedShowcase.payload;
  }
  if (!forceRefresh && inflightShowcase) {
    return inflightShowcase;
  }

  const run = async () => {
    const [config, gateConfig, packages] = await Promise.all([
      getReleaseDistributionConfig(),
      getCustomerGateConfig(),
      ensureDefaultPackages(),
    ]);

    const ghRelease = config.githubRepo
      ? await fetchLatestGitHubRelease(config.githubRepo, forceRefresh)
      : null;

    const activeVersion = ghRelease?.tagName
      ? ghRelease.tagName.replace(/^v/i, "")
      : config.appVersion;

    const platforms: ResolvedPlatformItem[] = PLATFORM_BLUEPRINTS.map((bp) => {
      const overrideUrl = config.overrides?.[bp.id];
      const ghAsset = ghRelease ? matchAssetForPlatform(bp.id, ghRelease.assets) : null;

      let downloadUrl: string | null = null;
      let fileName: string | null = null;
      let fileSizeBytes: number | null = null;
      let sourceKind: ResolvedPlatformItem["sourceKind"] = bp.id === "web" ? "pwa" : "builtin";

      const BUILTIN_FILES: Partial<Record<PlatformDownloadId, string>> = {
        windows: "TG-NexoRA-TV-Windows-Kurulum.zip",
        macos: "TG-NexoRA-TV-macOS-Kurulum.zip",
        linux: "TG-NexoRA-TV-Linux-Kurulum.zip",
        "android-tv": "TG-NexoRA-TV-Android-TV-Paketi.zip",
        android: "TG-NexoRA-TV-Android-Paketi.zip",
        tizen: "TG-NexoRA-TV-Samsung-TizenOS.wgt",
        webos: "TG-NexoRA-TV-LG-webOS-Paketi.zip",
      };

      if (overrideUrl) {
        downloadUrl = overrideUrl;
        fileName = decodeURIComponent(overrideUrl.split("/").pop() || bp.id);
        sourceKind = "override";
      } else if (ghAsset) {
        downloadUrl =
          ghRelease?.isPrivateRepo && ghAsset.id > 0
            ? `/api/public/download/github-asset/${ghAsset.id}`
            : ghAsset.browserDownloadUrl;
        fileName = ghAsset.name;
        fileSizeBytes = ghAsset.size;
        sourceKind = "github";
      } else if (bp.id !== "web" && BUILTIN_FILES[bp.id]) {
        downloadUrl = `/api/public/download/${bp.id}`;
        fileName = BUILTIN_FILES[bp.id] || null;
        sourceKind = "builtin";
      }

      return {
        ...bp,
        downloadUrl,
        fileName,
        fileSizeBytes,
        version: activeVersion,
        sourceKind,
      };
    });

    // Aggregate counts ONLY — zero stream URLs or IDs leaked
    const store = loadStore();
    const activeStreams = (store.user_streams || []).filter(
      (s: any) => !s.deleted_at && s.is_active !== false,
    );
    const liveTvCount = activeStreams.filter((s: any) => s.category === "Live TV").length;
    const moviesCount = activeStreams.filter((s: any) => s.category === "Movies").length;
    const seriesCount = activeStreams.filter((s: any) => s.category === "Series").length;
    const radioCount = activeStreams.filter((s: any) => s.category === "Radio").length;

    const payload = {
      ok: true,
      appName: "TG NexoRA TV",
      version: activeVersion,
      releaseNotes: config.releaseNotes,
      githubRepo: config.githubRepo || null,
      githubReleaseUrl: ghRelease?.htmlUrl || (config.githubRepo ? `https://github.com/${config.githubRepo}/releases` : null),
      publishedAt: ghRelease?.publishedAt || config.updatedAt || null,
      syncWarning: ghRelease?.error || null,
      stats: {
        totalActive: activeStreams.length,
        liveTvCount,
        moviesCount,
        seriesCount,
        radioCount,
        supportedPlatforms: 8,
      },
      platforms,
      packages: packages
        .filter((p) => p.isActive)
        .map((p) => ({
          slug: p.slug,
          name: p.name,
          description: p.description || "",
          priceLabel: p.priceLabel,
          durationDays: p.durationDays,
          maxDevices: p.maxDevices,
          featuresCount: p.allowedFeatures.length,
        })),
      contact: {
        renewalPhone: gateConfig.renewalPhone || "",
        renewalUrl: gateConfig.renewalUrl || "",
        contactMessage: gateConfig.contactMessage || "",
      },
    };
    cachedShowcase = { payload, expiresAt: Date.now() + 60_000 };
    return payload;
  };

  inflightShowcase = run().finally(() => {
    inflightShowcase = null;
  });
  return inflightShowcase;
}
