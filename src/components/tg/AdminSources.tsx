import { Component, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  Bot,
  Calendar,
  ChevronRight,
  Cpu,
  Database,
  Download,
  FileUp,
  FolderTree,
  HeartPulse,
  Home,
  KeyRound,
  Layers,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Monitor,
  Plus,
  ScrollText,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Tv,
  UserCheck,
  Users,
  Wrench,
  X,
} from "lucide-react";
import {
  adminFetch,
  adminJson,
  clearAdminSession,
  getAdminToken,
  getAdminUsername,
  subscribeAdminSession,
} from "@/lib/admin-session.client";
import type { StreamCategory, UserStream } from "@/lib/streams.functions";
import { clearBootstrapCache, streamToMedia, useAllStreams, useUserStreams } from "@/lib/stream-client";

import { AdminAuthGate } from "./admin/AdminAuthGate";
import { AgentTabBanner } from "./admin/AgentTabBanner";
import { CustomerManagerPanel } from "./admin/CustomerManagerPanel";
import { ContentManagerPanel } from "./admin/ContentManagerPanel";
import {
  ChannelLogoManagerPanel,
  ContentHealthPanel,
  EpgManagerPanel,
  GeminiAgentsPanel,
  LinkInspectorPanel,
  OverviewPanel,
  SecuritySettingsPanel,
  type AdminOverviewData,
} from "./admin/AdminConsolePanels";
import { CardManager } from "./admin/CardManager";
import { EpisodeManager } from "./admin/EpisodeManager";
import { AutonomousPanel } from "./admin/AutonomousPanel";
import { RuleEnginePanel } from "./admin/RuleEnginePanel";
import { AuditLogPanel } from "./admin/AuditLogPanel";
import { RolesPanel } from "./admin/RolesPanel";
import { TrashPanel } from "./admin/TrashPanel";
import { MonitorPanel } from "./admin/MonitorPanel";
import { SmartToolsPanel } from "./admin/SmartToolsPanel";
import { QuarantinePanel } from "./admin/QuarantinePanel";
import { LayoutBuilderPanel } from "./admin/LayoutBuilderPanel";
import { BackupPanel } from "./admin/BackupPanel";
import { HomeEditorPanel } from "./admin/HomeEditorPanel";
import { ReleaseDistributionPanel } from "./admin/ReleaseDistributionPanel";
import { GpuCenterPanel } from "./admin/GpuCenterPanel";
import type { Media } from "./data";

export { streamToMedia, useAllStreams, useUserStreams };

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onPick: (m: Media) => void;
  streams: UserStream[];
  onChanged: () => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  totalCount?: number;
  statusSlot?: ReactNode;
};

type NavTabId =
  | "overview"
  | "customers"
  | "health"
  | "channels"
  | "content"
  | "cards"
  | "episodes"
  | "sources"
  | "epg"
  | "home"
  | "layout"
  | "inspector"
  | "wall"
  | "trash"
  | "agents"
  | "autonomous"
  | "smart"
  | "backup"
  | "logs"
  | "monitor"
  | "rules"
  | "roles"
  | "releases"
  | "gpu"
  | "security";

