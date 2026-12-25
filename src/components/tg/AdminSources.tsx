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
import { MasterProtocolPanel } from "./admin/MasterProtocolPanel";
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
  | "protocol"
  | "roles"
  | "releases"
  | "gpu"
  | "security";

type NavItem = { id: NavTabId; label: string; icon: any };
type NavGroup = { group: string; items: NavItem[] };

const PAGE_META: Record<NavTabId, { title: string; desc: string }> = {
  overview: { title: "Kontrol Merkezi", desc: "Platformunun genel durumunu tek bir noktadan takip et." },
  customers: { title: "Müşteriler & Satış", desc: "Müşteri hesaplarını, erişim kodlarını ve özel paketleri yönet." },
  health: { title: "İçerik Sağlık Raporu", desc: "Yayın kataloğunun kapsam, eksiklik ve kalite durumunu incele." },
  channels: { title: "Canlı TV & Logolar", desc: "Yayın kayıtlarını, kanal bilgilerini ve görsel kimlikleri yönet." },
  content: { title: "İçerik & Kategoriler", desc: "İçerik kataloğunu ve kategori yapısını yönet." },
  cards: { title: "Kart Yönetimi", desc: "Yayın kartlarının başlık, kapak ve görünüm bilgilerini düzenle." },
  episodes: { title: "Dizi Bölümleri", desc: "Film, dizi ve bölüm kayıtlarını düzenle." },
  sources: { title: "Yeni İçerik Ekle", desc: "Film, dizi, canlı TV veya radyo akışını kataloğa ekle." },
  epg: { title: "EPG & Yayın Akışı", desc: "Elektronik program rehberini ve yayın akışını yönet." },
  home: { title: "Ana Sayfa Düzeni", desc: "Ana sayfa satırlarını ve içerik yerleşimini düzenle." },
  layout: { title: "Yerleşim Düzeni", desc: "Platform görünümünü ve kategori yerleşimini yapılandır." },
  inspector: { title: "Bağlantı Denetimi", desc: "Yayın ve içerik bağlantılarının kontrol sonuçlarını incele." },
  wall: { title: "Karantina & Onay", desc: "İnceleme bekleyen kayıtları güvenli biçimde değerlendir." },
  trash: { title: "Geri Dönüşüm", desc: "Silinen içerikleri incele, geri yükle veya kalıcı kaldır." },
  agents: { title: "NVIDIA NIM Ajanlar", desc: "33 canlı NVIDIA NIM modeli ve görev bazlı uzman yapay zeka orkestrasyonu." },
  autonomous: { title: "AI & Smart Scraper", desc: "Akıllı içerik keşfi ve otomasyon görevlerini takip et." },
  smart: { title: "Akıllı Araçlar", desc: "Otomatik temizleme, birleştirme ve kalite araçlarını çalıştır." },
  releases: { title: "GitHub & Çoklu Platform", desc: "Windows, macOS, Linux, Android ve TV paketlerini yönet." },
  gpu: { title: "GPU Hızlandırma Merkezi", desc: "Donanım hızlandırma ve kod çözme ayarlarını izle." },
  backup: { title: "Yedekleme & Aktarım", desc: "Yedekleme geçmişi ve M3U8 aktarım süreçlerini görüntüle." },
  security: { title: "Güvenlik & Yetkiler", desc: "Yönetici şifresini, 2FA doğrulamayı ve kurtarma kodlarını yönet." },
  logs: { title: "Sistem & Güvenlik Logu", desc: "Platformdaki tüm işlem ve güvenlik kayıtlarını takip et." },
  monitor: { title: "Canlı İzleme", desc: "Sistem bileşenlerini ve servis durumlarını izle." },
  rules: { title: "Otomasyon Kuralları", desc: "Otomatik sınıflandırma ve yayın kurallarını yapılandır." },
  protocol: { title: "Kurallar", desc: "Ana mimari kırmızı çizgiler, 4 aşamalı doğrulama, veri zarfı ve sıfır kesinti dağıtım protokolü." },
  roles: { title: "Roller & Yetkiler", desc: "Yönetici hesaplarını, rolleri ve erişim izinlerini yönet." },
};

