// SERVER-ONLY: Customer Subscription, Entitlement Filtering & Real-Time Hard Cutoff Gate
// Uses Cloud SQL PostgreSQL (Drizzle) with JSON KV mirror fallback.

import crypto from "node:crypto";
import { and, desc, eq, ilike, inArray, lt } from "drizzle-orm";
import { db, getSqlErrorMessage, isSqlConfigured, isTransientSqlError, withSqlRetry } from "../db/index.ts";
import { customerPackages, customers, customerSessions } from "../db/schema.ts";
import { getKvSetting, setKvSetting } from "./cloudsql-sync.server.ts";
import { logAudit } from "./audit.server.ts";

export const ALL_CUSTOMER_CATEGORIES = ["Live TV", "Movies", "Series", "Radio", "TV Programs"] as const;
export const ALL_CUSTOMER_SUBCATEGORIES = [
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
] as const;

export const ALL_CUSTOMER_FEATURES = [
  { id: "live-tv", label: "Canlı TV" },
  { id: "movies", label: "Filmler" },
  { id: "series", label: "Diziler" },
  { id: "radio", label: "Radyo" },
  { id: "epg", label: "Canlı EPG Yayın Akışı" },
  { id: "tgtv", label: "TG NexoRA TV 7/24" },
  { id: "ai-assistant", label: "Yapay Zeka Asistanı" },
  { id: "4k-uhd", label: "4K / Full HD Kalite" },
  { id: "foreign-channels", label: "Yabancı Kanallar" },
  { id: "sports-vip", label: "Spor & Özel Altyapı Kanalları" },
] as const;

export type CustomerPackageDto = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  durationDays: number;
  priceLabel: string;
  allowedCategories: string[];
  allowedSubCategories: string[];
  allowedFeatures: string[];
  maxDevices: number;
  isActive: boolean;
};

export type CustomerDto = {
  id: number;
  uid?: string | null;
  customerCode: string;
  username?: string | null;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  packageName: string;
  status: "active" | "suspended" | "expired";
  startsAt: string;
  expiresAt: string;
  allowedCategories: string[];
  allowedSubCategories: string[];
  allowedFeatures: string[];
  maxDevices: number;
  notes?: string | null;
  lastSeenAt?: string | null;
  createdAt: string;
  remainingMs: number;
  isExpiredNow: boolean;
  isUnlimited: boolean;
};

export type CustomerGateConfig = {
  gateEnabled: boolean;
  contactMessage: string;
  renewalUrl?: string;
  renewalPhone?: string;
};

const FALLBACK_PACKAGES_KEY = "customer_packages_fallback";
const PACKAGES_SEEDED_KV_KEY = "customer_packages_defaults_seeded_v1";
const FALLBACK_CUSTOMERS_KEY = "customers_fallback";
const FALLBACK_SESSIONS_KEY = "customer_sessions_fallback";
const GATE_CONFIG_KEY = "customer_gate_config";

const DEFAULT_PACKAGES: Omit<CustomerPackageDto, "id">[] = [
  {
    slug: "baslangic",
    name: "Başlangıç Paketi",
    description: "Ulusal kanallar, haber, radyo ve EBA TV eğitim kanalları.",
    durationDays: 30,
    priceLabel: "₺199 / Ay",
    allowedCategories: ["Live TV", "Radio"],
    allowedSubCategories: ["Ulusal", "Haber", "Eğitim / EBA TV", "Müzik"],
    allowedFeatures: ["live-tv", "radio", "epg"],
    maxDevices: 1,
    isActive: true,
  },
  {
    slug: "aile-sinema",
    name: "Aile & Sinema Paketi",
    description: "Tüm yerli TV kanalları, diziler, sinema filmleri, belgesel, çocuk ve AI asistan.",
    durationDays: 30,
    priceLabel: "₺299 / Ay",
    allowedCategories: ["Live TV", "Movies", "Series", "Radio", "TV Programs"],
    allowedSubCategories: [
      "Ulusal",
      "Haber",
      "Spor",
      "Belgesel",
      "Sinema",
      "Çocuk",
      "Eğitim / EBA TV",
      "Müzik",
    ],
    allowedFeatures: ["live-tv", "movies", "series", "radio", "epg", "tgtv", "ai-assistant"],
    maxDevices: 2,
    isActive: true,
  },
  {
    slug: "nexora-vip",
    name: "TG NexoRA TV VIP Full",
    description: "Tüm yerli + 4.248+ yabancı kanal, 4K UHD, TG TV, spor ve özel altyapı paketleri.",
    durationDays: 30,
    priceLabel: "₺449 / Ay",
    allowedCategories: [...ALL_CUSTOMER_CATEGORIES],
    allowedSubCategories: [...ALL_CUSTOMER_SUBCATEGORIES],
    allowedFeatures: ALL_CUSTOMER_FEATURES.map((f) => f.id),
    maxDevices: 4,
    isActive: true,
  },
  {
    slug: "nexora-sinirsiz",
    name: "TG NexoRA TV ∞ Sınırsız VIP",
    description: "Süresiz / ömür boyu tam erişim: tüm yerli + 4.248+ yabancı kanal, spor, sinema, eğitim ve yönetici test yetkisi.",
    durationDays: 36500,
    priceLabel: "∞ Sınırsız",
    allowedCategories: [...ALL_CUSTOMER_CATEGORIES],
    allowedSubCategories: [...ALL_CUSTOMER_SUBCATEGORIES],
    allowedFeatures: ALL_CUSTOMER_FEATURES.map((f) => f.id),
    maxDevices: 10,
    isActive: true,
  },
];

function hashCustomerPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyCustomerPassword(password: string, storedHash: string): boolean {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function sha256(val: string): string {
  return crypto.createHash("sha256").update(val).digest("hex");
}

export function normalizeFeatureId(id: string): string {
  const clean = String(id || "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-");
  if (!clean) return "";
  if (clean === "canli-tv" || clean === "livetv") return "live-tv";
  if (clean === "tv-program" || clean === "tvprograms") return "tv-programs";
  if (clean === "yapay-zeka" || clean === "ai") return "ai-assistant";
  if (clean === "tg-tv") return "tgtv";
  if (clean === "foreign") return "foreign-channels";
  if (clean === "sports") return "sports-vip";
  return clean;
}

export function normalizeFeatureList(features: unknown): string[] {
  if (!Array.isArray(features)) return [];
  const seen = new Set<string>();
  for (const item of features) {
    const norm = normalizeFeatureId(String(item || ""));
    if (norm) seen.add(norm);
  }
  return Array.from(seen);
}

export function subCategoryMatches(streamSubRaw: unknown, allowedSubs: string[]): boolean {
  if (!allowedSubs.length) return true;
  if (allowedSubs.includes("Tümü")) return true;
  const s = String(streamSubRaw || "").trim().toLowerCase();
  if (!s) return false;
  for (const rawAllowed of allowedSubs) {
    const a = String(rawAllowed || "").trim().toLowerCase();
    if (!a) continue;
    if (s === a) return true;
    if (a === "sinema" && s.includes("sinema") && !s.includes("yabancı") && !s.includes("yabanci")) return true;
    if (a === "spor" && (s === "spor" || (s.includes("spor") && !s.includes("yabancı") && !s.includes("yabanci")))) return true;
    if (a.includes("eba") && (s.includes("eba") || s.includes("eğitim") || s.includes("egitim"))) return true;
    if (a === "haber" && s.includes("haber") && !s.includes("yabancı") && !s.includes("yabanci")) return true;
    if ((a === "çocuk" || a === "cocuk") && (s.includes("çocuk") || s.includes("cocuk"))) return true;
    if ((a === "müzik" || a === "muzik") && (s.includes("müzik") || s.includes("muzik"))) return true;
    if (a === "belgesel" && s.includes("belgesel")) return true;
    if (a === "ulusal" && s.includes("ulusal")) return true;
    if (a === "yabancı tv" && (s === "yabancı tv" || s === "yabancı")) return true;
    if (a === "yabancı spor" && s.includes("yabancı") && s.includes("spor")) return true;
    if (a === "yabancı haber" && s.includes("yabancı") && s.includes("haber")) return true;
    if (a === "yabancı sinema" && s.includes("yabancı") && s.includes("sinema")) return true;
  }
  return false;
}

function isUnlimitedCustomerDto(customer: { isUnlimited?: boolean; expiresAt?: string; notes?: string | null }): boolean {
  if (customer.isUnlimited) return true;
  if (customer.notes === "OWNER_VIP_SEED") return true;
  if (!customer.expiresAt) return false;
  const d = new Date(customer.expiresAt);
  return Number.isFinite(d.getTime()) && d.getUTCFullYear() >= 2050;
}

export function generateCustomerCode(): string {
  const part1 = crypto.randomBytes(2).toString("hex").toUpperCase();
  const part2 = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `NX-${part1}-${part2}`;
}

function computeCustomerDto(raw: any): CustomerDto {
  const expDate = new Date(raw.expiresAt);
  const expMs = expDate.getTime();
  const isUnlimited =
    (Number.isFinite(expMs) && expDate.getUTCFullYear() >= 2050) || raw.notes === "OWNER_VIP_SEED";
  const now = Date.now();
  const remainingMs = Number.isFinite(expMs) ? Math.max(0, expMs - now) : 0;
  const isExpiredNow = !isUnlimited && (!Number.isFinite(expMs) || expMs <= now || raw.status === "expired");
  const effectiveStatus: "active" | "suspended" | "expired" =
    raw.status === "suspended" ? "suspended" : isExpiredNow ? "expired" : "active";

  return {
    id: Number(raw.id),
    uid: raw.uid ?? null,
    customerCode: String(raw.customerCode),
    username: raw.username ?? null,
    fullName: String(raw.fullName),
    email: raw.email ?? null,
    phone: raw.phone ?? null,
    packageName: String(raw.packageName || "Standart"),
    status: effectiveStatus,
    startsAt: raw.startsAt ? new Date(raw.startsAt).toISOString() : new Date().toISOString(),
    expiresAt: raw.expiresAt ? expDate.toISOString() : new Date().toISOString(),
    allowedCategories: Array.isArray(raw.allowedCategories) ? raw.allowedCategories : [],
    allowedSubCategories: Array.isArray(raw.allowedSubCategories) ? raw.allowedSubCategories : [],
    allowedFeatures: normalizeFeatureList(raw.allowedFeatures),
    maxDevices: Number(raw.maxDevices || 2),
    notes: raw.notes ?? null,
    lastSeenAt: raw.lastSeenAt ? new Date(raw.lastSeenAt).toISOString() : null,
    createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : new Date().toISOString(),
    remainingMs,
    isExpiredNow,
    isUnlimited,
  };
}

export function maskCustomerCode(code: string | null | undefined): string {
  const c = String(code || "").trim();
  if (c.length <= 4) return "NX-••••";
  return `${c.slice(0, 3)}••••-${c.slice(-4)}`;
}

export function sanitizeCustomerForClient(dto: CustomerDto): CustomerDto {
  const { notes: _omitNotes, ...safe } = dto;
  return { ...safe, notes: null };
}

const CUST_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const CUST_LOCKOUT_MS = 15 * 60 * 1000;
const CUST_MAX_FAILED = 8;
const customerLoginAttempts = new Map<string, { count: number; firstAt: number; lockedUntil: number }>();

export function checkCustomerLoginLockout(ip: string): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  for (const [k, rec] of customerLoginAttempts) {
    if (rec.lockedUntil <= now && now - rec.firstAt > CUST_LOGIN_WINDOW_MS) {
      customerLoginAttempts.delete(k);
    }
  }
  const rec = customerLoginAttempts.get(ip);
  if (rec && rec.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000)) };
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordFailedCustomerLogin(ip: string): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = customerLoginAttempts.get(ip);
  let count = 1;
  let firstAt = now;
  if (existing && now - existing.firstAt <= CUST_LOGIN_WINDOW_MS) {
    count = existing.count + 1;
    firstAt = existing.firstAt;
  }
  const lockedUntil = count >= CUST_MAX_FAILED ? now + CUST_LOCKOUT_MS : 0;
  customerLoginAttempts.set(ip, { count, firstAt, lockedUntil });
  return {
    locked: lockedUntil > 0,
    retryAfterSec: lockedUntil > 0 ? Math.ceil(CUST_LOCKOUT_MS / 1000) : 0,
  };
}

export function clearCustomerLoginFailures(ip: string): void {
  customerLoginAttempts.delete(ip);
}

export async function getCustomerGateConfig(): Promise<CustomerGateConfig> {
  const cfg = await getKvSetting<Partial<CustomerGateConfig>>(GATE_CONFIG_KEY, {});
  return {
    gateEnabled: cfg?.gateEnabled !== undefined ? Boolean(cfg.gateEnabled) : true,
    contactMessage:
      cfg?.contactMessage ||
      "Üyelik süreniz dolmuştur. Kesintisiz 4K yayın için yeni üyelik alın veya müşteri kodunuzu yenileyin.",
    renewalUrl: cfg?.renewalUrl || "",
    renewalPhone: cfg?.renewalPhone || "",
  };
}

export async function setCustomerGateConfig(patch: Partial<CustomerGateConfig>): Promise<CustomerGateConfig> {
  const current = await getCustomerGateConfig();
  const next: CustomerGateConfig = {
    gateEnabled: patch.gateEnabled !== undefined ? Boolean(patch.gateEnabled) : current.gateEnabled,
    contactMessage:
      typeof patch.contactMessage === "string" && patch.contactMessage.trim()
        ? patch.contactMessage.trim()
        : current.contactMessage,
    renewalUrl: typeof patch.renewalUrl === "string" ? patch.renewalUrl.trim() : current.renewalUrl,
    renewalPhone: typeof patch.renewalPhone === "string" ? patch.renewalPhone.trim() : current.renewalPhone,
  };
  await setKvSetting(GATE_CONFIG_KEY, next);
  return next;
}

