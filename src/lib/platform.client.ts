export type RuntimePlatformId =
  | "tizen"
  | "webos"
  | "android-tv"
  | "ott"
  | "android"
  | "ios"
  | "windows"
  | "macos"
  | "linux"
  | "web";

export type RuntimePlatformInfo = {
  id: RuntimePlatformId;
  label: string;
  isTV: boolean;
  isDesktop: boolean;
  isMobile: boolean;
};

export type RuntimePlatformEnv = {
  userAgent?: string;
  hasTizen?: boolean;
  hasWebOS?: boolean;
  capacitorPlatform?: string | null;
  capacitorIsNative?: boolean;
  isCoarsePointer?: boolean;
  width?: number;
  height?: number;
};

function readCapacitorInfo(w: Record<string, unknown>): { platform: string | null; isNative: boolean } {
  const cap = w.Capacitor as
    | {
        getPlatform?: () => string;
        isNativePlatform?: () => boolean;
        platform?: string;
      }
    | undefined;
  if (!cap) return { platform: null, isNative: false };
  let platform: string | null = null;
  let isNative = false;
  try {
    if (typeof cap.getPlatform === "function") {
      platform = String(cap.getPlatform() || "").toLowerCase() || null;
    } else if (typeof cap.platform === "string") {
      platform = cap.platform.toLowerCase() || null;
    }
    if (typeof cap.isNativePlatform === "function") {
      isNative = Boolean(cap.isNativePlatform());
    }
  } catch {
    // ignore bridge read errors
  }
  return { platform, isNative };
}

export function isAndroidApkFromEnv(env: RuntimePlatformEnv): boolean {
  const ua = env.userAgent || "";
  if (env.hasTizen || env.hasWebOS || /Tizen|SMART-TV|Web0S|WebOS|NetCast/i.test(ua)) {
    return false;
  }
  const capPlat = (env.capacitorPlatform || "").toLowerCase();
  if (capPlat === "android") {
    return true;
  }
  if (env.capacitorIsNative && /Android/i.test(ua)) {
    return true;
  }
  // Android WebView (APK wrapper) exposes "; wv)" or "Version/x.y ... Chrome/"
  if (/Android/i.test(ua) && (/;\s*wv\)/i.test(ua) || /\bVersion\/\d+\.\d+/i.test(ua))) {
    return true;
  }
  return false;
}

export function isAndroidApkRuntime(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  const cap = readCapacitorInfo(w);
  return isAndroidApkFromEnv({
    userAgent: navigator.userAgent || "",
    hasTizen: Boolean(w.tizen),
    hasWebOS: Boolean(w.webOS),
    capacitorPlatform: cap.platform,
    capacitorIsNative: cap.isNative,
  });
}

export function detectRuntimePlatformFromEnv(env: RuntimePlatformEnv): RuntimePlatformInfo {
  const ua = env.userAgent || "";
  const isCoarse = Boolean(env.isCoarsePointer);
  const width = Number(env.width || 0);
  const height = Number(env.height || 0);

  if (env.hasTizen || /Tizen|SMART-TV/i.test(ua)) {
    return { id: "tizen", label: "Samsung TizenOS", isTV: true, isDesktop: false, isMobile: false };
  }
  if (env.hasWebOS || /Web0S|WebOS|NetCast/i.test(ua)) {
    return { id: "webos", label: "LG webOS", isTV: true, isDesktop: false, isMobile: false };
  }
  if (/AndroidTV|GoogleTV|BRAVIA|Aftb|AFT[A-Z0-9]|Mi ?Box|MiTV|Nvidia Shield|Fire ?TV|Hisense|TCL/i.test(ua)) {
    return { id: "android-tv", label: "Android TV / OTT", isTV: true, isDesktop: false, isMobile: false };
  }
  if (/SmartTV|HbbTV|Viera|PhilipsTV|CrKey/i.test(ua)) {
    return { id: "ott", label: "Smart TV / OTT", isTV: true, isDesktop: false, isMobile: false };
  }
  if ((env.capacitorPlatform || "").toLowerCase() === "android") {
    if (!isCoarse && width > height && width >= 540) {
      return { id: "android-tv", label: "Android TV Box", isTV: true, isDesktop: false, isMobile: false };
    }
    return { id: "android", label: "Android", isTV: false, isDesktop: false, isMobile: true };
  }
  if (/Android/i.test(ua)) {
    if (!isCoarse && width > height && width >= 540) {
      return { id: "android-tv", label: "Android TV Box", isTV: true, isDesktop: false, isMobile: false };
    }
    return { id: "android", label: "Android", isTV: false, isDesktop: false, isMobile: true };
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return { id: "ios", label: "iOS / iPadOS", isTV: false, isDesktop: false, isMobile: true };
  }
  if (/Windows/i.test(ua)) {
    return { id: "windows", label: "Windows", isTV: false, isDesktop: true, isMobile: false };
  }
  if (/Macintosh|Mac OS X/i.test(ua)) {
    return { id: "macos", label: "macOS", isTV: false, isDesktop: true, isMobile: false };
  }
  if (/Linux/i.test(ua)) {
    return { id: "linux", label: "Linux", isTV: false, isDesktop: true, isMobile: false };
  }
  return { id: "web", label: "Web App", isTV: false, isDesktop: true, isMobile: false };
}

export function detectRuntimePlatform(): RuntimePlatformInfo {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return { id: "web", label: "Web App", isTV: false, isDesktop: true, isMobile: false };
  }
  const w = window as unknown as Record<string, unknown>;
  const cap = readCapacitorInfo(w);
  return detectRuntimePlatformFromEnv({
    userAgent: navigator.userAgent || "",
    hasTizen: Boolean(w.tizen),
    hasWebOS: Boolean(w.webOS),
    capacitorPlatform: cap.platform,
    capacitorIsNative: cap.isNative,
    isCoarsePointer: window.matchMedia?.("(pointer: coarse)").matches,
    width: window.innerWidth,
    height: window.innerHeight,
  });
}
