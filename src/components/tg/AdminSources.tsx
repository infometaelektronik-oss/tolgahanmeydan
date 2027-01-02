import { Component, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  Bell,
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
import { CoreEngineHubPanel } from "./admin/CoreEngineHubPanel";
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
  | "core-engine"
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
      { id: "core-engine", label: "Core Engine (Gömülü Motor)", icon: Cpu },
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

  const userInitials = useMemo(() => {
    const raw = (adminUser || "TY").trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return raw.slice(0, 2).toUpperCase() || "TY";
  }, [adminUser]);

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

  const quarantinedCount = overview?.kpis.quarantinedStreams ?? 0;
  const brokenCount = overview?.kpis.brokenMarkedCount ?? 0;
  const hasSystemAlert = quarantinedCount > 0 || brokenCount > 0;

  const sidebarNav = (
    <nav className="space-y-4 px-3 py-2">
      {NAV_GROUPS.map((grp) => (
        <div key={grp.group}>
          <div className="mb-1.5 px-2.5 text-[9px] font-bold uppercase tracking-[1.7px] text-[#68718f]">
            {grp.group}
          </div>
          <div className="space-y-0.5">
            {grp.items.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              const badgeCount =
                item.id === "wall" && quarantinedCount > 0
                  ? quarantinedCount
                  : item.id === "inspector" && brokenCount > 0
                    ? brokenCount
                    : item.id === "content" && streams.length > 0
                      ? streams.length
                      : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                    active
                      ? "bg-gradient-to-r from-[#7049d733] to-[#7049d70a] text-white shadow-[inset_2px_0_#9b70ff]"
                      : "text-[#9da5c1] hover:bg-[#1a2038] hover:text-white"
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? "text-[#b696ff]" : "text-[#8c94b1]"}`} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {badgeCount !== null ? (
                    <span className="shrink-0 rounded bg-[#724bdc33] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#bd9fff] tabular-nums">
                      {badgeCount.toLocaleString("tr-TR")}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const sidebarBottom = (
    <div className="mt-auto border-t border-white/10 p-3.5">
      <div className="mb-3.5 rounded-xl border border-[#7955cb44] bg-[radial-gradient(ellipse_at_top_right,rgba(107,69,186,0.22),transparent_70%),#17172d] p-3.5">
        <div className="flex items-center gap-2 text-[#b697ff]">
          <Sparkles className="h-4 w-4" />
          <strong className="text-xs font-semibold text-white">Nexora AI Asistan</strong>
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-[#8992b0]">
          Sistem durumunu, yayınları ve katalog sağlığını analiz etmeye hazır.
        </p>
        <button
          type="button"
          onClick={() => {
            setTab("agents");
            setMobileMenuOpen(false);
          }}
          className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#b89aff] transition hover:text-white"
        >
          <span>Asistanı Aç</span>
          <span aria-hidden="true">↗</span>
        </button>
      </div>

      <div className="flex items-center gap-2.5 px-1">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4f75a8] to-[#7448bb] text-[11px] font-bold text-white">
          {userInitials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-white">{adminUser || "Yönetici"}</div>
          <div className="text-[10px] text-[#818ba9]">Super Admin</div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          title="Oturumu Kapat"
          className="rounded-lg p-1.5 text-[#9ba4c1] transition hover:bg-white/10 hover:text-red-300"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full bg-[#090b14] text-[#f1f3ff]">
      {/* Desktop Explorer Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-white/10 bg-gradient-to-b from-[#101427] via-[#0c1020] to-[#0b0e1b] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex items-center gap-3 px-5 pb-4 pt-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#a06bff] to-[#5634bc] font-orbitron text-lg font-bold text-white shadow-[0_8px_25px_rgba(116,71,217,0.3)]">
            N
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-[1.5px] text-white">TG NEXORA</div>
            <div className="mt-0.5 text-[8px] font-medium tracking-[2.4px] text-[#8990b0]">
              CONTROL CENTER
            </div>
          </div>
        </div>

        <div className="mx-4 mb-3 flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#171d33] px-3 py-2.5 text-xs text-[#cbd0e7]">
          <span className="status-dot-live h-2 w-2 shrink-0 rounded-full bg-[#3bd6a0]" />
          <span className="truncate font-medium">Platform yönetimi</span>
          <span className="ml-auto font-mono text-[10px] text-[#8c94b1] tabular-nums">
            {streams.length.toLocaleString("tr-TR")}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto">{sidebarNav}</div>
        {sidebarBottom}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#03040ac9]" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-72 flex-col border-r border-white/10 bg-gradient-to-b from-[#101427] via-[#0c1020] to-[#0b0e1b]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#a06bff] to-[#5634bc] font-orbitron text-sm font-bold text-white">
                  N
                </div>
                <div>
                  <div className="text-xs font-bold tracking-[1.3px] text-white">TG NEXORA</div>
                  <div className="text-[8px] tracking-[2px] text-[#8990b0]">CONTROL CENTER</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-[#8c94b1] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto pt-2">{sidebarNav}</div>
            {sidebarBottom}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Glass Topbar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-white/10 bg-[#0b0e1bba] px-4 backdrop-blur-xl lg:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-white/10 bg-[#151a2e] p-2 text-[#c6cce0] lg:hidden"
              aria-label="Menü"
            >
              <Menu className="h-4 w-4" />
            </button>
            <img
              src={LOGO_URL}
              alt="TG NexoRA TV"
              className="h-7 w-7 shrink-0 rounded-lg border border-white/10 bg-black object-contain lg:hidden"
            />
            <div className="flex min-w-0 items-center gap-2 truncate text-xs text-[#8790ad]">
              <span className="hidden sm:inline">Yönetim Merkezi</span>
              <span className="hidden text-[#525c7c] sm:inline">/</span>
              <span className="hidden truncate md:inline">{activeMeta.group}</span>
              <ChevronRight className="hidden h-3 w-3 shrink-0 text-[#525c7c] md:inline" />
              <span className="truncate font-medium text-[#e2e5f5]">{activeMeta.label}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#9565ff]/40 bg-[#7049d71f] px-3 py-1.5 text-[11px] font-medium text-[#d8c8ff] transition hover:bg-[#7049d738]"
              title="Ana Uygulamaya Dön"
            >
              <Home className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ana Uygulama</span>
            </Link>

            <button
              type="button"
              onClick={() => setTab("customers")}
              className={`hidden items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition sm:inline-flex ${
                tab === "customers"
                  ? "border-[#946bff] bg-[#7049d733] text-white"
                  : "border-white/10 bg-[#151a2e] text-[#cbd0e7] hover:border-[#9565ff]/50 hover:text-white"
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>Müşteriler & Paketler</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("monitor")}
              className="hidden items-center gap-2 rounded-full border border-[#2f9b7a44] bg-[#12372d55] px-3 py-1.5 text-[11px] font-medium text-[#80dfbd] transition hover:bg-[#12372d88] xl:inline-flex"
            >
              <span className="status-dot-live h-2 w-2 rounded-full bg-[#3bd6a0]" />
              <span>Tüm sistemler çalışıyor</span>
            </button>

            {statusSlot}

            <button
              type="button"
              onClick={() => setTab("logs")}
              title="Sistem ve Güvenlik Bildirimleri"
              className="relative rounded-lg border border-white/10 bg-[#151a2e] p-2 text-[#aeb6d0] transition hover:border-white/20 hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {hasSystemAlert ? (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#ff7588]" />
              ) : null}
            </button>

            <div className="hidden h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#4f75a8] to-[#7448bb] text-[11px] font-bold text-white md:flex">
              {userInitials}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 bg-[#151a2e] px-2.5 py-1.5 text-[11px] font-medium text-[#cbd0e7] transition hover:border-red-500/50 hover:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Çıkış</span>
            </button>
          </div>
        </header>

        {/* Workspace Viewport */}
        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 lg:p-7">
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
          {tab === "core-engine" && <CoreEngineHubPanel onPick={onPick} onChanged={onChanged} />}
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
                className="rounded-xl border border-white/10 bg-[#121629] p-5 lg:sticky lg:top-20 lg:self-start"
              >
                <div className="mb-4 border-b border-white/10 pb-3">
                  <h2 className="text-base font-semibold text-white">Yeni İçerik Ekle</h2>
                  <p className="text-xs text-[#8c94b1]">Film, dizi, canlı TV veya radyo akışı ekleyin.</p>
                </div>

                <div className="space-y-3">
                  <div>
                    <span className="mb-1.5 block text-[11px] font-medium text-[#8c94b1]">Tür</span>
                    <div className="flex flex-wrap gap-1.5">
                      {TYPE_OPTIONS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, type: c.id }))}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                            form.type === c.id
                              ? "border-[#946bff] bg-[#7049d733] text-white"
                              : "border-white/10 bg-[#171c32] text-[#8c94b1] hover:text-white"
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
                      <span className="mb-1 block text-[11px] font-medium text-[#8c94b1]">{label}</span>
                      <input
                        value={form[name]}
                        onChange={(e) => setForm((f) => ({ ...f, [name]: e.target.value }))}
                        placeholder={placeholder}
                        className="w-full rounded-lg border border-white/10 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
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
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#946bff] bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_7px_22px_rgba(116,70,217,0.22)] transition hover:brightness-110 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" /> {busy ? "Ekleniyor…" : "İçeriği Kaydet"}
                  </button>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-xs text-[#cbd0e7]">
                  <span className="font-semibold text-white">Kayıtlı Yayınlar</span>
                  <span className="font-mono text-[#8c94b1] tabular-nums">
                    {streams.length.toLocaleString("tr-TR")} içerik
                  </span>
                </div>
                <div className="divide-y divide-white/10">
                  {streams.slice(0, 60).map((stream, i) => (
                    <div
                      key={stream.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-white/[0.03]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <img
                          loading="lazy"
                          src={stream.posterUrl || LOGO_URL}
                          alt={stream.title}
                          className={
                            stream.category === "Live TV" || stream.category === "Radio"
                              ? "h-10 w-14 shrink-0 rounded border border-white/10 bg-black object-contain p-0.5"
                              : "h-10 w-8 shrink-0 rounded border border-white/10 object-cover"
                          }
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-white">{stream.title}</div>
                          <div className="truncate font-mono text-[11px] text-[#8c94b1]">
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
                          className={`rounded border border-white/10 bg-[#171c32] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#9565ff]/60 hover:text-white ${
                            focusedKey === `admin-play-${i}` ? "border-[#9565ff] text-[#b89aff]" : ""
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
                          className="rounded border border-white/10 px-2 py-1 text-[11px] text-red-400 hover:bg-red-950/40"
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