type NavItem = { id: NavTabId; label: string; icon: any };
type NavGroup = { group: string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    group: "Genel & Satış",
    items: [
      { id: "overview", label: "Sade Ana Ekran", icon: LayoutDashboard },
      { id: "customers", label: "Müşteriler & Satış", icon: UserCheck },
      { id: "health", label: "İçerik Sağlık Raporu", icon: HeartPulse },
    ],
  },
  {
    group: "Katalog & Yayın",
    items: [
      { id: "channels", label: "Canlı TV & Logolar", icon: Tv },
      { id: "content", label: "İçerik & Kategori Ağacı", icon: FolderTree },
      { id: "cards", label: "Kart Yönetimi", icon: Layers },
      { id: "episodes", label: "Dizi Bölümleri", icon: Link2 },
      { id: "sources", label: "Yeni İçerik Ekle", icon: Plus },
      { id: "epg", label: "EPG & TG NexoRA TV", icon: Calendar },
      { id: "home", label: "Ana Sayfa Satırları", icon: Home },
      { id: "layout", label: "Yerleşim Düzeni", icon: Settings2 },
    ],
  },
  {
    group: "Kalite, Karantina & M3U",
    items: [
      { id: "inspector", label: "Bozuk Link Denetçisi", icon: ShieldAlert },
      { id: "wall", label: "Karantina & Onay", icon: ShieldCheck },
      { id: "trash", label: "Geri Dönüşüm", icon: Trash2 },
    ],
  },
  {
    group: "7/24 Yapay Zeka Ajanları",
    items: [
      { id: "agents", label: "Gemini 4-Ajan", icon: Bot },
      { id: "autonomous", label: "Otonom Kazıyıcı", icon: Sparkles },
      { id: "smart", label: "Akıllı Araçlar", icon: Wrench },
    ],
  },
  {
    group: "Güvenlik, Yedek & Sistem",
    items: [
      { id: "releases", label: "GitHub & Çoklu Platform", icon: Download },
      { id: "gpu", label: "GPU Hızlandırma Merkezi", icon: Cpu },
      { id: "backup", label: "Yedek & M3U8 Aktarım", icon: FileUp },
      { id: "security", label: "Şifre & 2FA Ayarları", icon: KeyRound },
      { id: "logs", label: "Sistem & Güvenlik Logu", icon: ScrollText },
      { id: "monitor", label: "Canlı İzleme", icon: Activity },
      { id: "rules", label: "Otomasyon Kuralları", icon: Database },
      { id: "roles", label: "Roller & Yetkiler", icon: Users },
    ],
  },
];

const LOGO_URL = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";

const TYPE_OPTIONS: {
  id: "movie" | "series" | "live" | "radio" | "tvprogram";
  label: string;
  category: StreamCategory;
}[] = [
  { id: "movie", label: "Film", category: "Movies" },
  { id: "series", label: "Dizi", category: "Series" },
  { id: "tvprogram", label: "TV Programı", category: "TV Programs" },
  { id: "live", label: "Canlı TV", category: "Live TV" },
  { id: "radio", label: "Radyo", category: "Radio" },
];

class AdminTabErrorBoundary extends Component<
  { tabLabel: string; children: ReactNode },
  { error: Error | null }
