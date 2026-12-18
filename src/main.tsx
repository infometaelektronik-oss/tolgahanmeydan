import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App.tsx";
import "./styles.css";

if (typeof window !== "undefined") {
  const clearWatchdog = (window as unknown as { __TG_CLEAR_BOOT_WATCHDOG__?: () => void })
    .__TG_CLEAR_BOOT_WATCHDOG__;
  if (typeof clearWatchdog === "function") {
    clearWatchdog();
  }
}

if (typeof window !== "undefined" && "serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
  const isDevHost = import.meta.env.DEV || window.location.hostname.startsWith("ais-dev-");
  if (isDevHost) {
    // Ensure preview/dev environments never serve stale cached SPA bundles or routes from old SW
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const reg of regs) {
          reg.unregister().catch(() => {});
        }
      })
      .catch(() => {});
  } else {
    try {
      registerSW({ immediate: true });
    } catch {
      // ignore in WebViews without SW support
    }
  }
}

createRoot(document.getElementById("root")!).render(<App />);