export async function ensureDefaultPackages(): Promise<CustomerPackageDto[]> {
  const alreadySeeded = await getKvSetting<boolean>(PACKAGES_SEEDED_KV_KEY, false);

  if (isSqlConfigured()) {
    try {
      const rows = await withSqlRetry(async () => {
        const existing = await db.select().from(customerPackages);
        if (!alreadySeeded && existing.length === 0) {
          for (const pkg of DEFAULT_PACKAGES) {
            await db
              .insert(customerPackages)
              .values(pkg)
              .onConflictDoNothing({ target: customerPackages.slug });
          }
          await setKvSetting(PACKAGES_SEEDED_KV_KEY, true).catch(() => {});
          return db.select().from(customerPackages);
        }
        if (!alreadySeeded && existing.length > 0) {
          await setKvSetting(PACKAGES_SEEDED_KV_KEY, true).catch(() => {});
        }
        return existing;
      });
      return rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description,
        durationDays: r.durationDays,
        priceLabel: r.priceLabel,
        allowedCategories: Array.isArray(r.allowedCategories) ? r.allowedCategories : [],
        allowedSubCategories: Array.isArray(r.allowedSubCategories) ? r.allowedSubCategories : [],
        allowedFeatures: normalizeFeatureList(r.allowedFeatures),
        maxDevices: r.maxDevices,
        isActive: r.isActive,
      }));
    } catch (err) {
      console.warn("[CloudSQL] ensureDefaultPackages fallback:", (err as Error)?.message || err);
    }
  }

  let fallback = await getKvSetting<CustomerPackageDto[]>(FALLBACK_PACKAGES_KEY, []);
  if (!Array.isArray(fallback)) fallback = [];

  if (!alreadySeeded && fallback.length === 0) {
    fallback = DEFAULT_PACKAGES.map((p, idx) => ({ ...p, id: idx + 1 }));
    await setKvSetting(FALLBACK_PACKAGES_KEY, fallback);
    await setKvSetting(PACKAGES_SEEDED_KV_KEY, true);
  } else if (!alreadySeeded) {
    const existingSlugs = new Set(fallback.map((p) => p.slug));
    const missing = DEFAULT_PACKAGES.filter((p) => !existingSlugs.has(p.slug));
    if (missing.length > 0) {
      fallback = [
        ...fallback,
        ...missing.map((p, idx) => ({ ...p, id: Date.now() + idx })),
      ];
      await setKvSetting(FALLBACK_PACKAGES_KEY, fallback);
    }
    await setKvSetting(PACKAGES_SEEDED_KV_KEY, true);
  }

  return fallback.map((p) => ({
    ...p,
    allowedFeatures: normalizeFeatureList(p.allowedFeatures),
  }));
}

