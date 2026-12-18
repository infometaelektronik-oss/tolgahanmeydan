const LEGACY_CUSTOMER_TOKEN_KEY = "tg_nexora_customer_token";
let inMemoryCustomerToken: string | null = null;

export type CustomerEntitlement = {
  id: number;
  customerCode: string;
  username?: string | null;
  fullName: string;
  email?: string | null;
  packageName: string;
  status: "active" | "suspended" | "expired";
  startsAt: string;
  expiresAt: string;
  allowedCategories: string[];
  allowedSubCategories: string[];
  allowedFeatures: string[];
  maxDevices: number;
  remainingMs: number;
  isExpiredNow: boolean;
  isUnlimited?: boolean;
};

export type CustomerGateState = {
  gateEnabled: boolean;
  authenticated: boolean;
  expired: boolean;
  suspended: boolean;
  networkError?: boolean;
  reason?: string;
  contactMessage?: string;
  renewalUrl?: string;
  renewalPhone?: string;
  customer: CustomerEntitlement | null;
};

const SERVER_URL_STORAGE_KEY = "tg_nexora_server_url";

export function getConfiguredServerUrl(): string {
  if (typeof window === "undefined") return "";
  try {
    const desktop = (window as unknown as { tgDesktop?: { serverUrl?: string } }).tgDesktop;
    const fromDesktop = typeof desktop?.serverUrl === "string" ? desktop.serverUrl.trim() : "";
    if (fromDesktop && /^https:\/\//i.test(fromDesktop)) {
      return fromDesktop.replace(/\/+$/, "");
    }
    const fromEnv = String(import.meta.env.VITE_SERVER_URL || "").trim();
    if (fromEnv && /^https:\/\//i.test(fromEnv)) {
      return fromEnv.replace(/\/+$/, "");
    }
    const fromStorage = String(window.localStorage.getItem(SERVER_URL_STORAGE_KEY) || "").trim();
    if (fromStorage && /^https:\/\//i.test(fromStorage)) {
      return fromStorage.replace(/\/+$/, "");
    }
  } catch {
    // ignore storage/bridge access errors
  }
  return "";
}

export function resolveApiUrl(input: RequestInfo | URL): RequestInfo | URL {
  if (typeof input !== "string" || !input.startsWith("/")) {
    return input;
  }
  if (typeof window !== "undefined" && window.location.protocol !== "http:" && window.location.protocol !== "https:") {
    const base = getConfiguredServerUrl();
    if (base) {
      return `${base}${input}`;
    }
  }
  return input;
}

function clearLegacyStoredToken(): void {
  try {
    if (typeof window !== "undefined") {
      localStorage.removeItem(LEGACY_CUSTOMER_TOKEN_KEY);
    }
  } catch {
    // ignore storage access errors
  }
}

export function getCustomerToken(): string | null {
  clearLegacyStoredToken();
  return inMemoryCustomerToken;
}

export function notifyCustomerSessionChanged(): void {
  clearLegacyStoredToken();
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("tg-customer-session-changed"));
    }
  } catch {
    // ignore
  }
}

export function setCustomerToken(token: string | null): void {
  inMemoryCustomerToken = token && token.trim() ? token.trim() : null;
  notifyCustomerSessionChanged();
}

export function subscribeCustomerSession(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("tg-customer-session-changed", cb);
  return () => window.removeEventListener("tg-customer-session-changed", cb);
}

export async function customerFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = getCustomerToken();
  const headers = new Headers(init.headers || {});
  headers.set("X-Requested-With", "XMLHttpRequest");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
    headers.set("x-customer-token", token);
  }
  return fetch(resolveApiUrl(input), { ...init, credentials: "include", headers });
}