> {
  constructor(props: { tabLabel: string; children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[Admin Tab Error: ${this.props.tabLabel}]`, error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-xl border border-red-800/70 bg-red-950/30 p-6 text-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-red-200">
                {this.props.tabLabel} sekmesi yüklenirken geçici bir hata oluştu
              </h3>
              <p className="mt-1 text-xs text-red-300/80">
                {this.state.error.message || "Bilinmeyen bir arayüz hatası oluştu."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-500"
            >
              Tekrar Dene
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function AdminSources({
  focusedKey,
  registerRef,
  onPick,
  streams,
  onChanged,
  statusSlot,
}: Props) {
  const formPanelRef = useRef<HTMLElement | null>(null);

  const [hasSession, setHasSession] = useState<boolean>(() => Boolean(getAdminToken()));
  const [adminUser, setAdminUser] = useState<string | null>(() => getAdminUsername());
  const [tab, setTab] = useState<NavTabId>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{
    title: string;
    streamUrl: string;
    posterUrl: string;
    category: string;
    type: "movie" | "series" | "live" | "radio" | "tvprogram";
  }>({ title: "", streamUrl: "", posterUrl: "", category: "", type: "movie" });

  useEffect(() => {
    return subscribeAdminSession(() => {
      setHasSession(Boolean(getAdminToken()));
      setAdminUser(getAdminUsername());
    });
  }, []);

  const loadOverview = useCallback(async () => {
    if (!getAdminToken()) return;
    setOverviewLoading(true);
    try {
      const json = await adminJson<AdminOverviewData>("/api/admin/overview");
      setOverview(json);
    } catch {
      // keep previous overview on transient failure
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    if (hasSession) {
      loadOverview();
    }
  }, [hasSession, loadOverview]);

  const handleLogout = async () => {
    try {
      await adminFetch("/api/admin/auth/logout", { method: "POST" });
    } catch {}
    clearAdminSession();
  };

  const activeMeta = useMemo(() => {
    for (const grp of NAV_GROUPS) {
      const found = grp.items.find((i) => i.id === tab);
      if (found) return { group: grp.group, label: found.label };
    }
    return { group: "Genel & Satış", label: "Sade Ana Ekran" };
  }, [tab]);

  const submitQuickAdd = async () => {
    setError(null);
    if (!form.title.trim() || !form.streamUrl.trim()) {
      setError("Başlık ve akış bağlantısı zorunludur.");
      return;
    }
    setBusy(true);
    try {
      const selected = TYPE_OPTIONS.find((t) => t.id === form.type);
      const j = await adminJson<{ ok?: boolean; error?: string }>("/api/admin/streams/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          category: selected?.category || "Movies",
          subCategory: form.category.trim() || undefined,
          sourceUrl: form.streamUrl.trim(),
          posterUrl: form.posterUrl.trim() || LOGO_URL,
        }),
      });
      if (!j.ok) throw new Error(j.error || "İçerik eklenemedi");
      setForm({ title: "", streamUrl: "", posterUrl: "", category: "", type: form.type });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new CustomEvent("tg-db-synced"));
      onChanged();
      loadOverview();
      requestAnimationFrame(() =>
        formPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "İçerik eklenemedi");
    } finally {
      setBusy(false);
    }
  };

  if (!hasSession) {
    return (
      <AdminAuthGate
        focusedKey={focusedKey}
        registerRef={registerRef}
        onAuthenticated={() => {
          onChanged();
          loadOverview();
        }}
      />
    );
  }

  const sidebarNav = (
    <nav className="space-y-4 px-2.5 py-3">
      {NAV_GROUPS.map((grp) => (
        <div key={grp.group}>
          <div className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {grp.group}
          </div>
          <div className="space-y-0.5">
            {grp.items.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                    active
                      ? "border border-sky-500/40 bg-sky-600/20 text-white"
                      : "border border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? "text-sky-400" : "text-slate-500"}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen w-full flex-col bg-[#090E1A] text-slate-100">
      {/* Desktop Application Titlebar Chrome (Windows/macOS/Linux Studio Style) */}
      <div className="sticky top-0 z-30 flex h-11 items-center justify-between border-b border-slate-800 bg-[#0D1526] px-3 lg:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
          </div>
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="rounded-md border border-slate-700 bg-slate-900 p-1 text-slate-300 lg:hidden"
            aria-label="Menü"
          >
            <Menu className="h-4 w-4" />
          </button>
          <img
            src={LOGO_URL}
            alt="TG NexoRA TV"
            className="h-6 w-6 rounded border border-slate-700 bg-black object-contain"
          />
          <div className="flex items-center gap-2 truncate text-xs">
            <span className="font-semibold tracking-tight text-white">TG NexoRA TV Yönetim Studio</span>
            <span className="hidden text-slate-600 md:inline">|</span>
            <span className="hidden truncate text-[11px] text-slate-400 md:inline">
              <span>{activeMeta.group}</span>{" "}
              <ChevronRight className="inline h-3 w-3 text-slate-600" />{" "}
              <span>{activeMeta.label}</span>
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-purple-500/40 bg-purple-950/30 px-2.5 py-1 text-[11px] font-medium text-purple-200 transition hover:bg-purple-900/40"
            title="Ana Uygulamaya Dön"
          >
            <Home className="h-3 w-3" /> <span className="hidden sm:inline">Ana Uygulama</span>
          </Link>
          <button
            type="button"
            onClick={() => setTab("customers")}
            className={`hidden items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition sm:inline-flex ${
              tab === "customers"
                ? "border-sky-500 bg-sky-600/20 text-sky-200"
                : "border-slate-700 bg-slate-900 text-slate-300 hover:text-white"
            }`}
          >
            <UserCheck className="h-3 w-3" /> Müşteriler
          </button>
          <button
            type="button"
            onClick={() => setTab("monitor")}
            className="hidden items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-slate-800 md:inline-flex"
          >
            <Monitor className="h-3 w-3" /> Cloud SQL + 7/24 Ajan
          </button>
          {statusSlot}
          {adminUser && (
            <span className="hidden rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-300 md:inline">
              {adminUser}
            </span>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-red-700 hover:text-red-300"
          >
            <LogOut className="h-3 w-3" /> Çıkış
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Desktop Explorer Sidebar */}
        <aside className="hidden w-64 shrink-0 border-r border-slate-800 bg-[#0D1526] lg:flex lg:flex-col">
          <div className="flex-1 overflow-y-auto">{sidebarNav}</div>
          <div className="border-t border-slate-800 px-4 py-2.5 text-[11px] text-slate-400">
            <span className="font-mono font-semibold text-sky-300 tabular-nums">
              {streams.length.toLocaleString("tr-TR")}
            </span>{" "}
            kayıtlı içerik
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
            <aside className="relative z-10 flex w-64 flex-col border-r border-slate-800 bg-[#0D1526]">
              <div className="flex h-11 items-center justify-between border-b border-slate-800 px-4">
                <span className="text-xs font-semibold text-white">TG NexoRA TV Studio</span>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">{sidebarNav}</div>
            </aside>
          </div>
        )}

        {/* Workspace Viewport */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6">
          {/* 7/24 Otonom Yapay Zeka Ajanı — Her Sekmede Sabit Kontrol Şeridi */}
          <AdminTabErrorBoundary key={`banner-${tab}`} tabLabel={`${activeMeta.label} Ajanı`}>
            <AgentTabBanner
              tabScope={tab}
              tabTitle={activeMeta.label}
              onAgentFinished={() => {
                loadOverview();
                onChanged();
              }}
            />
          </AdminTabErrorBoundary>

          <AdminTabErrorBoundary key={`tab-${tab}`} tabLabel={activeMeta.label}>
          {tab === "overview" && (
            <OverviewPanel
              overview={overview}
              loading={overviewLoading}
              onRefresh={() => {
                loadOverview();
                onChanged();
              }}
              onNavigate={(id) => setTab(id as NavTabId)}
            />
          )}

          {tab === "customers" && <CustomerManagerPanel />}

          {tab === "health" && (
            <ContentHealthPanel
              overview={overview}
              onNavigate={(id) => setTab(id as NavTabId)}
            />
          )}

          {tab === "channels" && (
            <ChannelLogoManagerPanel
              streams={streams}
              onChanged={() => {
                onChanged();
                loadOverview();
              }}
              onPick={onPick}
            />
          )}

          {tab === "content" && <ContentManagerPanel onPick={onPick} />}
          {tab === "cards" && <CardManager streams={streams} onChanged={onChanged} />}
          {tab === "episodes" && <EpisodeManager streams={streams} />}
          {tab === "epg" && <EpgManagerPanel />}
          {tab === "home" && <HomeEditorPanel />}
          {tab === "layout" && <LayoutBuilderPanel />}

          {tab === "inspector" && (
            <LinkInspectorPanel
              onChanged={() => {
                onChanged();
                loadOverview();
              }}
            />
          )}

          {tab === "wall" && (
            <QuarantinePanel
              onChanged={() => {
                onChanged();
                loadOverview();
              }}
            />
          )}

          {tab === "trash" && <TrashPanel onChanged={onChanged} />}
          {tab === "agents" && <GeminiAgentsPanel />}
          {tab === "autonomous" && <AutonomousPanel onChanged={onChanged} />}
          {tab === "smart" && <SmartToolsPanel onChanged={onChanged} />}
          {tab === "releases" && <ReleaseDistributionPanel />}
          {tab === "gpu" && <GpuCenterPanel />}
          {tab === "backup" && (
            <BackupPanel
              onChanged={() => {
                onChanged();
                loadOverview();
              }}
            />
          )}
          {tab === "security" && <SecuritySettingsPanel currentUsername={adminUser} />}
          {tab === "logs" && <AuditLogPanel />}
          {tab === "monitor" && <MonitorPanel />}
          {tab === "rules" && <RuleEnginePanel />}
          {tab === "roles" && <RolesPanel />}

          {tab === "sources" && (
            <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
              <section
                ref={formPanelRef}
                className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 lg:sticky lg:top-16 lg:self-start"
              >
                <div className="mb-4 border-b border-slate-800 pb-3">
                  <h2 className="text-base font-semibold text-white">Yeni İçerik Ekle</h2>
                  <p className="text-xs text-slate-400">Film, dizi, canlı TV veya radyo akışı ekleyin.</p>
                </div>

                <div className="space-y-3">
                  <div>
                    <span className="mb-1.5 block text-[11px] font-medium text-slate-400">Tür</span>
                    <div className="flex flex-wrap gap-1.5">
                      {TYPE_OPTIONS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, type: c.id }))}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                            form.type === c.id
                              ? "border-sky-500 bg-sky-600/20 text-white"
                              : "border-slate-700 bg-[#0B1120] text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {([
                    ["title", "Başlık", "Örn: Kızılcık Şerbeti"],
                    ["streamUrl", "Stream URL (.m3u8/.mp4)", "https://.../stream.m3u8"],
                    ["posterUrl", "Poster / Logo URL (opsiyonel)", "https://.../poster.jpg"],
                    ["category", "Alt Kategori / Platform", "Örn: Spor, Belgesel, EBA TV"],
                  ] as const).map(([name, label, placeholder]) => (
                    <label key={name} className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-400">{label}</span>
                      <input
                        value={form[name]}
                        onChange={(e) => setForm((f) => ({ ...f, [name]: e.target.value }))}
                        placeholder={placeholder}
                        className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-white outline-none focus:border-sky-500"
                      />
                    </label>
                  ))}

                  {error && (
                    <div className="rounded-lg border border-red-800/70 bg-red-950/50 px-3 py-2 text-xs text-red-200">
                      {error}
                    </div>
                  )}

                  <button
                    onClick={submitQuickAdd}
                    disabled={busy}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" /> {busy ? "Ekleniyor…" : "İçeriği Kaydet"}
                  </button>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0F172A]">
                <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 text-xs text-slate-300">
                  <span className="font-semibold text-white">Kayıtlı Yayınlar</span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    {streams.length.toLocaleString("tr-TR")} içerik
                  </span>
                </div>
                <div className="divide-y divide-slate-800/80">
                  {streams.slice(0, 60).map((stream, i) => (
                    <div
                      key={stream.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-800/30"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <img
                          loading="lazy"
                          src={stream.posterUrl || LOGO_URL}
                          alt={stream.title}
                          className={
                            stream.category === "Live TV" || stream.category === "Radio"
                              ? "h-10 w-14 shrink-0 rounded border border-slate-700 bg-black object-contain p-0.5"
                              : "h-10 w-8 shrink-0 rounded border border-slate-700 object-cover"
                          }
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-white">{stream.title}</div>
                          <div className="truncate font-mono text-[11px] text-slate-500">
                            <span>{stream.category}</span>
                            {stream.subCategory ? <span>{` · ${stream.subCategory}`}</span> : null}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          ref={(el) => registerRef(`admin-play-${i}`, el)}
                          data-focus-key={`admin-play-${i}`}
                          tabIndex={-1}
                          onClick={() => onPick(streamToMedia(stream))}
                          className={`rounded border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 ${
                            focusedKey === `admin-play-${i}` ? "border-sky-500 text-sky-300" : ""
                          }`}
                        >
                          Oynat
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              await adminJson("/api/admin/streams/soft-delete", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: stream.id }),
                              });
                              await clearBootstrapCache().catch(() => {});
                              window.dispatchEvent(new CustomEvent("tg-db-synced"));
                              onChanged();
                            } catch (e) {
                              setError(e instanceof Error ? e.message : "Silinemedi");
                            }
                          }}
                          className="rounded border border-slate-800 px-2 py-1 text-[11px] text-red-400 hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
          </AdminTabErrorBoundary>
        </main>
      </div>
    </div>
  );
}
