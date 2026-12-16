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

export function detectRuntimePlatform(): RuntimePlatformInfo {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return { id: "web", label: "Web App", isTV: false, isDesktop: true, isMobile: false };
  }
  const ua = navigator.userAgent || "";
  const w = window as unknown as { tizen?: unknown; webOS?: unknown; electronAPI?: unknown };

  if (w.tizen || /Tizen|SMART-TV/i.test(ua)) {
    return { id: "tizen", label: "Samsung TizenOS", isTV: true, isDesktop: false, isMobile: false };
  }
  if (w.webOS || /Web0S|WebOS|NetCast/i.test(ua)) {
    return { id: "webos", label: "LG webOS", isTV: true, isDesktop: false, isMobile: false };
  }
  if (/AndroidTV|GoogleTV|BRAVIA|Aftb|AFT[A-Z0-9]|Mi ?Box|MiTV|Nvidia Shield|Fire ?TV|Hisense|TCL/i.test(ua)) {
    return { id: "android-tv", label: "Android TV / OTT", isTV: true, isDesktop: false, isMobile: false };
  }
  if (/SmartTV|HbbTV|Viera|PhilipsTV|CrKey/i.test(ua)) {
    return { id: "ott", label: "Smart TV / OTT", isTV: true, isDesktop: false, isMobile: false };
  }
  if (/Android/i.test(ua)) {
    const isCoarse = window.matchMedia?.("(pointer: coarse)").matches;
    if (!isCoarse && window.innerWidth > window.innerHeight && window.innerWidth >= 540) {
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