function cleanStringList(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of arr) {
    const s = String(item || "").trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

export async function applyPackageUpdatesToCustomers(
  pkgOrId: number | CustomerPackageDto,
  previousName?: string,
): Promise<number> {
  const packages = await ensureDefaultPackages();
  const pkg =
    typeof pkgOrId === "number"
      ? packages.find((p) => Number(p.id) === Number(pkgOrId))
      : pkgOrId;
  if (!pkg) return 0;

  const matchNames = new Set(
    [pkg.name, previousName]
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .map((x) => x.trim().toLowerCase()),
  );
  if (matchNames.size === 0) return 0;

  const all = await listCustomers();
  const targets = all.filter((c) => matchNames.has(String(c.packageName || "").trim().toLowerCase()));
  let updatedCount = 0;

  for (const c of targets) {
    const isUnlPkg = pkg.durationDays >= 36500;
    const patched = await updateCustomer(c.id, {
      packageName: pkg.name,
      allowedCategories: [...pkg.allowedCategories],
      allowedSubCategories: [...pkg.allowedSubCategories],
      allowedFeatures: [...pkg.allowedFeatures],
      maxDevices: pkg.maxDevices,
      ...(isUnlPkg ? { unlimited: true, status: "active" } : {}),
    });
    if (patched) updatedCount++;
  }

  if (updatedCount > 0) {
    await logAudit({
      action: "package.sync_customers",
      source: "admin",
      level: "success",
      message: `"${pkg.name}" paketi ${updatedCount} müşteriye senkronize edildi.`,
    });
  }
  return updatedCount;
}

export async function savePackage(input: {
  id?: number;
  slug?: string;
  name: string;
  description?: string | null;
  durationDays: number;
  unlimited?: boolean;
  priceLabel: string;
  allowedCategories: string[];
  allowedSubCategories: string[];
  allowedFeatures: string[];
  maxDevices: number;
  isActive?: boolean;
  previousName?: string;
  applyToExistingCustomers?: boolean;
}): Promise<CustomerPackageDto> {
  const cleanName = String(input.name || "").trim().slice(0, 80);
  if (cleanName.length < 2) {
    throw new Error("Paket adı en az 2 karakter olmalıdır.");
  }

  const normalizedSlug = (
    input.slug?.trim() ||
    cleanName
      .toLowerCase()
      .replace(/ğ/g, "g")
      .replace(/ü/g, "u")
      .replace(/ş/g, "s")
      .replace(/ı/g, "i")
      .replace(/ö/g, "o")
      .replace(/ç/g, "c")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") ||
    `paket-${Date.now()}`
  ).slice(0, 64);

  const finalDurationDays = Boolean(input.unlimited)
    ? 36500
    : Math.min(36500, Math.max(1, Number(input.durationDays) || 30));
  const finalMaxDevices = Math.min(50, Math.max(1, Number(input.maxDevices) || 2));
  const finalPriceLabel = String(input.priceLabel || "").trim().slice(0, 60) || (finalDurationDays >= 36500 ? "∞ Sınırsız" : "₺299 / Ay");
  const finalDesc = typeof input.description === "string" && input.description.trim() ? input.description.trim().slice(0, 400) : null;
  const cleanCats = cleanStringList(input.allowedCategories);
  const cleanSubs = cleanStringList(input.allowedSubCategories);
  const normFeatures = normalizeFeatureList(input.allowedFeatures);
  const finalIsActive = input.isActive !== false;

  await setKvSetting(PACKAGES_SEEDED_KV_KEY, true).catch(() => {});

  let savedPkg: CustomerPackageDto | null = null;

  if (isSqlConfigured()) {
    try {
      if (input.id) {
        const [updated] = await db
          .update(customerPackages)
          .set({
            name: cleanName,
            description: finalDesc,
            durationDays: finalDurationDays,
            priceLabel: finalPriceLabel,
            allowedCategories: cleanCats,
            allowedSubCategories: cleanSubs,
            allowedFeatures: normFeatures,
            maxDevices: finalMaxDevices,
            isActive: finalIsActive,
          })
          .where(eq(customerPackages.id, Number(input.id)))
          .returning();
        if (updated) {
          savedPkg = { ...updated, allowedFeatures: normalizeFeatureList(updated.allowedFeatures) } as CustomerPackageDto;
        }
      }
      if (!savedPkg) {
        const [inserted] = await db
          .insert(customerPackages)
          .values({
            slug: normalizedSlug,
            name: cleanName,
            description: finalDesc,
            durationDays: finalDurationDays,
            priceLabel: finalPriceLabel,
            allowedCategories: cleanCats,
            allowedSubCategories: cleanSubs,
            allowedFeatures: normFeatures,
            maxDevices: finalMaxDevices,
            isActive: finalIsActive,
          })
          .onConflictDoUpdate({
            target: customerPackages.slug,
            set: {
              name: cleanName,
              description: finalDesc,
              durationDays: finalDurationDays,
              priceLabel: finalPriceLabel,
              allowedCategories: cleanCats,
              allowedSubCategories: cleanSubs,
              allowedFeatures: normFeatures,
              maxDevices: finalMaxDevices,
              isActive: finalIsActive,
            },
          })
          .returning();
        savedPkg = { ...inserted, allowedFeatures: normalizeFeatureList(inserted.allowedFeatures) } as CustomerPackageDto;
      }
    } catch (err) {
      console.warn("[CloudSQL] savePackage fallback:", (err as Error)?.message || err);
    }
  }

  if (!savedPkg) {
    const list = await ensureDefaultPackages();
    const existingById = input.id ? list.find((p) => Number(p.id) === Number(input.id)) : undefined;
    const finalSlug = existingById?.slug || normalizedSlug;
    const nextItem: CustomerPackageDto = {
      id: existingById?.id || input.id || Date.now(),
      slug: finalSlug,
      name: cleanName,
      description: finalDesc,
      durationDays: finalDurationDays,
      priceLabel: finalPriceLabel,
      allowedCategories: cleanCats,
      allowedSubCategories: cleanSubs,
      allowedFeatures: normFeatures,
      maxDevices: finalMaxDevices,
      isActive: finalIsActive,
    };
    const idx = list.findIndex((p) => (input.id && Number(p.id) === Number(input.id)) || p.slug === finalSlug);
    if (idx >= 0) list[idx] = nextItem;
    else list.push(nextItem);
    await setKvSetting(FALLBACK_PACKAGES_KEY, list);
    savedPkg = nextItem;
  }

  await logAudit({
    action: input.id ? "package.update" : "package.create",
    source: "admin",
    level: "success",
    message: `Paket ${input.id ? "güncellendi" : "oluşturuldu"}: ${savedPkg.name} (${savedPkg.priceLabel})`,
  });

  if (input.applyToExistingCustomers) {
    await applyPackageUpdatesToCustomers(savedPkg, input.previousName).catch(() => 0);
  }

  return savedPkg;
}

export async function deletePackage(id: number): Promise<boolean> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("Geçersiz paket kimliği.");
  }
  await setKvSetting(PACKAGES_SEEDED_KV_KEY, true).catch(() => {});

  let deletedName = "";
  if (isSqlConfigured()) {
    try {
      const deletedRows = await db
        .delete(customerPackages)
        .where(eq(customerPackages.id, id))
        .returning();
      if (deletedRows.length > 0) {
        deletedName = deletedRows[0].name;
      }
    } catch (err) {
      console.warn("[CloudSQL] deletePackage fallback:", (err as Error)?.message || err);
    }
  }

  const list = await ensureDefaultPackages();
  const target = list.find((p) => Number(p.id) === Number(id));
  if (target && !deletedName) deletedName = target.name;
  const next = list.filter((p) => Number(p.id) !== Number(id));
  if (next.length !== list.length) {
    await setKvSetting(FALLBACK_PACKAGES_KEY, next);
  }

  if (deletedName || next.length !== list.length) {
    await logAudit({
      action: "package.delete",
      source: "admin",
      level: "warn",
      message: `Paket silindi: ${deletedName || `ID #${id}`}`,
    });
    return true;
  }
  return Boolean(deletedName);
}

export async function listCustomers(): Promise<CustomerDto[]> {
  if (isSqlConfigured()) {
    try {
      const rows = await withSqlRetry(async () => {
        const result = await db.select().from(customers).orderBy(desc(customers.createdAt));
        const now = Date.now();
        for (const r of result) {
          if (r.status === "active" && new Date(r.expiresAt).getTime() <= now) {
            await db.update(customers).set({ status: "expired" }).where(eq(customers.id, r.id));
            r.status = "expired";
          }
        }
        return result;
      });
      return rows.map(computeCustomerDto);
    } catch (err) {
      if (!isTransientSqlError(err)) {
        console.warn("[CloudSQL] listCustomers fallback:", getSqlErrorMessage(err));
      }
    }
  }

  const list = await getKvSetting<any[]>(FALLBACK_CUSTOMERS_KEY, []);
  return list.map(computeCustomerDto);
}