const NAV_GROUPS: NavGroup[] = [
  {
    group: "GENEL",
    items: [
      { id: "overview", label: "Genel Bakış", icon: LayoutDashboard },
      { id: "customers", label: "Müşteriler & Satış", icon: UserCheck },
      { id: "health", label: "İçerik Sağlık Raporu", icon: HeartPulse },
    ],
  },
  {
    group: "İÇERİK YÖNETİMİ",
    items: [
      { id: "channels", label: "Canlı TV & Logolar", icon: Tv },
      { id: "content", label: "İçerik & Kategoriler", icon: FolderTree },
      { id: "cards", label: "Kart Yönetimi", icon: Layers },
      { id: "episodes", label: "Dizi Bölümleri", icon: Link2 },
      { id: "sources", label: "Yeni İçerik Ekle", icon: Plus },
      { id: "epg", label: "EPG & Yayın Akışı", icon: Calendar },
      { id: "home", label: "Ana Sayfa Düzeni", icon: Home },
      { id: "layout", label: "Yerleşim Düzeni", icon: Settings2 },
    ],
  },
  {
    group: "AKILLI ARAÇLAR",
    items: [
      { id: "autonomous", label: "AI & Smart Scraper", icon: Sparkles },
      { id: "inspector", label: "Bağlantı Denetimi", icon: ShieldAlert },
      { id: "wall", label: "Karantina & Onay", icon: ShieldCheck },
      { id: "agents", label: "NVIDIA NIM Ajanlar", icon: Bot },
      { id: "smart", label: "Akıllı Araçlar", icon: Wrench },
      { id: "trash", label: "Geri Dönüşüm", icon: Trash2 },
    ],
  },
  {
    group: "SİSTEM",
    items: [
      { id: "backup", label: "Yedekleme & Aktarım", icon: FileUp },
      { id: "monitor", label: "Canlı İzleme", icon: Activity },
      { id: "security", label: "Güvenlik & Yetkiler", icon: KeyRound },
      { id: "releases", label: "Çoklu Platform", icon: Download },
      { id: "gpu", label: "GPU Merkezi", icon: Cpu },
      { id: "logs", label: "Sistem Logu", icon: ScrollText },
      { id: "protocol", label: "Kurallar", icon: ShieldCheck },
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

  // ⌘1 / Ctrl+1 shortcut matching attached design
  useEffect(() => {
    if (!hasSession) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "1") {
        e.preventDefault();
        setTab("overview");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasSession]);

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

  const userInitials = useMemo(() => {
    const raw = (adminUser || "TY").trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return raw.slice(0, 2).toUpperCase() || "TY";
  }, [adminUser]);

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

  const quarantinedCount = overview?.kpis.quarantinedStreams ?? 0;
  const brokenCount = overview?.kpis.brokenMarkedCount ?? 0;
  const hasSystemAlert = quarantinedCount > 0 || brokenCount > 0;

  const sidebarNav = (
    <nav className="space-y-4 px-[17px] py-1">
      {NAV_GROUPS.map((grp) => (
        <div key={grp.group}>
          <div className="mb-2 px-[10px] text-[9px] font-bold uppercase tracking-[1.7px] text-[#68718f]">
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
                  className={`flex h-[41px] w-full items-center gap-3 rounded-[8px] px-[11px] text-left text-[12px] font-medium transition ${
                    active
                      ? "bg-[linear-gradient(90deg,#7049d733,#7049d70a)] text-white shadow-[inset_2px_0_#9b70ff]"
                      : "text-[#9da5c1] hover:bg-[#1a2038] hover:text-white"
                  }`}
                >
                  <Icon className={`h-[17px] w-[17px] shrink-0 ${active ? "text-[#b696ff]" : "text-[#929bbd]"}`} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.id === "overview" ? (
                    <kbd className="shrink-0 font-sans text-[9px] text-[#747e9f]">⌘1</kbd>
                  ) : badgeCount !== null ? (
                    <span className="shrink-0 rounded-[5px] bg-[#724bdc33] px-1.5 py-0.5 text-[10px] font-semibold text-[#bd9fff] tabular-nums">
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
    <div className="mt-auto px-[17px] pb-[15px] pt-3">
      <div className="mb-4 rounded-[11px] border border-[#7955cb44] bg-[radial-gradient(ellipse_at_top_right,#6b45ba33,transparent_70%),#17172d] p-[14px]">
        <div className="flex items-center gap-2 text-[#b697ff]">
          <Sparkles className="h-4 w-4" />
          <strong className="text-[12px] font-semibold text-white">Nexora AI Asistan</strong>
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

      <div className="flex items-center gap-2.5 border-t border-[rgba(161,174,220,0.11)] px-[5px] pt-[13px]">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#4f75a8,#7448bb)] text-[10px] font-bold text-white">
          {userInitials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-semibold text-white">{adminUser || "Yönetici"}</div>
          <div className="text-[9px] text-[#818ba9]">Super Admin</div>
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

  const pageMeta = PAGE_META[tab] || PAGE_META.overview;

  return (
    <div className="nexora-admin-shell flex min-h-screen w-full">
      {/* Desktop Explorer Sidebar */}
      <aside className="hidden w-[258px] shrink-0 border-r border-[rgba(161,174,220,0.11)] bg-[linear-gradient(180deg,#101427,#0c1020_65%,#0b0e1b)] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex items-center gap-[11px] px-[25px] pb-[25px] pt-[25px]">
          <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] bg-[linear-gradient(135deg,#a06bff,#5634bc)] font-space text-[24px] font-bold text-white shadow-[0_8px_25px_#7447d94d]">
            N
          </div>
          <div className="min-w-0">
            <div className="font-space text-[15px] font-bold tracking-[1.5px] text-white">TG NEXORA</div>
            <div className="mt-[3px] text-[8px] font-medium tracking-[2.6px] text-[#8990b0]">
              CONTROL CENTER
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTab("overview")}
          className="mx-[20px] mb-[22px] flex items-center gap-[9px] rounded-[10px] border border-[rgba(161,174,220,0.11)] bg-[#171d33] px-[11px] py-[12px] text-left text-[12px] text-[#cbd0e7] transition hover:border-[#9565ff]/40"
        >
          <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-[#3bd6a0] shadow-[0_0_10px_#3bd6a0]" />
          <span className="truncate font-medium">Platform yönetimi</span>
          <span className="ml-auto text-[#7f88a8]" aria-hidden="true">⌄</span>
        </button>

        <div className="flex-1 overflow-y-auto">{sidebarNav}</div>
        {sidebarBottom}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#03040ac9]" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-[270px] flex-col border-r border-[rgba(161,174,220,0.11)] bg-[linear-gradient(180deg,#101427,#0c1020_65%,#0b0e1b)]">
            <div className="flex items-center justify-between border-b border-[rgba(161,174,220,0.11)] px-5 py-4">
              <div className="flex items-center gap-[11px]">
                <div className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-[linear-gradient(135deg,#a06bff,#5634bc)] font-space text-[20px] font-bold text-white">
                  N
                </div>
                <div>
                  <div className="font-space text-[13px] font-bold tracking-[1.4px] text-white">TG NEXORA</div>
                  <div className="text-[8px] tracking-[2.2px] text-[#8990b0]">CONTROL CENTER</div>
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
            <div className="flex-1 overflow-y-auto pt-3">{sidebarNav}</div>
            {sidebarBottom}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Glass Topbar */}
        <header className="sticky top-0 z-30 flex h-[70px] items-center justify-between gap-3 border-b border-[rgba(161,174,220,0.11)] bg-[#0b0e1bba] px-4 backdrop-blur-[18px] lg:px-[34px]">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-[rgba(161,174,220,0.11)] bg-[#151a2e] p-2 text-[#c6cce0] lg:hidden"
              aria-label="Menü"
            >
              <Menu className="h-4 w-4" />
            </button>
            <img
              src={LOGO_URL}
              alt="TG NexoRA TV"
              className="h-7 w-7 shrink-0 rounded-lg border border-[rgba(161,174,220,0.11)] bg-black object-contain lg:hidden"
            />
            <div className="flex min-w-0 items-center gap-2 truncate text-[11px] text-[#8790ad]">
              <span className="hidden sm:inline">Yönetim Merkezi</span>
              <span className="hidden text-[#525c7c] sm:inline">/</span>
              <span className="hidden truncate md:inline">{activeMeta.group}</span>
              <ChevronRight className="hidden h-3 w-3 shrink-0 text-[#525c7c] md:inline" />
              <b className="truncate font-medium text-[#e2e5f5]">{pageMeta.title}</b>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3 sm:gap-4">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#9565ff]/40 bg-[#7049d71f] px-3 py-1.5 text-[11px] font-medium text-[#d8c8ff] transition hover:bg-[#7049d738]"
              title="Ana Uygulamaya Dön"
            >
              <Home className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ana Uygulama</span>
            </Link>

            <button
              type="button"
              onClick={() => setTab("monitor")}
              className="hidden items-center gap-2 rounded-[20px] border border-[#2f9b7a44] bg-[#12372d55] px-[11px] py-[7px] text-[10px] font-medium text-[#80dfbd] transition hover:bg-[#12372d88] xl:inline-flex"
            >
              <span className="status-dot-live h-[7px] w-[7px] rounded-full bg-[#3bd6a0]" />
              <span>Tüm sistemler çalışıyor</span>
            </button>

            {statusSlot}

            <button
              type="button"
              onClick={() => setTab("logs")}
              title="Sistem ve Güvenlik Bildirimleri"
              className="relative rounded-lg p-1.5 text-[#aeb6d0] transition hover:text-white"
            >
              <Bell className="h-[18px] w-[18px]" />
              {hasSystemAlert ? (
                <span className="absolute right-1 top-1 h-[5px] w-[5px] rounded-full bg-[#ff7588]" />
              ) : null}
            </button>

            <div className="hidden h-[30px] w-[30px] items-center justify-center rounded-full bg-[linear-gradient(135deg,#4f75a8,#7448bb)] text-[10px] font-bold text-white md:flex">
              {userInitials}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[rgba(161,174,220,0.11)] bg-[#151a2e] px-2.5 py-1.5 text-[11px] font-medium text-[#cbd0e7] transition hover:border-red-500/50 hover:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Çıkış</span>
            </button>
          </div>
        </header>

        {/* Workspace Viewport */}
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-6 pt-[31px] lg:px-[34px]">
          {/* Global Page Heading matching attached index_fbe8c877.html & app_e4d2c4ec.js */}
          <div className="mb-[22px] flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="mb-[9px] text-[9px] font-bold uppercase tracking-[2px] text-[#9a78ed]">
                TG NEXORA / ADMINISTRATION
              </div>
              <h1 className="font-space text-[27px] font-semibold leading-tight tracking-[-0.7px] text-white">
                {pageMeta.title}
              </h1>
              <p className="mt-[7px] text-[12px] text-[#8c94b1]">{pageMeta.desc}</p>
            </div>

            <div className="flex flex-wrap items-center gap-[9px]">
              <button
                type="button"
                onClick={() => {
                  loadOverview();
                  onChanged();
                }}
                className="rounded-[8px] border border-[rgba(161,174,220,0.11)] bg-[#151a2e] px-[14px] py-[10px] text-[11px] font-medium text-[#bac1d8] transition hover:border-[#9565ff]/40 hover:text-white"
              >
                Yenile ↻
              </button>
              <button
                type="button"
                onClick={() => setTab("sources")}
                className="nexora-btn-primary inline-flex items-center gap-1.5 rounded-[8px] px-[14px] py-[10px] text-[11px] font-semibold transition"
              >
                <Plus className="h-3.5 w-3.5" /> Hızlı İşlem
              </button>
            </div>
          </div>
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
          {tab === "protocol" && <MasterProtocolPanel />}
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

          <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(161,174,220,0.11)] pt-[18px] text-[10px] text-[#5e6887]">
            <span>© 2026 TG Nexora Control Center</span>
            <span>Canlı veritabanı &amp; akış altyapısına bağlı</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
