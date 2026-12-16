const { app, BrowserWindow, session, shell, globalShortcut } = require("electron");
const path = require("path");
const fs = require("fs");

// Hardware acceleration & smooth 4K/60fps streaming flags for Windows / macOS / Linux
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-zero-copy");
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

function resolveSafeServerUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

const APP_URL = resolveSafeServerUrl(process.env.TG_NEXORA_SERVER_URL);
const ALLOWED_ORIGIN = APP_URL ? new URL(APP_URL).origin : "https://tgnexora.tv";

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: "#050508",
    title: "TG NexoRA TV — Otonom Yayın Platformu",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "web-dist", "pwa-512x512.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") {
        shell.openExternal(parsed.toString());
      }
    } catch {}
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      const isLocalFile = parsed.protocol === "file:";
      const isAllowedHttps = parsed.protocol === "https:" && parsed.origin === ALLOWED_ORIGIN;
      if (!isLocalFile && !isAllowedHttps) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  const localIndex = path.join(__dirname, "web-dist", "index.html");
  if (APP_URL) {
    win.loadURL(APP_URL);
  } else if (fs.existsSync(localIndex)) {
    win.loadFile(localIndex);
  } else {
    win.loadURL("https://tgnexora.tv");
  }

  return win;
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  const win = createMainWindow();
  globalShortcut.register("F11", () => {
    if (win && !win.isDestroyed()) {
      win.setFullScreen(!win.isFullScreen());
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  globalShortcut.unregisterAll();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