export async function createCustomer(input: {
  fullName: string;
  username?: string;
  password?: string;
  email?: string;
  phone?: string;
  uid?: string;
  packageName: string;
  durationDays?: number;
  unlimited?: boolean;
  expiresAt?: string;
  allowedCategories: string[];
  allowedSubCategories: string[];
  allowedFeatures: string[];
  maxDevices?: number;
  notes?: string;
}): Promise<CustomerDto> {
  const now = new Date();
  const days = Math.min(36500, Math.max(1, Number(input.durationDays) || 30));
  const isUnlimited = Boolean(input.unlimited) || days >= 36500;
  let expires: Date;
  if (isUnlimited) {
    expires = new Date("2099-12-31T23:59:59.000Z");
  } else if (input.expiresAt) {
    const parsed = new Date(input.expiresAt);
    if (!Number.isFinite(parsed.getTime())) {
      throw new Error("Geçersiz bitiş tarihi formatı.");
    }
    expires = parsed;
  } else {
    expires = new Date(now.getTime() + days * 86400_000);
  }
  const code = generateCustomerCode();
  const cleanUser =
    typeof input.username === "string" && input.username.trim()
      ? input.username.trim().toLowerCase().slice(0, 64)
      : null;
  if (cleanUser && !/^[a-z0-9._-]{3,64}$/.test(cleanUser)) {
    throw new Error("Müşteri kullanıcı adı 3-64 karakter arasında harf, rakam veya . _ - olmalıdır.");
  }
  const cleanPass = typeof input.password === "string" ? input.password.trim() : "";
  if (cleanPass && cleanPass.length < 6) {
    throw new Error("Müşteri şifresi en az 6 karakter olmalıdır.");
  }
  const pwHash = cleanPass ? hashCustomerPassword(cleanPass) : null;
  const normFeatures = normalizeFeatureList(input.allowedFeatures);
  const cleanFullName = String(input.fullName || "").trim().slice(0, 120);
  const cleanEmail = typeof input.email === "string" && input.email.trim() ? input.email.trim().slice(0, 160) : null;
  const cleanPhone = typeof input.phone === "string" && input.phone.trim() ? input.phone.trim().slice(0, 40) : null;
  const cleanNotes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim().slice(0, 500) : null;
  const boundedDevices = Math.min(25, Math.max(1, Number(input.maxDevices) || 2));

  if (isSqlConfigured()) {
    try {
      const [inserted] = await db
        .insert(customers)
        .values({
          uid: input.uid?.trim() || null,
          customerCode: code,
          username: cleanUser,
          passwordHash: pwHash,
          fullName: cleanFullName,
          email: cleanEmail,
          phone: cleanPhone,
          packageName: String(input.packageName || "Standart").trim().slice(0, 80) || "Standart",
          status: expires.getTime() <= now.getTime() ? "expired" : "active",
          startsAt: now,
          expiresAt: expires,
          allowedCategories: Array.isArray(input.allowedCategories) ? input.allowedCategories.map(String) : [],
          allowedSubCategories: Array.isArray(input.allowedSubCategories) ? input.allowedSubCategories.map(String) : [],
          allowedFeatures: normFeatures,
          maxDevices: boundedDevices,
          notes: cleanNotes,
        })
        .returning();
      await logAudit({
        action: "customer.create",
        source: "admin",
        level: "success",
        message: `Yeni müşteri oluşturuldu: ${inserted.fullName} (${maskCustomerCode(inserted.customerCode)} · ${inserted.packageName})`,
      });
      return computeCustomerDto(inserted);
    } catch (err) {
      console.warn("[CloudSQL] createCustomer fallback:", (err as Error)?.message || err);
    }
  }

  const list = await getKvSetting<any[]>(FALLBACK_CUSTOMERS_KEY, []);
  const rec = {
    id: Date.now(),
    uid: input.uid?.trim() || null,
    customerCode: code,
    username: cleanUser,
    passwordHash: pwHash,
    fullName: cleanFullName,
    email: cleanEmail,
    phone: cleanPhone,
    packageName: String(input.packageName || "Standart").trim().slice(0, 80) || "Standart",
    status: expires.getTime() <= now.getTime() ? "expired" : "active",
    startsAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    allowedCategories: Array.isArray(input.allowedCategories) ? input.allowedCategories.map(String) : [],
    allowedSubCategories: Array.isArray(input.allowedSubCategories) ? input.allowedSubCategories.map(String) : [],
    allowedFeatures: normFeatures,
    maxDevices: boundedDevices,
    notes: cleanNotes,
    lastSeenAt: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  list.unshift(rec);
  await setKvSetting(FALLBACK_CUSTOMERS_KEY, list);
  return computeCustomerDto(rec);
}

export async function updateCustomer(
  id: number,
  patch: Partial<{
    fullName: string;
    username: string | null;
    password: string;
    email: string | null;
    phone: string | null;
    packageName: string;
    status: "active" | "suspended" | "expired";
    unlimited: boolean;
    expiresAt: string;
    allowedCategories: string[];
    allowedSubCategories: string[];
    allowedFeatures: string[];
    maxDevices: number;
    notes: string | null;
  }>,
): Promise<CustomerDto | null> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("Geçersiz müşteri kimliği.");
  }
  const resolvedExpiresIso = patch.unlimited
    ? "2099-12-31T23:59:59.000Z"
    : patch.expiresAt;
  if (resolvedExpiresIso !== undefined) {
    const parsedExp = new Date(resolvedExpiresIso);
    if (!Number.isFinite(parsedExp.getTime())) {
      throw new Error("Geçersiz bitiş tarihi formatı.");
    }
  }
  const resolvedStatus = patch.unlimited
    ? "active"
    : patch.status === "active" || patch.status === "suspended" || patch.status === "expired"
      ? patch.status
      : undefined;
  const nextPw = typeof patch.password === "string" ? patch.password.trim() : "";
  if (nextPw && nextPw.length < 6) {
    throw new Error("Müşteri şifresi en az 6 karakter olmalıdır.");
  }

  if (isSqlConfigured()) {
    try {
      const updateSet: Record<string, unknown> = { updatedAt: new Date() };
      if (typeof patch.fullName === "string" && patch.fullName.trim()) {
        updateSet.fullName = patch.fullName.trim().slice(0, 120);
      }
      if (patch.username !== undefined) {
        const cleanU = patch.username ? String(patch.username).trim().toLowerCase().slice(0, 64) : null;
        if (cleanU && !/^[a-z0-9._-]{3,64}$/.test(cleanU)) {
          throw new Error("Müşteri kullanıcı adı geçersiz.");
        }
        updateSet.username = cleanU;
      }
      if (nextPw) updateSet.passwordHash = hashCustomerPassword(nextPw);
      if (patch.email !== undefined) updateSet.email = patch.email ? String(patch.email).trim().slice(0, 160) : null;
      if (patch.phone !== undefined) updateSet.phone = patch.phone ? String(patch.phone).trim().slice(0, 40) : null;
      if (typeof patch.packageName === "string" && patch.packageName.trim()) {
        updateSet.packageName = patch.packageName.trim().slice(0, 80);
      }
      if (resolvedStatus !== undefined) updateSet.status = resolvedStatus;
      if (resolvedExpiresIso !== undefined) updateSet.expiresAt = new Date(resolvedExpiresIso);
      if (Array.isArray(patch.allowedCategories)) updateSet.allowedCategories = patch.allowedCategories.map(String);
      if (Array.isArray(patch.allowedSubCategories)) updateSet.allowedSubCategories = patch.allowedSubCategories.map(String);
      if (Array.isArray(patch.allowedFeatures)) updateSet.allowedFeatures = normalizeFeatureList(patch.allowedFeatures);
      if (patch.maxDevices !== undefined) updateSet.maxDevices = Math.min(25, Math.max(1, Number(patch.maxDevices) || 2));
      if (patch.notes !== undefined) updateSet.notes = patch.notes ? String(patch.notes).trim().slice(0, 500) : null;

      const [updated] = await db.update(customers).set(updateSet).where(eq(customers.id, id)).returning();
      if (updated) {
        if (updated.status !== "active" || new Date(updated.expiresAt).getTime() <= Date.now()) {
          await db.delete(customerSessions).where(eq(customerSessions.customerId, id));
        }
        return computeCustomerDto(updated);
      }
    } catch (err) {
      if ((err as Error)?.message?.includes("geçersiz") || (err as Error)?.message?.includes("Geçersiz") || (err as Error)?.message?.includes("en az")) {
        throw err;
      }
      console.warn("[CloudSQL] updateCustomer fallback:", (err as Error)?.message || err);
    }
  }

  const list = await getKvSetting<any[]>(FALLBACK_CUSTOMERS_KEY, []);
  const idx = list.findIndex((c) => Number(c.id) === Number(id));
  if (idx === -1) return null;
  const cur = { ...list[idx], updatedAt: new Date().toISOString() };
  if (typeof patch.fullName === "string" && patch.fullName.trim()) cur.fullName = patch.fullName.trim().slice(0, 120);
  if (patch.username !== undefined) cur.username = patch.username ? String(patch.username).trim().toLowerCase().slice(0, 64) : null;
  if (patch.email !== undefined) cur.email = patch.email ? String(patch.email).trim().slice(0, 160) : null;
  if (patch.phone !== undefined) cur.phone = patch.phone ? String(patch.phone).trim().slice(0, 40) : null;
  if (typeof patch.packageName === "string" && patch.packageName.trim()) cur.packageName = patch.packageName.trim().slice(0, 80);
  if (Array.isArray(patch.allowedCategories)) cur.allowedCategories = patch.allowedCategories.map(String);
  if (Array.isArray(patch.allowedSubCategories)) cur.allowedSubCategories = patch.allowedSubCategories.map(String);
  if (Array.isArray(patch.allowedFeatures)) cur.allowedFeatures = normalizeFeatureList(patch.allowedFeatures);
  if (patch.maxDevices !== undefined) cur.maxDevices = Math.min(25, Math.max(1, Number(patch.maxDevices) || 2));
  if (patch.notes !== undefined) cur.notes = patch.notes ? String(patch.notes).trim().slice(0, 500) : null;
  if (resolvedExpiresIso !== undefined) cur.expiresAt = resolvedExpiresIso;
  if (resolvedStatus !== undefined) cur.status = resolvedStatus;
  if (nextPw) cur.passwordHash = hashCustomerPassword(nextPw);
  list[idx] = cur;
  await setKvSetting(FALLBACK_CUSTOMERS_KEY, list);
  return computeCustomerDto(cur);
}