export async function fetchCustomerStatus(): Promise<CustomerGateState> {
  if (
    typeof window !== "undefined" &&
    window.location.protocol !== "http:" &&
    window.location.protocol !== "https:" &&
    !getConfiguredServerUrl()
  ) {
    return {
      gateEnabled: true,
      authenticated: false,
      expired: false,
      suspended: false,
      networkError: true,
      reason: "Uygulama yerel çevrimdışı paketten açıldı ve henüz canlı yayın sunucusuna bağlı değil.",
      customer: null,
    };
  }
  try {
    const res = await customerFetch("/api/customer/me", { cache: "no-store" });
    if (!res.ok) {
      return {
        gateEnabled: true,
        authenticated: false,
        expired: false,
        suspended: false,
        customer: null,
      };
    }
    return (await res.json()) as CustomerGateState;
  } catch {
    return {
      gateEnabled: true,
      authenticated: false,
      expired: false,
      suspended: false,
      networkError: true,
      reason: "Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edip yeniden deneyin.",
      customer: null,
    };
  }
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

export function isUnlimitedCustomerClient(customer: CustomerEntitlement | null | undefined): boolean {
  if (!customer) return false;
  if (customer.isUnlimited) return true;
  if (!customer.expiresAt) return false;
  const d = new Date(customer.expiresAt);
  return Number.isFinite(d.getTime()) && d.getUTCFullYear() >= 2050;
}

export function normalizeCustomerFeatures(customer: CustomerEntitlement | null | undefined): string[] {
  if (!customer || !Array.isArray(customer.allowedFeatures)) return [];
  const seen = new Set<string>();
  for (const f of customer.allowedFeatures) {
    const n = normalizeFeatureId(String(f || ""));
    if (n) seen.add(n);
  }
  return Array.from(seen);
}

export function hasCustomerFeature(
  customer: CustomerEntitlement | null | undefined,
  featureId: string,
): boolean {
  if (!customer) return true;
  if (customer.status !== "active" || customer.isExpiredNow) return false;
  if (isUnlimitedCustomerClient(customer)) return true;

  const target = normalizeFeatureId(featureId);
  const features = normalizeCustomerFeatures(customer);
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

export function isCustomerCategoryAllowed(
  customer: CustomerEntitlement | null | undefined,
  category: string,
): boolean {
  if (!customer) return true;
  if (customer.status !== "active" || customer.isExpiredNow) return false;
  if (isUnlimitedCustomerClient(customer)) return true;

  const cat = String(category || "").trim();
  if (!cat) return false;
  const cats = (customer.allowedCategories || []).map((c) => String(c).trim()).filter(Boolean);
  if (!cats.includes(cat)) return false;

  if (cat === "Live TV") return hasCustomerFeature(customer, "live-tv");
  if (cat === "Movies") return hasCustomerFeature(customer, "movies");
  if (cat === "Series") return hasCustomerFeature(customer, "series");
  if (cat === "Radio") return hasCustomerFeature(customer, "radio");
  if (cat === "TV Programs") return hasCustomerFeature(customer, "tv-programs");
  return true;
}

export function isCustomerNavAllowed(
  customer: CustomerEntitlement | null | undefined,
  navIndex: number,
): boolean {
  if (!customer) return true;
  if (customer.status !== "active" || customer.isExpiredNow) {
    return navIndex === 0 || navIndex === 9;
  }
  if (isUnlimitedCustomerClient(customer)) return true;

  switch (navIndex) {
    case 0: // Ana Sayfa
    case 8: // Ara
    case 9: // Ayarlar
      return true;
    case 1: // Canlı TV
      return isCustomerCategoryAllowed(customer, "Live TV");
    case 2: // Radyo
      return isCustomerCategoryAllowed(customer, "Radio");
    case 3: // Yayın Akışı (EPG)
      return hasCustomerFeature(customer, "epg");
    case 4: // Diziler
      return isCustomerCategoryAllowed(customer, "Series");
    case 5: // Filmler
      return isCustomerCategoryAllowed(customer, "Movies");
    case 6: // TV Programları
      return isCustomerCategoryAllowed(customer, "TV Programs");
    case 7: // TG TV
      return hasCustomerFeature(customer, "tgtv");
    case 10: // Belgesel
    case 11: // Eğitim
      return isCustomerCategoryAllowed(customer, "Live TV") || isCustomerCategoryAllowed(customer, "Movies");
    default:
      return false;
  }
}

export function subCategoryMatchesClient(streamSubRaw: unknown, allowedSubs: string[]): boolean {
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

export function isCustomerSubCategoryAllowed(
  customer: CustomerEntitlement | null | undefined,
  subCategory: string,
): boolean {
  if (!customer) return true;
  if (subCategory === "Tümü") return true;
  if (isUnlimitedCustomerClient(customer)) return true;
  const subs = (customer.allowedSubCategories || []).map((s) => String(s).trim()).filter(Boolean);
  if (subs.length === 0) return true;
  return subCategoryMatchesClient(subCategory, subs);
}

export function filterStreamsForCustomerClient<T extends Record<string, any>>(
  streams: T[],
  customer: CustomerEntitlement | null | undefined,
): T[] {
  if (!customer) return streams;
  if (customer.status !== "active" || customer.isExpiredNow) return [];
  if (isUnlimitedCustomerClient(customer)) return streams;

  const features = normalizeCustomerFeatures(customer);
  const subs = (customer.allowedSubCategories || []).map((s) => String(s).trim()).filter(Boolean);

  return streams.filter((s) => {
    const cat = String(s.category || "Live TV").trim();
    if (!isCustomerCategoryAllowed(customer, cat)) return false;

    const rawSub = String(s.subCategory ?? s.sub_category ?? "").trim();
    const rawGrp = String(s.channelGroup ?? s.channel_group ?? "").trim();
    const rawCountry = String(s.country ?? "").trim().toLowerCase();
    const isForeignFlag = Boolean(s.isForeign ?? s.is_foreign);
    const isTurkishCountry = !rawCountry || rawCountry === "türkiye" || rawCountry === "turkey" || rawCountry === "tr";
    const isForeignStream = isForeignFlag || !isTurkishCountry || /^yabanc[ıi]/i.test(rawSub);

    if (isForeignStream && !features.includes("foreign-channels")) return false;

    const isVipInfra = /digit[üu]rk|d-?smart/i.test(`${rawSub} ${rawGrp}`);
    if (isVipInfra && !features.includes("sports-vip") && !subCategoryMatchesClient(rawSub, subs)) {
      return false;
    }

    if (cat === "Live TV" && subs.length > 0 && !subs.includes("Tümü")) {
      if (!rawSub) return false;
      if (!subCategoryMatchesClient(rawSub, subs)) return false;
    }

    return true;
  });
}

