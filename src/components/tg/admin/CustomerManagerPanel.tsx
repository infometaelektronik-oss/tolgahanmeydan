import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CopyPlus,
  Database,
  Edit3,
  Infinity as InfinityIcon,
  KeyRound,
  Lock,
  Package,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { notifyCustomerSessionChanged } from "@/lib/customer-session.client";

type CustomerRecord = {
  id: number;
  uid?: string | null;
  username?: string | null;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  customerCode?: string;
  accessCode?: string;
  packageName: string;
  status: "active" | "expired" | "suspended";
  allowedCategories: string[];
  allowedSubCategories: string[];
  allowedFeatures: string[];
  maxDevices: number;
  expiresAt: string;
  notes?: string | null;
  lastSeenAt?: string | null;
  lastActiveAt?: string | null;
  createdAt: string;
  isExpiredNow?: boolean;
  isExpired?: boolean;
  isUnlimited?: boolean;
  remainingMs?: number;
  remainingSeconds?: number;
  activeDevicesCount?: number;
};

type CustomerPackage = {
  id: number;
  slug: string;
  name: string;
  durationDays: number;
  maxDevices: number;
  priceLabel?: string | null;
  allowedCategories: string[];
  allowedSubCategories: string[];
  allowedFeatures: string[];
  description?: string | null;
  isActive?: boolean;
};

type GateConfig = {
  gateEnabled: boolean;
  contactMessage: string;
  renewalUrl?: string;
  renewalPhone?: string;
};

const ALL_CATEGORIES = [
  { id: "Live TV", label: "Canlı TV" },
  { id: "Movies", label: "Filmler" },
  { id: "Series", label: "Diziler" },
  { id: "TV Programs", label: "TV Programları" },
  { id: "Radio", label: "Radyo" },
];

const ALL_SUBCATEGORIES = [
  "Ulusal",
  "Haber",
  "Spor",
  "Belgesel",
  "Sinema",
  "Çocuk",
  "Eğitim / EBA TV",
  "Müzik",
  "Digitürk Altyapı",
  "D-Smart Altyapı",
  "Yabancı TV",
  "Yabancı Haber",
  "Yabancı Spor",
  "Yabancı Sinema",
];

const ALL_FEATURES = [
  { id: "live-tv", label: "Canlı TV İzleme" },
  { id: "movies", label: "Sinema / Film Arşivi" },
  { id: "series", label: "Dizi Bölümleri" },
  { id: "radio", label: "Radyo Kanalları" },
  { id: "epg", label: "EPG Yayın Rehberi" },
  { id: "tgtv", label: "TG NexoRA TV 7/24" },
  { id: "ai-assistant", label: "Yapay Zeka Asistan" },
  { id: "4k-uhd", label: "4K / Full HD Kalite" },
  { id: "foreign-channels", label: "Yabancı Kanallar" },
  { id: "sports-vip", label: "Spor & Özel Altyapı Kanalları" },
];

function getCode(c: CustomerRecord): string {
  return c.customerCode || c.accessCode || "—";
}

function isUnlimitedCustomer(c: CustomerRecord): boolean {
  if (c.isUnlimited) return true;
  if (!c.expiresAt) return false;
  return new Date(c.expiresAt).getUTCFullYear() >= 2050;
}

function getRemainingSeconds(c: CustomerRecord): number {
  if (typeof c.remainingMs === "number") return Math.max(0, Math.floor(c.remainingMs / 1000));
  if (typeof c.remainingSeconds === "number") return Math.max(0, c.remainingSeconds);
  const diff = new Date(c.expiresAt).getTime() - Date.now();
  return Number.isFinite(diff) ? Math.max(0, Math.floor(diff / 1000)) : 0;
}