export async function extendCustomerSubscription(id: number, days: number): Promise<CustomerDto | null> {
  const all = await listCustomers();
  const target = all.find((c) => c.id === id);
  if (!target) return null;
  if (days >= 36500) {
    return updateCustomer(id, { expiresAt: "2099-12-31T23:59:59.000Z", status: "active" });
  }
  const baseMs = Math.max(Date.now(), new Date(target.expiresAt).getTime());
  const nextExp = new Date(baseMs + days * 86400_000).toISOString();
  return updateCustomer(id, { expiresAt: nextExp, status: "active" });
}

export async function expireCustomerNow(id: number): Promise<CustomerDto | null> {
  const pastIso = new Date(Date.now() - 5000).toISOString();
  const updated = await updateCustomer(id, { expiresAt: pastIso, status: "expired" });
  if (isSqlConfigured()) {
    try {
      await db.delete(customerSessions).where(eq(customerSessions.customerId, id));
    } catch {
      // ignore
    }
  } else {
    const sessions = await getKvSetting<any[]>(FALLBACK_SESSIONS_KEY, []);
    await setKvSetting(
      FALLBACK_SESSIONS_KEY,
      sessions.filter((s) => Number(s.customerId) !== Number(id)),
    );
  }
  await logAudit({
    action: "customer.force_expire",
    source: "admin",
    level: "warn",
    message: `Müşteri yayını anında kesildi ve süresi sıfırlandı (ID: ${id})`,
  });
  return updated;
}

export async function deleteCustomer(id: number): Promise<boolean> {
  if (isSqlConfigured()) {
    try {
      await db.delete(customers).where(eq(customers.id, id));
      return true;
    } catch (err) {
      console.warn("[CloudSQL] deleteCustomer fallback:", (err as Error)?.message || err);
    }
  }
  const list = await getKvSetting<any[]>(FALLBACK_CUSTOMERS_KEY, []);
  const next = list.filter((c) => Number(c.id) !== Number(id));
  await setKvSetting(FALLBACK_CUSTOMERS_KEY, next);
  return next.length < list.length;
}

export async function sweepExpiredCustomers(): Promise<number> {
  let expiredCount = 0;
  const now = new Date();
  if (isSqlConfigured()) {
    try {
      return await withSqlRetry(async () => {
        const activeDue = await db
          .select({ id: customers.id })
          .from(customers)
          .where(and(eq(customers.status, "active"), lt(customers.expiresAt, now)));
        if (activeDue.length > 0) {
          const ids = activeDue.map((c) => c.id);
          await db.update(customers).set({ status: "expired", updatedAt: now }).where(inArray(customers.id, ids));
          await db.delete(customerSessions).where(inArray(customerSessions.customerId, ids));
        }
        return activeDue.length;
      });
    } catch (err) {
      if (!isTransientSqlError(err)) {
        console.warn("[CloudSQL] sweepExpiredCustomers warning:", getSqlErrorMessage(err));
      }
    }
  }

  const list = await getKvSetting<any[]>(FALLBACK_CUSTOMERS_KEY, []);
  let changed = false;
  for (const c of list) {
    if (c.status === "active" && new Date(c.expiresAt).getTime() <= now.getTime()) {
      c.status = "expired";
      c.updatedAt = now.toISOString();
      changed = true;
      expiredCount++;
    }
  }
  if (changed) await setKvSetting(FALLBACK_CUSTOMERS_KEY, list);
  return expiredCount;
}

export async function loginCustomer(input: {
  code?: string;
  username?: string;
  password?: string;
  firebaseUid?: string;
  firebaseEmail?: string;
  deviceLabel?: string;
  ipAddress?: string;
}): Promise<
  | { ok: true; token: string; customer: CustomerDto }
  | { ok: false; expired?: boolean; suspended?: boolean; status: number; error: string }
> {
  let rawRecord: any = null;
  const code = String(input.code || "").trim().toUpperCase();
  const username = String(input.username || "").trim().toLowerCase();
  const password = String(input.password || "");
  const uid = String(input.firebaseUid || "").trim();
  const cleanEmail = String(input.firebaseEmail || "").trim().toLowerCase();

  if (isSqlConfigured()) {
    try {
      if (code) {
        const rows = await db.select().from(customers).where(eq(customers.customerCode, code)).limit(1);
        rawRecord = rows[0] || null;
      } else if (username) {
        const rows = await db.select().from(customers).where(eq(customers.username, username)).limit(1);
        rawRecord = rows[0] || null;
      } else if (uid) {
        const rows = await db.select().from(customers).where(eq(customers.uid, uid)).limit(1);
        rawRecord = rows[0] || null;
        if (!rawRecord && cleanEmail) {
          const byMail = await db.select().from(customers).where(ilike(customers.email, cleanEmail)).limit(1);
          rawRecord = byMail[0] || null;
        }
      }
    } catch (err) {
      console.warn("[CloudSQL] loginCustomer query fallback:", (err as Error)?.message || err);
    }
  }

  if (!rawRecord) {
    const list = await getKvSetting<any[]>(FALLBACK_CUSTOMERS_KEY, []);
    if (code) rawRecord = list.find((c) => String(c.customerCode).toUpperCase() === code) || null;
    else if (username) rawRecord = list.find((c) => String(c.username || "").toLowerCase() === username) || null;
    else if (uid) {
      rawRecord =
        list.find(
          (c) =>
            (c.uid && c.uid === uid) ||
            (cleanEmail && c.email && String(c.email).trim().toLowerCase() === cleanEmail),
        ) || null;
    }
  }

  if (!rawRecord) {
    return {
      ok: false,
      status: 401,
      error: "Müşteri kodu veya kullanıcı bilgileri bulunamadı.",
    };
  }

  // Verify password when logging in with username + password
  if (!code && username) {
    if (!rawRecord.passwordHash || !verifyCustomerPassword(password, rawRecord.passwordHash)) {
      return { ok: false, status: 401, error: "Müşteri şifresi hatalı." };
    }
  }

  const dto = computeCustomerDto(rawRecord);
  if (dto.status === "suspended") {
    return {
      ok: false,
      suspended: true,
      status: 403,
      error: "Üyeliğiniz askıya alınmıştır. Lütfen destek ile iletişime geçin.",
    };
  }

  if (dto.isExpiredNow) {
    await expireCustomerNow(dto.id);
    return {
      ok: false,
      expired: true,
      status: 403,
      error: "Üyelik süreniz doldu. Yeni üyelik alın.",
    };
  }

  return issueSessionForDto(dto, input.deviceLabel, input.ipAddress);
}