export function CustomerManagerPanel() {
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [packages, setPackages] = useState<CustomerPackage[]>([]);
  const [gateConfig, setGateConfig] = useState<GateConfig>({
    gateEnabled: true,
    contactMessage: "Üyelik süreniz sona erdi. Kesintisiz izlemeye devam etmek için yeni üyelik paketi alın.",
    renewalUrl: "",
    renewalPhone: "",
  });
  const [sqlConfigured, setSqlConfigured] = useState(false);

  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "expired" | "suspended">("all");
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRowAction, setConfirmRowAction] = useState<string | null>(null);

  // Customer modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [form, setForm] = useState({
    fullName: "",
    username: "",
    password: "",
    phone: "",
    email: "",
    packageName: "TG NexoRA TV ∞ Sınırsız VIP",
    durationDays: 30,
    unlimited: false,
    maxDevices: 2,
    allowedCategories: ["Live TV", "Movies", "Series", "TV Programs", "Radio"] as string[],
    allowedSubCategories: [] as string[],
    allowedFeatures: ["live-tv", "movies", "series", "radio", "epg", "tgtv", "ai-assistant", "4k-uhd", "foreign-channels", "sports-vip"] as string[],
    status: "active" as "active" | "expired" | "suspended",
    notes: "",
  });

  // Package modal state
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<CustomerPackage | null>(null);
  const [customSubInput, setCustomSubInput] = useState("");
  const [pkgForm, setPkgForm] = useState({
    name: "",
    durationDays: 30,
    unlimited: false,
    maxDevices: 2,
    priceLabel: "₺299 / Ay",
    description: "",
    isActive: true,
    applyToExistingCustomers: true,
    allowedCategories: ["Live TV", "Movies", "Series", "TV Programs", "Radio"] as string[],
    allowedSubCategories: [] as string[],
    allowedFeatures: ["live-tv", "movies", "series", "radio", "epg", "tgtv", "ai-assistant"] as string[],
  });

  const notify = (text: string, type: "ok" | "err" = "ok") => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const json = await adminJson("/api/admin/customers");
      setCustomers(json.customers || []);
      setPackages(json.packages || []);
      if (json.gateConfig) setGateConfig(json.gateConfig);
      setSqlConfigured(Boolean(json.sqlConfigured));
    } catch (err: any) {
      notify(err?.message || "Müşteri listesi yüklenemedi.", "err");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const saveGateConfig = async (patch: Partial<GateConfig>) => {
    const next = { ...gateConfig, ...patch };
    setGateConfig(next);
    setBusyId("gate");
    try {
      const json = await adminJson("/api/admin/customer-gate-config", {
        method: "POST",
        body: JSON.stringify(next),
      });
      if (json.gateConfig) setGateConfig(json.gateConfig);
      notify(
        next.gateEnabled
          ? "Satış / Zorunlu Üyelik Modu AÇILDI. Süresi biten veya giriş yapmayan kullanıcıların yayını anında kesilir."
          : "Satış / Zorunlu Üyelik Modu KAPATILDI (herkese açık önizleme)."
      );
    } catch (err: any) {
      notify(err?.message || "Kapı ayarı kaydedilemedi.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const openCreateCustomer = (presetPkg?: CustomerPackage) => {
    const p = presetPkg || packages.find((x) => x.slug === "nexora-sinirsiz") || packages[1] || packages[0];
    const isUnl = Boolean(p && p.durationDays >= 36500);
    setEditingCustomer(null);
    setForm({
      fullName: "",
      username: "",
      password: "",
      phone: "",
      email: "",
      packageName: p?.name || "Standart Paket",
      durationDays: p?.durationDays || 30,
      unlimited: isUnl,
      maxDevices: p?.maxDevices || 2,
      allowedCategories: p?.allowedCategories?.length ? [...p.allowedCategories] : ["Live TV", "Movies", "Series", "TV Programs", "Radio"],
      allowedSubCategories: p?.allowedSubCategories ? [...p.allowedSubCategories] : [],
      allowedFeatures: p?.allowedFeatures?.length ? [...p.allowedFeatures] : ["live-tv", "movies", "series", "radio", "epg"],
      status: "active",
      notes: "",
    });
    setModalOpen(true);
  };

  const openEditCustomer = (c: CustomerRecord) => {
    setEditingCustomer(c);
    setForm({
      fullName: c.fullName,
      username: c.username || "",
      password: "",
      phone: c.phone || "",
      email: c.email || "",
      packageName: c.packageName,
      durationDays: 30,
      unlimited: isUnlimitedCustomer(c),
      maxDevices: c.maxDevices,
      allowedCategories: [...(c.allowedCategories || [])],
      allowedSubCategories: [...(c.allowedSubCategories || [])],
      allowedFeatures: [...(c.allowedFeatures || [])],
      status: c.status,
      notes: c.notes || "",
    });
    setModalOpen(true);
  };

  const applyPackageToForm = (pkgName: string) => {
    const hit = packages.find((p) => p.name === pkgName);
    if (!hit) {
      setForm((f) => ({ ...f, packageName: pkgName }));
      return;
    }
    setForm((f) => ({
      ...f,
      packageName: hit.name,
      durationDays: hit.durationDays,
      unlimited: hit.durationDays >= 36500,
      maxDevices: hit.maxDevices,
      allowedCategories: [...hit.allowedCategories],
      allowedSubCategories: [...hit.allowedSubCategories],
      allowedFeatures: [...hit.allowedFeatures],
    }));
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim()) {
      notify("Müşteri adı zorunludur.", "err");
      return;
    }
    setBusyId("save-customer");
    try {
      if (editingCustomer) {
        await adminJson(`/api/admin/customers/${editingCustomer.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            fullName: form.fullName.trim(),
            username: form.username.trim() || undefined,
            password: form.password.trim() || undefined,
            phone: form.phone.trim() || undefined,
            email: form.email.trim() || undefined,
            packageName: form.packageName,
            unlimited: form.unlimited,
            maxDevices: form.maxDevices,
            allowedCategories: form.allowedCategories,
            allowedSubCategories: form.allowedSubCategories,
            allowedFeatures: form.allowedFeatures,
            status: form.unlimited ? "active" : form.status,
            notes: form.notes,
          }),
        });
        notify(`"${form.fullName}" bilgileri ve yetkileri güncellendi.`);
      } else {
        const json = await adminJson("/api/admin/customers", {
          method: "POST",
          body: JSON.stringify({
            fullName: form.fullName.trim(),
            username: form.username.trim() || undefined,
            password: form.password.trim() || undefined,
            phone: form.phone.trim() || undefined,
            email: form.email.trim() || undefined,
            packageName: form.packageName,
            durationDays: form.unlimited ? 36500 : form.durationDays,
            unlimited: form.unlimited,
            maxDevices: form.maxDevices,
            allowedCategories: form.allowedCategories,
            allowedSubCategories: form.allowedSubCategories,
            allowedFeatures: form.allowedFeatures,
            notes: form.notes,
          }),
        });
        const newCode = json.customer?.customerCode || json.customer?.accessCode || "";
        notify(`Müşteri eklendi! Erişim kodu: ${newCode}`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err: any) {
      notify(err?.message || "Müşteri kaydedilemedi.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleExtend = async (id: number, days: number) => {
    setBusyId(`ext-${id}`);
    try {
      await adminJson(`/api/admin/customers/${id}/extend`, {
        method: "POST",
        body: JSON.stringify({ days }),
      });
      notify(days >= 36500 ? "Üyelik ∞ Sınırsız (Ömür Boyu) yapıldı." : `Üyelik +${days} gün uzatıldı.`);
      await loadAll();
    } catch (err: any) {
      notify(err?.message || "Üyelik süresi uzatılamadı.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleExpireNow = async (c: CustomerRecord) => {
    setConfirmRowAction(null);
    setBusyId(`exp-${c.id}`);
    try {
      await adminJson(`/api/admin/customers/${c.id}/expire-now`, { method: "POST" });
      notify(`"${c.fullName}" süresi sonlandırıldı — aktif yayını anında kesildi.`);
      await loadAll();
    } catch (err: any) {
      notify(err?.message || "Üyelik sonlandırılamadı.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCustomer = async (c: CustomerRecord) => {
    setConfirmRowAction(null);
    setBusyId(`del-${c.id}`);
    try {
      await adminJson(`/api/admin/customers/${c.id}`, { method: "DELETE" });
      notify(`"${c.fullName}" silindi.`);
      await loadAll();
    } catch (err: any) {
      notify(err?.message || "Müşteri silinemedi.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleLaunchTestSession = async (c: CustomerRecord) => {
    setBusyId(`launch-${c.id}`);
    try {
      const json = await adminJson(`/api/admin/customers/${c.id}/impersonate`, { method: "POST" });
      if (!json.ok) {
        notify(json.error || "Test oturumu açılamadı.", "err");
        return;
      }
      notifyCustomerSessionChanged();
      navigate({ to: "/" });
    } catch (err: any) {
      notify(err?.message || "Test oturumu açılırken bağlantı hatası oluştu.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const openCreatePackage = (cloneFrom?: CustomerPackage) => {
    setEditingPkg(null);
    setCustomSubInput("");
    if (cloneFrom) {
      const isUnl = cloneFrom.durationDays >= 36500;
      setPkgForm({
        name: `${cloneFrom.name} (Kopya)`,
        durationDays: isUnl ? 30 : cloneFrom.durationDays,
        unlimited: isUnl,
        maxDevices: cloneFrom.maxDevices,
        priceLabel: cloneFrom.priceLabel || "₺299 / Ay",
        description: cloneFrom.description || "",
        isActive: cloneFrom.isActive !== false,
        applyToExistingCustomers: false,
        allowedCategories: [...(cloneFrom.allowedCategories || [])],
        allowedSubCategories: [...(cloneFrom.allowedSubCategories || [])],
        allowedFeatures: [...(cloneFrom.allowedFeatures || [])],
      });
    } else {
      setPkgForm({
        name: "",
        durationDays: 30,
        unlimited: false,
        maxDevices: 2,
        priceLabel: "₺299 / Ay",
        description: "",
        isActive: true,
        applyToExistingCustomers: false,
        allowedCategories: ["Live TV", "Movies", "Series", "TV Programs", "Radio"],
        allowedSubCategories: [],
        allowedFeatures: ["live-tv", "movies", "series", "radio", "epg", "tgtv", "ai-assistant"],
      });
    }
    setPkgModalOpen(true);
  };

  const openEditPackage = (pkg: CustomerPackage) => {
    const isUnl = pkg.durationDays >= 36500;
    setEditingPkg(pkg);
    setCustomSubInput("");
    setPkgForm({
      name: pkg.name,
      durationDays: isUnl ? 30 : pkg.durationDays,
      unlimited: isUnl,
      maxDevices: pkg.maxDevices,
      priceLabel: pkg.priceLabel || (isUnl ? "∞ Sınırsız" : "₺299 / Ay"),
      description: pkg.description || "",
      isActive: pkg.isActive !== false,
      applyToExistingCustomers: true,
      allowedCategories: [...(pkg.allowedCategories || [])],
      allowedSubCategories: [...(pkg.allowedSubCategories || [])],
      allowedFeatures: [...(pkg.allowedFeatures || [])],
    });
    setPkgModalOpen(true);
  };

  const handleTogglePackageActive = async (pkg: CustomerPackage) => {
    setBusyId(`pkg-toggle-${pkg.id}`);
    try {
      await adminJson("/api/admin/packages", {
        method: "POST",
        body: JSON.stringify({
          id: pkg.id,
          slug: pkg.slug,
          name: pkg.name,
          description: pkg.description || "",
          durationDays: pkg.durationDays,
          unlimited: pkg.durationDays >= 36500,
          maxDevices: pkg.maxDevices,
          priceLabel: pkg.priceLabel || "₺299 / Ay",
          allowedCategories: pkg.allowedCategories,
          allowedSubCategories: pkg.allowedSubCategories,
          allowedFeatures: pkg.allowedFeatures,
          isActive: pkg.isActive === false,
        }),
      });
      notify(`"${pkg.name}" ${pkg.isActive === false ? "yayına alındı" : "pasife çekildi"}.`);
      await loadAll();
    } catch (err: any) {
      notify(err?.message || "Paket durumu değiştirilemedi.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncPackageCustomers = async (pkg: CustomerPackage) => {
    setBusyId(`pkg-sync-${pkg.id}`);
    try {
      const json = await adminJson(`/api/admin/packages/${pkg.id}/sync-customers`, {
        method: "POST",
        body: JSON.stringify({ previousName: pkg.name }),
      });
      notify(`"${pkg.name}" izinleri ${json.updatedCount || 0} bağlı müşteriye uygulandı.`);
      await loadAll();
    } catch (err: any) {
      notify(err?.message || "Müşterilere senkronize edilemedi.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePackage = async (pkg: CustomerPackage) => {
    setConfirmRowAction(null);
    setBusyId(`pkg-del-${pkg.id}`);
    try {
      await adminJson(`/api/admin/packages/${pkg.id}`, { method: "DELETE" });
      notify(`"${pkg.name}" paketi kalıcı olarak silindi.`);
      await loadAll();
    } catch (err: any) {
      notify(err?.message || "Paket silinemedi.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkgForm.name.trim()) return;
    setBusyId("save-pkg");
    try {
      await adminJson("/api/admin/packages", {
        method: "POST",
        body: JSON.stringify({
          ...(editingPkg ? { id: editingPkg.id, slug: editingPkg.slug, previousName: editingPkg.name } : {}),
          ...pkgForm,
          durationDays: pkgForm.unlimited ? 36500 : pkgForm.durationDays,
        }),
      });
      notify(
        editingPkg
          ? `Paket "${pkgForm.name}" güncellendi${pkgForm.applyToExistingCustomers ? " ve bağlı müşterilere uygulandı" : ""}.`
          : `Yeni paket "${pkgForm.name}" oluşturuldu.`,
      );
      setPkgModalOpen(false);
      setEditingPkg(null);
      await loadAll();
    } catch (err: any) {
      notify(err?.message || "Paket kaydedilemedi.", "err");
    } finally {
      setBusyId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter((c) => {
      const exp = Boolean(c.isExpiredNow || c.isExpired) && !isUnlimitedCustomer(c);
      if (statusFilter === "active" && (c.status !== "active" || exp)) return false;
      if (statusFilter === "expired" && c.status !== "expired" && !exp) return false;
      if (statusFilter === "suspended" && c.status !== "suspended") return false;
      if (!q) return true;
      return [c.fullName, getCode(c), c.username, c.packageName, c.phone, c.email]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [customers, query, statusFilter]);

  const stats = useMemo(() => {
    const active = customers.filter((c) => c.status === "active" && (isUnlimitedCustomer(c) || (!c.isExpiredNow && !c.isExpired))).length;
    const expired = customers.filter((c) => !isUnlimitedCustomer(c) && (c.status === "expired" || c.isExpiredNow || c.isExpired)).length;
    const suspended = customers.filter((c) => c.status === "suspended").length;
    return { total: customers.length, active, expired, suspended };
  }, [customers]);

  const ownerUnlimitedAccount = useMemo(
    () =>
      customers.find(
        (c) =>
          c.status === "active" &&
          isUnlimitedCustomer(c) &&
          (c.notes === "OWNER_VIP_SEED" || c.email?.toLowerCase() === "tolgahanmeydan85@gmail.com"),
      ) ||
      customers.find((c) => c.status === "active" && isUnlimitedCustomer(c)) ||
      null,
    [customers],
  );

  const toggleArr = (arr: string[], val: string) =>
    arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val];

  const remainingLabel = (c: CustomerRecord) => {
    if (c.status === "suspended") return "Askıya Alındı";
    if (isUnlimitedCustomer(c)) return "∞ Sınırsız";
    const sec = getRemainingSeconds(c);
    if (sec <= 0 || c.status === "expired" || c.isExpiredNow || c.isExpired) return "Süresi Doldu";
    const days = Math.floor(sec / 86400);
    const hours = Math.floor((sec % 86400) / 3600);
    if (days >= 1) return `${days} gün ${hours} sa`;
    const mins = Math.max(1, Math.floor(sec / 60));
    return `${mins} dk`;
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            toast.type === "ok"
              ? "border-emerald-800/70 bg-emerald-950/50 text-emerald-200"
              : "border-red-800/70 bg-red-950/50 text-red-200"
          }`}
        >
          {toast.type === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Müşteri Yönetimi, Paketler & Satış Kontrolü</h2>
          <p className="text-xs text-slate-400">
            Müşteri hesapları oluşturun, kanal/özellik izinlerini belirleyin. Süresi dolan müşterinin yayını anında kesilir.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
              sqlConfigured
                ? "border-emerald-800/60 bg-emerald-950/30 text-emerald-300"
                : "border-amber-800/60 bg-amber-950/30 text-amber-300"
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            {sqlConfigured ? "Cloud SQL Bağlı" : "Yerel Depo + SQL Hazır"}
          </span>
          <button
            type="button"
            onClick={() => openCreatePackage()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/40 bg-[#151a2e] px-3 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-900/30"
          >
            <Package className="h-3.5 w-3.5 text-purple-300" /> Yeni Paket Oluştur
          </button>
          <button
            type="button"
            onClick={() => openCreateCustomer()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-purple-700/25 hover:brightness-110"
          >
            <UserPlus className="h-3.5 w-3.5" /> Yeni Müşteri Ekle
          </button>
        </div>
      </div>

      {/* Owner ∞ Sınırsız 1-Click Test & Access Card */}
      {ownerUnlimitedAccount && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-950/40 via-[#0F172A] to-purple-950/35 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-300">
              <InfinityIcon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-white">
                <span>Uygulama Sahibi ∞ Sınırsız Erişiminiz</span>
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                  {ownerUnlimitedAccount.email || ownerUnlimitedAccount.fullName}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-300">
                Ana ekranda (/) kullanabileceğiniz erişim kodunuz:{" "}
                <code className="rounded border border-amber-500/40 bg-black/50 px-1.5 py-0.5 font-mono text-amber-200">
                  {getCode(ownerUnlimitedAccount)}
                </code>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(getCode(ownerUnlimitedAccount)).catch(() => {});
                setCopiedId(ownerUnlimitedAccount.id);
                setTimeout(() => setCopiedId(null), 1500);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2642]"
            >
              {copiedId === ownerUnlimitedAccount.id ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" /> Kopyalandı
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Kodu Kopyala
                </>
              )}
            </button>
            <button
              type="button"
              disabled={busyId === `launch-${ownerUnlimitedAccount.id}`}
              onClick={() => handleLaunchTestSession(ownerUnlimitedAccount)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-purple-600 px-3.5 py-1.5 text-xs font-bold text-white shadow hover:brightness-110 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {busyId === `launch-${ownerUnlimitedAccount.id}`
                ? "Açılıyor…"
                : "Ana Uygulamayı ∞ Sınırsız Aç & Test Et"}
            </button>
          </div>
        </div>
      )}

      {/* Global Gate & KPI Row */}
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="rounded-xl border border-white/10 bg-[#121629] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              {gateConfig.gateEnabled ? (
                <Lock className="h-4 w-4 text-emerald-400" />
              ) : (
                <Unlock className="h-4 w-4 text-amber-400" />
              )}
              <div>
                <div className="text-xs font-semibold text-white">Satış / Zorunlu Üyelik Modu</div>
                <div className="text-[11px] text-slate-400">
                  Açık olduğunda müşteri kodu/girişi olmayan veya süresi dolmuş cihazlar yayın oynatamaz.
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={busyId === "gate"}
              onClick={() => saveGateConfig({ gateEnabled: !gateConfig.gateEnabled })}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                gateConfig.gateEnabled
                  ? "bg-emerald-600 text-white hover:bg-emerald-500"
                  : "border border-white/15 bg-[#171c32] text-slate-300 hover:bg-[#1f2642]"
              }`}
            >
              {gateConfig.gateEnabled ? "Zorunlu Giriş: AÇIK" : "Zorunlu Giriş: KAPALI"}
            </button>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <input
              value={gateConfig.contactMessage}
              onChange={(e) => setGateConfig((g) => ({ ...g, contactMessage: e.target.value }))}
              placeholder="Süre dolunca gösterilecek uyarı mesajı"
              className="rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-xs text-white sm:col-span-2"
            />
            <div className="flex gap-2">
              <input
                value={gateConfig.renewalPhone || ""}
                onChange={(e) => setGateConfig((g) => ({ ...g, renewalPhone: e.target.value }))}
                placeholder="WhatsApp / Tel"
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => saveGateConfig({})}
                className="shrink-0 rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#242c4c]"
              >
                Kaydet
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-white/10 overflow-hidden rounded-xl border border-white/10 bg-[#121629]">
          <div className="p-4">
            <div className="text-[11px] font-medium text-slate-400">Aktif Müşteri</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
              {stats.active}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              Toplam {stats.total}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium text-slate-400">Süresi Dolan</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-red-400 tabular-nums">
              {stats.expired}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Yayın kesildi</div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium text-slate-400">Askıda</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
              {stats.suspended}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Yönetici kilidi</div>
          </div>
        </div>
      </div>

      {/* Flexible Package Presets Studio */}
      <div className="space-y-3 rounded-2xl border border-white/10 bg-[#121629] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Esnek Satış Paketleri ({packages.length})</h3>
            <p className="text-[11px] text-[#8c94b1]">
              Paketleri dilediğiniz gibi düzenleyin, kopyalayın, silin veya müşteriye özel sınırsız yeni paket ekleyin.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openCreatePackage()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-600/15 px-3 py-1.5 text-xs font-semibold text-purple-200 hover:bg-purple-600/25"
          >
            <Plus className="h-3.5 w-3.5" /> Özel Paket Ekle
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {packages.map((p) => {
            const isActive = p.isActive !== false;
            const isUnl = p.durationDays >= 36500;
            return (
              <div
                key={p.id || p.slug}
                className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                  isActive
                    ? "border-white/10 bg-[#171c32]"
                    : "border-amber-500/25 bg-[#121526]/70 opacity-75"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-white">{p.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isActive
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {isActive ? "Yayında" : "Pasif"}
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-semibold text-cyan-300 tabular-nums">
                      {p.priceLabel || (isUnl ? "∞ Sınırsız" : `${p.durationDays} gün`)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#8c94b1]">
                    {p.description || "Müşteriye özel yapılandırılabilir yayın paketi."}
                  </p>
                  <div className="mt-2 font-mono text-[11px] text-slate-400 tabular-nums">
                    {isUnl ? "∞ Süresiz" : `${p.durationDays} gün`} · maks {p.maxDevices} cihaz
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {p.allowedCategories.map((cat) => (
                      <span key={cat} className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {cat}
                      </span>
                    ))}
                    {p.allowedSubCategories.length > 0 && (
                      <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] text-purple-200">
                        +{p.allowedSubCategories.length} alt kategori
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditPackage(p)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#0d1020] px-2 py-1 text-[11px] font-medium text-purple-200 hover:border-purple-400/50 hover:text-white"
                    >
                      <Edit3 className="h-3 w-3" /> Düzenle
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreatePackage(p)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#0d1020] px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white"
                      title="Bu paketi kopyalayarak yeni paket oluştur"
                    >
                      <CopyPlus className="h-3 w-3" /> Kopyala
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `pkg-toggle-${p.id}`}
                      onClick={() => handleTogglePackageActive(p)}
                      className="rounded-md border border-white/10 bg-[#0d1020] px-2 py-1 text-[11px] text-slate-300 hover:text-white"
                    >
                      {isActive ? "Pasif Yap" : "Aktif Et"}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `pkg-sync-${p.id}`}
                      onClick={() => handleSyncPackageCustomers(p)}
                      className="rounded-md border border-cyan-500/30 bg-cyan-950/30 px-2 py-1 text-[11px] text-cyan-200 hover:bg-cyan-900/40"
                      title="Bu paketi kullanan müşterilerin yetkilerini güncelle"
                    >
                      {busyId === `pkg-sync-${p.id}` ? "…" : "Müşterilere Uygula"}
                    </button>
                    {confirmRowAction === `pkg-del-${p.id}` ? (
                      <div className="ml-auto inline-flex items-center gap-1 rounded border border-red-500/60 bg-red-950/70 px-1.5 py-0.5">
                        <button
                          type="button"
                          onClick={() => handleDeletePackage(p)}
                          disabled={busyId === `pkg-del-${p.id}`}
                          className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                        >
                          Sil
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRowAction(null)}
                          className="rounded bg-[#171c32] px-1.5 py-0.5 text-[10px] text-slate-300"
                        >
                          Vazgeç
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRowAction(`pkg-del-${p.id}`)}
                        className="ml-auto rounded-md border border-white/10 p-1 text-red-400 hover:border-red-500/40 hover:bg-red-950/40"
                        title="Paketi Sil"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openCreateCustomer(p)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-purple-500/30 bg-[#0d1020] py-1.5 text-[11px] font-medium text-slate-200 hover:border-purple-400 hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5 text-purple-300" /> Bu Paketle Müşteri Oluştur
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Search & Filter Strip */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Müşteri adı, erişim kodu (NX-...), kullanıcı adı veya paket ara…"
            className="w-full rounded-lg border border-white/10 bg-[#121629] py-2 pl-9 pr-3 text-xs text-white outline-none focus:border-[#9565ff]"
          />
        </div>
        <div className="flex overflow-hidden rounded-lg border border-white/10 bg-[#121629] text-xs">
          {[
            { id: "all" as const, label: "Tümü" },
            { id: "active" as const, label: "Aktif" },
            { id: "expired" as const, label: "Süresi Doldu" },
            { id: "suspended" as const, label: "Askıda" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-2 font-medium ${
                statusFilter === f.id ? "bg-[#171c32] text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="rounded-lg border border-white/10 bg-[#121629] p-2 text-slate-300 hover:bg-[#1f2642]"
          title="Yenile"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Customers Table */}
      <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#121629]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 bg-[#171c32] text-[11px] text-slate-400">
            <tr>
              <th className="px-4 py-2.5 font-medium">Müşteri</th>
              <th className="px-4 py-2.5 font-medium">Erişim Kodu</th>
              <th className="px-4 py-2.5 font-medium">Paket & Yetkiler</th>
              <th className="px-4 py-2.5 font-medium">Durum / Kalan Süre</th>
              <th className="px-4 py-2.5 text-right font-medium">Hızlı İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {loading && customers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  Müşteriler yükleniyor…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center">
                  <Users className="mx-auto mb-2 h-7 w-7 text-slate-600" />
                  <div className="font-medium text-slate-300">Henüz kayıtlı müşteri yok</div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Satış için ilk müşterinizi oluşturup erişim kodu (NX-...) üretin.
                  </p>
                </td>
              </tr>
            ) : (
              filtered.map((c) => {
                const unl = isUnlimitedCustomer(c);
                const isExpiredNow = !unl && (c.status === "expired" || Boolean(c.isExpiredNow || c.isExpired));
                const code = getCode(c);
                return (
                  <tr key={c.id} className="hover:bg-[#1a2038]/35">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-white">{c.fullName}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {c.username ? `@${c.username}` : "Kodlu Giriş"}
                        {c.phone ? ` · ${c.phone}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <code className="rounded border border-white/15 bg-[#171c32] px-2 py-1 font-mono text-[11px] text-[#c8b2ff] tabular-nums">
                          {code}
                        </code>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(code).catch(() => {});
                            setCopiedId(c.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-[#1f2642] hover:text-white"
                          title="Kodu kopyala"
                        >
                          {copiedId === c.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-200">{c.packageName}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {c.allowedCategories.join(", ")}
                        {c.allowedSubCategories?.length > 0 ? ` · ${c.allowedSubCategories.slice(0, 3).join(", ")}` : ""}
                        {" · "}
                        <span className="font-mono tabular-nums">{c.maxDevices} cihaz</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div
                        className={`flex items-center gap-1.5 font-medium ${
                          c.status === "suspended"
                            ? "text-amber-400"
                            : isExpiredNow
                              ? "text-red-400"
                              : unl
                                ? "text-amber-300"
                                : "text-emerald-400"
                        }`}
                      >
                        {unl ? <InfinityIcon className="h-3.5 w-3.5 shrink-0" /> : <Clock className="h-3.5 w-3.5 shrink-0" />}
                        <span className="font-mono tabular-nums">{remainingLabel(c)}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                        {unl ? "Süre Sınırı Yok" : `Bitiş: ${new Date(c.expiresAt).toLocaleDateString("tr-TR")}`}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1">
                        {c.status === "active" && !isExpiredNow && (
                          <button
                            type="button"
                            onClick={() => handleLaunchTestSession(c)}
                            disabled={busyId === `launch-${c.id}`}
                            className="inline-flex items-center gap-1 rounded border border-purple-600/50 bg-purple-950/40 px-2 py-1 text-[11px] font-medium text-purple-200 hover:bg-purple-900/50"
                            title="Bu üyelikle ana uygulamayı aç ve yetkileri test et"
                          >
                            <Play className="h-3 w-3" /> Test Et
                          </button>
                        )}
                        {!unl && (
                          <button
                            type="button"
                            onClick={() => handleExtend(c.id, 36500)}
                            disabled={busyId === `ext-${c.id}`}
                            className="inline-flex items-center gap-1 rounded border border-amber-600/50 bg-amber-950/40 px-2 py-1 font-mono text-[11px] text-amber-300 hover:bg-amber-900/50"
                            title="Süresiz / Ömür Boyu yap"
                          >
                            <InfinityIcon className="h-3 w-3" /> Sınırsız
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleExtend(c.id, 30)}
                          disabled={busyId === `ext-${c.id}`}
                          className="rounded border border-white/15 bg-[#171c32] px-2 py-1 font-mono text-[11px] text-emerald-300 hover:bg-[#1f2642]"
                          title="30 gün uzat"
                        >
                          +30g
                        </button>
                        {confirmRowAction === `expire-${c.id}` ? (
                          <div className="inline-flex items-center gap-1 rounded border border-red-700/70 bg-red-950/80 px-1.5 py-0.5">
                            <button
                              type="button"
                              onClick={() => handleExpireNow(c)}
                              disabled={busyId === `exp-${c.id}`}
                              className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-red-500"
                            >
                              Kes!
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRowAction(null)}
                              className="rounded bg-[#171c32] px-1.5 py-0.5 text-[10px] text-slate-300"
                            >
                              İptal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRowAction(`expire-${c.id}`)}
                            disabled={busyId === `exp-${c.id}`}
                            className="inline-flex items-center gap-1 rounded border border-red-800/60 bg-red-950/40 px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-900/50"
                            title="Üyelik süresini hemen sıfırla ve yayını kes"
                          >
                            <ShieldAlert className="h-3 w-3" /> Süreyi Kes
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditCustomer(c)}
                          className="rounded border border-white/15 px-2 py-1 text-[11px] text-slate-200 hover:bg-[#1f2642]"
                        >
                          Düzenle
                        </button>
                        {confirmRowAction === `delete-${c.id}` ? (
                          <div className="inline-flex items-center gap-1 rounded border border-red-700/70 bg-red-950/80 px-1.5 py-0.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomer(c)}
                              disabled={busyId === `del-${c.id}`}
                              className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-red-500"
                            >
                              Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRowAction(null)}
                              className="rounded bg-[#171c32] px-1.5 py-0.5 text-[10px] text-slate-300"
                            >
                              İptal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRowAction(`delete-${c.id}`)}
                            disabled={busyId === `del-${c.id}`}
                            className="rounded border border-white/10 p-1 text-red-400 hover:bg-red-950/40"
                            title="Sil"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Customer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-2xl rounded-xl border border-white/10 bg-[#121629] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#b89aff]" />
                <h3 className="text-base font-semibold text-white">
                  {editingCustomer ? `Müşteriyi Düzenle · ${editingCustomer.fullName}` : "Yeni Müşteri Hesabı Oluştur"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#1f2642] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomer} className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-slate-300">Ad Soyad / Müşteri Adı *</span>
                  <input
                    required
                    value={form.fullName}
                    onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                    placeholder="Örn: Ahmet Yılmaz"
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-white outline-none focus:border-[#9565ff]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-slate-300">Paket Seçimi</span>
                  <select
                    value={form.packageName}
                    onChange={(e) => applyPackageToForm(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-white outline-none"
                  >
                    {packages.map((p) => (
                      <option key={p.slug} value={p.name}>
                        {p.name} ({p.durationDays} gün)
                      </option>
                    ))}
                    <option value="Özel Paket">Özel Paket</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-slate-300">Kullanıcı Adı (opsiyonel)</span>
                  <input
                    value={form.username}
                    onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                    placeholder="ahmet34"
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-white outline-none focus:border-[#9565ff]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-slate-300">
                    {editingCustomer ? "Yeni Şifre (değiştirmek için girin)" : "Müşteri Şifresi (opsiyonel)"}
                  </span>
                  <input
                    type="password"
                    value={form.password}
                    onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder="••••••"
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-white outline-none focus:border-[#9565ff]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-slate-300">Telefon / WhatsApp</span>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="05XX XXX XX XX"
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-white outline-none"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-slate-300">
                    E-posta Adresi (Ön Kayıtlı Google ile Giriş için, opsiyonel)
                  </span>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="ornek@gmail.com (yalnızca bu mail Google ile giriş yapabilir)"
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-white outline-none focus:border-[#9565ff]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {!editingCustomer ? (
                    <label className="block">
                      <span className="mb-1 block text-slate-300">Süre (Gün)</span>
                      <input
                        type="number"
                        min={1}
                        max={36500}
                        disabled={form.unlimited}
                        value={form.unlimited ? 36500 : form.durationDays}
                        onChange={(e) => setForm((f) => ({ ...f, durationDays: Number(e.target.value) || 30 }))}
                        className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-white disabled:opacity-50"
                      />
                    </label>
                  ) : (
                    <label className="block">
                      <span className="mb-1 block text-slate-300">Hesap Durumu</span>
                      <select
                        value={form.status}
                        onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as any }))}
                        className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-white"
                      >
                        <option value="active">Aktif</option>
                        <option value="expired">Süresi Doldu</option>
                        <option value="suspended">Askıda</option>
                      </select>
                    </label>
                  )}
                  <label className="block">
                    <span className="mb-1 block text-slate-300">Maks Cihaz</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={form.maxDevices}
                      onChange={(e) => setForm((f) => ({ ...f, maxDevices: Number(e.target.value) || 1 }))}
                      className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-white"
                    />
                  </label>
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-amber-500/35 bg-amber-950/25 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <InfinityIcon className="h-4 w-4 text-amber-300" />
                  <div>
                    <div className="font-semibold text-amber-200">∞ Sınırsız (Ömür Boyu) Üyelik</div>
                    <div className="text-[11px] text-amber-200/70">Süresi asla dolmaz; tam kontrol ve tüm testler için idealdir.</div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={form.unlimited}
                  onChange={(e) => setForm((f) => ({ ...f, unlimited: e.target.checked }))}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              {/* Allowed Categories */}
              <div>
                <div className="mb-1.5 font-medium text-slate-300">Açık Ana Kategoriler</div>
                <div className="flex flex-wrap gap-2">
                  {ALL_CATEGORIES.map((cat) => {
                    const active = form.allowedCategories.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, allowedCategories: toggleArr(f.allowedCategories, cat.id) }))}
                        className={`rounded-lg border px-2.5 py-1.5 font-medium ${
                          active
                            ? "border-[#9565ff] bg-[#7049d7]/20 text-white"
                            : "border-white/15 bg-[#171c32] text-slate-400"
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Allowed SubCategories */}
              <div>
                <div className="mb-1.5 font-medium text-slate-300">
                  İzinli Alt Kategoriler / Platformlar <span className="text-slate-500">(seçilen üst kategoriler içinde geçerlidir; boş bırakılırsa yalnızca seçilen üst kategorilerin tüm alt türleri açık olur)</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_SUBCATEGORIES.map((sub) => {
                    const active = form.allowedSubCategories.includes(sub);
                    return (
                      <button
                        key={sub}
                        type="button"
                        onClick={() =>
                          setForm((f) => ({ ...f, allowedSubCategories: toggleArr(f.allowedSubCategories, sub) }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                          active
                            ? "border-emerald-500 bg-emerald-600/20 text-emerald-200"
                            : "border-white/10 bg-[#171c32] text-slate-400"
                        }`}
                      >
                        {sub}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Allowed Features */}
              <div>
                <div className="mb-1.5 font-medium text-slate-300">Verilecek Özellikler</div>
                <div className="flex flex-wrap gap-2">
                  {ALL_FEATURES.map((feat) => {
                    const active = form.allowedFeatures.includes(feat.id);
                    return (
                      <button
                        key={feat.id}
                        type="button"
                        onClick={() =>
                          setForm((f) => ({ ...f, allowedFeatures: toggleArr(f.allowedFeatures, feat.id) }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                          active
                            ? "border-[#9565ff] bg-[#7049d7]/20 text-sky-200"
                            : "border-white/10 bg-[#171c32] text-slate-400"
                        }`}
                      >
                        {feat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block">
                <span className="mb-1 block text-slate-300">Not (opsiyonel)</span>
                <input
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Ödeme / bayi notu…"
                  className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-white outline-none"
                />
              </label>

              <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-white/15 bg-[#171c32] px-4 py-2 font-medium text-slate-300 hover:bg-[#1f2642]"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={busyId === "save-customer"}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2 font-semibold text-white hover:brightness-110 disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {busyId === "save-customer" ? "Kaydediliyor…" : editingCustomer ? "Güncelle" : "Müşteri Oluştur"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Package Creator / Editor Modal */}
      {pkgModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-2xl rounded-2xl border border-white/10 bg-[#121629] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-semibold text-white">
                  {editingPkg ? `Paketi Düzenle · ${editingPkg.name}` : "Yeni Özel Satış Paketi Oluştur"}
                </h3>
                <p className="text-[11px] text-[#8c94b1]">
                  Kategori, alt platform, süre, cihaz limiti ve özellik haklarını tamamen özelleştirin.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPkgModalOpen(false);
                  setEditingPkg(null);
                }}
                className="rounded p-1 text-slate-400 hover:bg-[#1f2642] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePackage} className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-slate-300">Paket Adı *</span>
                  <input
                    required
                    value={pkgForm.name}
                    onChange={(e) => setPkgForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Örn: NEXORA Süper Spor & Sinema Özel"
                    className="w-full rounded-lg border border-white/10 bg-[#0d1020] px-3 py-2 text-white outline-none focus:border-purple-400"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-slate-300">Süre (Gün)</span>
                  <input
                    type="number"
                    min={1}
                    max={36500}
                    disabled={pkgForm.unlimited}
                    value={pkgForm.unlimited ? 36500 : pkgForm.durationDays}
                    onChange={(e) => setPkgForm((f) => ({ ...f, durationDays: Number(e.target.value) || 30 }))}
                    className="w-full rounded-lg border border-white/10 bg-[#0d1020] px-3 py-2 font-mono text-white disabled:opacity-50"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-slate-300">Maksimum Cihaz</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={pkgForm.maxDevices}
                    onChange={(e) => setPkgForm((f) => ({ ...f, maxDevices: Number(e.target.value) || 2 }))}
                    className="w-full rounded-lg border border-white/10 bg-[#0d1020] px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-slate-300">Fiyat / Etiket</span>
                  <input
                    value={pkgForm.priceLabel}
                    onChange={(e) => setPkgForm((f) => ({ ...f, priceLabel: e.target.value }))}
                    placeholder="₺299 / Ay"
                    className="w-full rounded-lg border border-white/10 bg-[#0d1020] px-3 py-2 text-white"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-slate-300">Durum</span>
                  <select
                    value={pkgForm.isActive ? "active" : "passive"}
                    onChange={(e) => setPkgForm((f) => ({ ...f, isActive: e.target.value === "active" }))}
                    className="w-full rounded-lg border border-white/10 bg-[#0d1020] px-3 py-2 text-white"
                  >
                    <option value="active">Yayında (Satışa Açık)</option>
                    <option value="passive">Pasif (Yalnızca Admin)</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-slate-300">Paket İçeriği / Müşteri Açıklaması</span>
                <textarea
                  rows={2}
                  value={pkgForm.description}
                  onChange={(e) => setPkgForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Pakette yer alan kanallar, sinema arşivi ve özel ayrıcalıklar…"
                  className="w-full rounded-lg border border-white/10 bg-[#0d1020] px-3 py-2 text-white outline-none focus:border-purple-400"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-amber-500/35 bg-amber-950/25 px-3.5 py-2">
                <span className="font-semibold text-amber-200">∞ Sınırsız (Ömür Boyu) Paket</span>
                <input
                  type="checkbox"
                  checked={pkgForm.unlimited}
                  onChange={(e) => setPkgForm((f) => ({ ...f, unlimited: e.target.checked }))}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              <div>
                <div className="mb-1.5 font-medium text-slate-300">Açık Ana Kategoriler</div>
                <div className="flex flex-wrap gap-2">
                  {ALL_CATEGORIES.map((cat) => {
                    const active = pkgForm.allowedCategories.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() =>
                          setPkgForm((f) => ({ ...f, allowedCategories: toggleArr(f.allowedCategories, cat.id) }))
                        }
                        className={`rounded-lg border px-2.5 py-1.5 font-medium ${
                          active
                            ? "border-purple-400 bg-purple-600/25 text-white"
                            : "border-white/10 bg-[#0d1020] text-slate-400"
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 font-medium text-slate-300">
                  İzinli Alt Kategoriler <span className="text-slate-500">(seçilen üst kategoriler içinde geçerlidir; özel alt kategori de ekleyebilirsiniz)</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(new Set([...ALL_SUBCATEGORIES, ...pkgForm.allowedSubCategories])).map((sub) => {
                    const active = pkgForm.allowedSubCategories.includes(sub);
                    return (
                      <button
                        key={sub}
                        type="button"
                        onClick={() =>
                          setPkgForm((f) => ({ ...f, allowedSubCategories: toggleArr(f.allowedSubCategories, sub) }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                          active
                            ? "border-emerald-500 bg-emerald-600/20 text-emerald-200"
                            : "border-white/10 bg-[#0d1020] text-slate-400"
                        }`}
                      >
                        {sub}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    value={customSubInput}
                    onChange={(e) => setCustomSubInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const val = customSubInput.trim();
                        if (val && !pkgForm.allowedSubCategories.includes(val)) {
                          setPkgForm((f) => ({ ...f, allowedSubCategories: [...f.allowedSubCategories, val] }));
                          setCustomSubInput("");
                        }
                      }
                    }}
                    placeholder="Özel alt kategori ekle (örn: Kanal D, TOD, Yerli Sinema)…"
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0d1020] px-3 py-1.5 text-white outline-none focus:border-purple-400"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = customSubInput.trim();
                      if (val && !pkgForm.allowedSubCategories.includes(val)) {
                        setPkgForm((f) => ({ ...f, allowedSubCategories: [...f.allowedSubCategories, val] }));
                        setCustomSubInput("");
                      }
                    }}
                    className="rounded-lg border border-purple-500/40 bg-purple-600/20 px-3 py-1.5 font-medium text-purple-200 hover:bg-purple-600/30"
                  >
                    + Ekle
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1.5 font-medium text-slate-300">Verilecek Özellikler</div>
                <div className="flex flex-wrap gap-2">
                  {ALL_FEATURES.map((feat) => {
                    const active = pkgForm.allowedFeatures.includes(feat.id);
                    return (
                      <button
                        key={feat.id}
                        type="button"
                        onClick={() =>
                          setPkgForm((f) => ({ ...f, allowedFeatures: toggleArr(f.allowedFeatures, feat.id) }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                          active
                            ? "border-cyan-400 bg-cyan-600/20 text-cyan-200"
                            : "border-white/10 bg-[#0d1020] text-slate-400"
                        }`}
                      >
                        {feat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {editingPkg && (
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-cyan-500/30 bg-cyan-950/20 px-3.5 py-2">
                  <span className="text-[11px] font-medium text-cyan-200">
                    Bu paketi kullanan mevcut müşterilerin yetkilerini de otomatik güncelle
                  </span>
                  <input
                    type="checkbox"
                    checked={pkgForm.applyToExistingCustomers}
                    onChange={(e) => setPkgForm((f) => ({ ...f, applyToExistingCustomers: e.target.checked }))}
                    className="h-4 w-4 accent-cyan-400"
                  />
                </label>
              )}

              <div className="flex justify-end gap-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setPkgModalOpen(false);
                    setEditingPkg(null);
                  }}
                  className="rounded-lg border border-white/10 px-3 py-2 text-slate-300 hover:bg-white/5"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={busyId === "save-pkg"}
                  className="rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  {busyId === "save-pkg" ? "Kaydediliyor…" : editingPkg ? "Değişiklikleri Kaydet" : "Paketi Oluştur"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