async function issueSessionForDto(
  dto: CustomerDto,
  deviceLabel?: string,
  ipAddress?: string,
): Promise<{ ok: true; token: string; customer: CustomerDto }> {
  const plainToken = `nxc_${crypto.randomBytes(24).toString("hex")}`;
  const tokenHash = sha256(plainToken);
  const expDate = new Date(dto.expiresAt);

  if (isSqlConfigured()) {
    try {
      const existingSessions = await db
        .select()
        .from(customerSessions)
        .where(eq(customerSessions.customerId, dto.id));
      if (existingSessions.length >= dto.maxDevices) {
        const sorted = [...existingSessions].sort(
          (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime(),
        );
        const toDrop = sorted.slice(0, existingSessions.length - dto.maxDevices + 1);
        for (const s of toDrop) {
          await db.delete(customerSessions).where(eq(customerSessions.id, s.id));
        }
      }
      await db.insert(customerSessions).values({
        customerId: dto.id,
        tokenHash,
        deviceLabel: deviceLabel || "Web / Smart TV",
        ipAddress: ipAddress || null,
        expiresAt: expDate,
      });
      await db.update(customers).set({ lastSeenAt: new Date() }).where(eq(customers.id, dto.id));
    } catch (err) {
      console.warn("[CloudSQL] session insert fallback:", (err as Error)?.message || err);
    }
  } else {
    const sessions = await getKvSetting<any[]>(FALLBACK_SESSIONS_KEY, []);
    const sameCust = sessions.filter((s) => Number(s.customerId) === dto.id);
    const trimmed =
      sameCust.length >= dto.maxDevices
        ? sessions.filter((s) => Number(s.customerId) !== dto.id).concat(sameCust.slice(-(dto.maxDevices - 1)))
        : sessions;
    trimmed.push({
      id: Date.now(),
      customerId: dto.id,
      tokenHash,
      deviceLabel: deviceLabel || "Web / Smart TV",
      expiresAt: expDate.toISOString(),
      createdAt: new Date().toISOString(),
    });
    await setKvSetting(FALLBACK_SESSIONS_KEY, trimmed);
  }

  return { ok: true, token: plainToken, customer: dto };
}

export async function issueCustomerSessionById(
  id: number,
  deviceLabel?: string,
  ipAddress?: string,
): Promise<
  | { ok: true; token: string; customer: CustomerDto }
  | { ok: false; status: number; error: string }
> {
  const all = await listCustomers();
  const dto = all.find((c) => Number(c.id) === Number(id));
  if (!dto) {
    return { ok: false, status: 404, error: "Müşteri hesabı bulunamadı." };
  }
  if (dto.status === "suspended") {
    return { ok: false, status: 403, error: "Askıdaki hesapla test oturumu açılamaz." };
  }
  if (dto.isExpiredNow) {
    return { ok: false, status: 403, error: "Süresi dolmuş hesapla giriş açılamaz; önce süreyi uzatın." };
  }
  return issueSessionForDto(dto, deviceLabel || "Yönetici Test Oturumu", ipAddress);
}

export async function ensureOwnerUnlimitedCustomer(
  ownerEmail = "tolgahanmeydan85@gmail.com",
): Promise<CustomerDto | null> {
  const targetEmail = ownerEmail.trim().toLowerCase();
  if (!targetEmail) return null;
  const existing = await listCustomers();
  const match = existing.find(
    (c) => (c.email && c.email.trim().toLowerCase() === targetEmail) || c.notes === "OWNER_VIP_SEED",
  );
  if (match) {
    return match;
  }
  return createCustomer({
    fullName: "Tolgahan Meydan (Sahip)",
    email: targetEmail,
    packageName: "TG NexoRA TV ∞ Sınırsız VIP",
    durationDays: 36500,
    unlimited: true,
    maxDevices: 10,
    allowedCategories: [...ALL_CUSTOMER_CATEGORIES],
    allowedSubCategories: [...ALL_CUSTOMER_SUBCATEGORIES],
    allowedFeatures: ALL_CUSTOMER_FEATURES.map((f) => f.id),
    notes: "OWNER_VIP_SEED",
  });
}

export async function verifyCustomerToken(token: string | null | undefined): Promise<{
  valid: boolean;
  expired: boolean;
  suspended: boolean;
  reason?: string;
  customer?: CustomerDto;
}> {
  if (!token || !token.trim()) {
    return { valid: false, expired: false, suspended: false };
  }
  const hash = sha256(token.trim());
  let rawCustomer: any = null;

  if (isSqlConfigured()) {
    try {
      const outcome = await withSqlRetry(async () => {
        const sessRows = await db
          .select()
          .from(customerSessions)
          .where(eq(customerSessions.tokenHash, hash))
          .limit(1);
        const sess = sessRows[0];
        if (!sess) {
          return {
            valid: false,
            expired: true,
            suspended: false,
            reason: "Oturumunuz sonlandırıldı veya üyelik süreniz doldu. Yeni üyelik alın.",
          };
        }
        const custRows = await db.select().from(customers).where(eq(customers.id, sess.customerId)).limit(1);
        const custRow = custRows[0] || null;
        if (!custRow) {
          return { valid: false, expired: true, suspended: false, reason: "Üyelik kaydı bulunamadı." };
        }

        const dto = computeCustomerDto(custRow);
        if (dto.status === "suspended") {
          return {
            valid: false,
            expired: false,
            suspended: true,
            reason: "Üyeliğiniz askıya alınmıştır.",
            customer: dto,
          };
        }
        if (dto.isExpiredNow) {
          await db.update(customers).set({ status: "expired" }).where(eq(customers.id, dto.id));
          await db.delete(customerSessions).where(eq(customerSessions.customerId, dto.id));
          return {
            valid: false,
            expired: true,
            suspended: false,
            reason: "Üyelik süreniz doldu. Yeni üyelik alın.",
            customer: dto,
          };
        }

        // Update heartbeat timestamp max once per minute
        const lastSeenMs = dto.lastSeenAt ? new Date(dto.lastSeenAt).getTime() : 0;
        if (Date.now() - lastSeenMs > 60_000) {
          db.update(customers).set({ lastSeenAt: new Date() }).where(eq(customers.id, dto.id)).catch(() => {});
        }
        return { valid: true, expired: false, suspended: false, customer: dto };
      });
      return outcome;
    } catch (err) {
      if (!isTransientSqlError(err)) {
        console.warn("[CloudSQL] verifyCustomerToken fallback:", getSqlErrorMessage(err));
      }
    }
  }

  const sessions = await getKvSetting<any[]>(FALLBACK_SESSIONS_KEY, []);
  const sess = sessions.find((s) => s.tokenHash === hash);
  if (!sess) {
    return { valid: false, expired: true, suspended: false, reason: "Üyelik süreniz doldu veya oturum sonlandırıldı." };
  }
  const list = await getKvSetting<any[]>(FALLBACK_CUSTOMERS_KEY, []);
  rawCustomer = list.find((c) => Number(c.id) === Number(sess.customerId));
  if (!rawCustomer) {
    return { valid: false, expired: true, suspended: false, reason: "Müşteri kaydı bulunamadı." };
  }
  const dto = computeCustomerDto(rawCustomer);
  if (dto.status === "suspended") {
    return { valid: false, expired: false, suspended: true, reason: "Üyeliğiniz askıya alınmıştır.", customer: dto };
  }
  if (dto.isExpiredNow) {
    return { valid: false, expired: true, suspended: false, reason: "Üyelik süreniz doldu. Yeni üyelik alın.", customer: dto };
  }
  return { valid: true, expired: false, suspended: false, customer: dto };
}

export async function logoutCustomerToken(token: string | null | undefined): Promise<void> {
  if (!token) return;
  const hash = sha256(token.trim());
  if (isSqlConfigured()) {
    try {
      await db.delete(customerSessions).where(eq(customerSessions.tokenHash, hash));
      return;
    } catch {
      // ignore
    }
  }
  const sessions = await getKvSetting<any[]>(FALLBACK_SESSIONS_KEY, []);
  await setKvSetting(
    FALLBACK_SESSIONS_KEY,
    sessions.filter((s) => s.tokenHash !== hash),
  );
}

export function isFeatureAllowedForCustomer(
  customer: CustomerDto | null | undefined,
  featureId: string,
): boolean {
  if (!customer) return true;
  if (customer.status !== "active" || customer.isExpiredNow) return false;
  if (isUnlimitedCustomerDto(customer)) return true;

  const target = normalizeFeatureId(featureId);
  const features = normalizeFeatureList(customer.allowedFeatures);
  const cats = (customer.allowedCategories || []).map((c) => String(c).trim()).filter(Boolean);

  if (target === "live-tv") return cats.includes("Live TV") && features.includes("live-tv");
  if (target === "movies") return cats.includes("Movies") && features.includes("movies");
  if (target === "series") return cats.includes("Series") && features.includes("series");
  if (target === "radio") return cats.includes("Radio") && features.includes("radio");
  if (target === "tv-programs") {
    return (
      cats.includes("TV Programs") &&
      (features.includes("tv-programs") ||
        features.includes("live-tv") ||
        features.includes("movies") ||
        features.includes("series"))
    );
  }
  return features.includes(target);
}

export function isCategoryAllowedForCustomer(
  customer: CustomerDto | null | undefined,
  category: string,
): boolean {
  if (!customer) return true;
  if (customer.status !== "active" || customer.isExpiredNow) return false;
  if (isUnlimitedCustomerDto(customer)) return true;

  const cat = String(category || "").trim();
  if (!cat) return false;
  const cats = (customer.allowedCategories || []).map((c) => String(c).trim()).filter(Boolean);
  if (!cats.includes(cat)) return false;

  if (cat === "Live TV") return isFeatureAllowedForCustomer(customer, "live-tv");
  if (cat === "Movies") return isFeatureAllowedForCustomer(customer, "movies");
  if (cat === "Series") return isFeatureAllowedForCustomer(customer, "series");
  if (cat === "Radio") return isFeatureAllowedForCustomer(customer, "radio");
  if (cat === "TV Programs") return isFeatureAllowedForCustomer(customer, "tv-programs");
  return true;
}

export function isStreamAllowedForCustomer(stream: any, customer: CustomerDto): boolean {
  if (!customer || customer.status !== "active" || customer.isExpiredNow) return false;
  if (isUnlimitedCustomerDto(customer)) return true;

  const streamCat = String(stream?.category || "Live TV").trim();
  if (!isCategoryAllowedForCustomer(customer, streamCat)) {
    return false;
  }

  const features = normalizeFeatureList(customer.allowedFeatures);
  const rawSub = String(stream?.sub_category ?? stream?.subCategory ?? "").trim();
  const rawGrp = String(stream?.channel_group ?? stream?.channelGroup ?? "").trim();
  const rawCountry = String(stream?.country ?? "").trim().toLowerCase();
  const isForeignFlag = Boolean(stream?.is_foreign ?? stream?.isForeign);
  const isTurkishCountry = !rawCountry || rawCountry === "türkiye" || rawCountry === "turkey" || rawCountry === "tr";
  const isForeignStream = isForeignFlag || !isTurkishCountry || /^yabanc[ıi]/i.test(rawSub);

  if (isForeignStream && !features.includes("foreign-channels")) {
    return false;
  }

  const subs = (customer.allowedSubCategories || []).map((s) => String(s).trim()).filter(Boolean);
  const isVipInfra = /digit[üu]rk|d-?smart/i.test(`${rawSub} ${rawGrp}`);
  if (isVipInfra && !features.includes("sports-vip") && !subCategoryMatches(rawSub, subs)) {
    return false;
  }

  if (streamCat === "Live TV" && subs.length > 0 && !subs.includes("Tümü")) {
    if (!rawSub) return false;
    if (!subCategoryMatches(rawSub, subs)) {
      return false;
    }
  }

  return true;
}

