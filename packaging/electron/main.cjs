const { app, BrowserWindow, session, shell, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL, fileURLToPath } = require("url");

const APP_BASE_DIR = __dirname;
const WEB_DIST_DIR = path.join(APP_BASE_DIR, "web-dist");
const LOCAL_INDEX = path.join(WEB_DIST_DIR, "index.html");
const ERROR_HTML = path.join(APP_BASE_DIR, "error.html");
const SPLASH_HTML = path.join(APP_BASE_DIR, "splash.html");
const PRELOAD_PATH = path.join(APP_BASE_DIR, "preload.cjs");

function resolveSafeServerUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString().replace(/\/+$/, "") : "";
  } catch {
    return "";
  }
}

function getSettingsPath() {
  return path.join(app.getPath("userData"), "desktop-settings.json");
}

function readSettings() {
  try {
    const p = getSettingsPath();
    if (!fs.existsSync(p)) return {};
    const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSettings(patch) {
  try {
    const current = readSettings();
    const next = { ...current, ...patch };
    fs.mkdirSync(app.getPath("userData"), { recursive: true });
    fs.writeFileSync(getSettingsPath(), JSON.stringify(next, null, 2));
    return next;
  } catch (err) {
    logLine("ERROR", `Settings write failed: ${err && err.message ? err.message : String(err)}`);
    return {};
  }
}

function getLogFilePath() {
  try {
    const dir = app.getPath("logs");
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, "tg-nexora-main.log");
  } catch {
    return path.join(app.getPath("userData"), "tg-nexora-main.log");
  }
}

function logLine(level, message) {
  try {
    const logFile = getLogFilePath();
    try {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2 * 1024 * 1024) {
        const rotated = `${logFile}.1`;
        if (fs.existsSync(rotated)) fs.unlinkSync(rotated);
        fs.renameSync(logFile, rotated);
      }
    } catch {
      // ignore log rotation error
    }
    const line = `[${new Date().toISOString()}] [${level}] ${message}\n`;
    fs.appendFileSync(logFile, line, "utf8");
  } catch {
    // ignore logging error
  }
}

// Single-instance enforcement so duplicate launches focus the active window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

const initialSettings = readSettings();
const cliDisableGpu = process.argv.includes("--disable-gpu");
const gpuDisabled = cliDisableGpu || Boolean(initialSettings.disableHardwareAcceleration);

if (gpuDisabled) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("disable-gpu");
  app.commandLine.appendSwitch("disable-gpu-compositing");
} else {
  app.commandLine.appendSwitch("enable-gpu-rasterization");
  app.commandLine.appendSwitch("enable-zero-copy");
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
}
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

const ENV_SERVER_URL = resolveSafeServerUrl(process.env.TG_NEXORA_SERVER_URL);
let activeServerUrl = resolveSafeServerUrl(initialSettings.serverUrl) || ENV_SERVER_URL;

function getAllowedOrigin() {
  if (!activeServerUrl) return "";
  try {
    return new URL(activeServerUrl).origin;
  } catch {
    return "";
  }
}

function getAppIconPath() {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(APP_BASE_DIR, "assets", "icon.ico"),
          path.join(APP_BASE_DIR, "assets", "icon.png"),
          path.join(WEB_DIST_DIR, "pwa-512x512.png"),
        ]
      : [
          path.join(APP_BASE_DIR, "assets", "icon.png"),
          path.join(WEB_DIST_DIR, "pwa-512x512.png"),
        ];
  return candidates.find((p) => fs.existsSync(p));
}

let mainWindow = null;
let splashWindow = null;
let gpuCrashCount = 0;

process.on("uncaughtException", (err) => {
  logLine("FATAL", `uncaughtException: ${err && err.stack ? err.stack : String(err)}`);
});

process.on("unhandledRejection", (reason) => {
  logLine("ERROR", `unhandledRejection: ${reason && reason.stack ? reason.stack : String(reason)}`);
});

app.on("child-process-gone", (_event, details) => {
  logLine("WARN", `child-process-gone type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
  if (details.type === "GPU" && details.reason !== "clean-exit" && !gpuDisabled) {
    gpuCrashCount += 1;
    if (gpuCrashCount >= 2) {
      logLine("ERROR", "Repeated GPU process crashes detected; enabling software rendering fallback and restarting.");
      writeSettings({ disableHardwareAcceleration: true });
      app.relaunch({ args: [...process.argv.slice(1), "--disable-gpu"] });
      app.exit(0);
    }
  }
});

function closeSplashSafely() {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.close();
    splashWindow = null;
  }
}

function revealMainWindow(win) {
  if (!win || win.isDestroyed()) return;
  closeSplashSafely();
  if (!win.isVisible()) {
    win.show();
  }
  win.focus();
}

function createSplashWindow() {
  const iconPath = getAppIconPath();
  const win = new BrowserWindow({
    width: 520,
    height: 340,
    frame: false,
    transparent: false,
    resizable: false,
    center: true,
    backgroundColor: "#050508",
    show: true,
    icon: iconPath,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  if (fs.existsSync(SPLASH_HTML)) {
    win.loadFile(SPLASH_HTML).catch((err) => {
      logLine("WARN", `Splash load failed: ${err && err.message ? err.message : String(err)}`);
    });
  }
  return win;
}

function showErrorPage(win, reason) {
  if (!win || win.isDestroyed()) return;
  logLine("ERROR", `Showing recovery error page: ${reason}`);
  revealMainWindow(win);
  if (fs.existsSync(ERROR_HTML)) {
    win.loadFile(ERROR_HTML, { query: { reason: String(reason || "") } }).catch(() => {});
  }
}

function loadAppTarget(win, forceLocal = false) {
  if (!win || win.isDestroyed()) return;
  const targetUrl = !forceLocal ? activeServerUrl : "";
  if (targetUrl) {
    logLine("INFO", `Loading remote URL: ${targetUrl}`);
    win.loadURL(targetUrl).catch((err) => {
      logLine("ERROR", `loadURL rejected: ${err && err.message ? err.message : String(err)}`);
      if (fs.existsSync(LOCAL_INDEX)) {
        logLine("INFO", `Falling back to local UI after remote failure: ${LOCAL_INDEX}`);
        win.loadFile(LOCAL_INDEX).catch(() => showErrorPage(win, `Uzak sunucu ve yerel arayüz yüklenemedi (${targetUrl}).`));
      } else {
        showErrorPage(win, `Sunucuya bağlanılamadı: ${targetUrl}`);
      }
    });
    return;
  }

  if (fs.existsSync(LOCAL_INDEX)) {
    logLine("INFO", `Loading local UI: ${LOCAL_INDEX}`);
    win.loadFile(LOCAL_INDEX).catch((err) => {
      showErrorPage(win, `Yerel arayüz dosyası açılamadı: ${err && err.message ? err.message : String(err)}`);
    });
  } else {
    logLine("ERROR", `Missing packaged UI index at ${LOCAL_INDEX}`);
    showErrorPage(win, `Uygulama arayüz paketi bulunamadı: ${LOCAL_INDEX}`);
  }
}

function createMainWindow() {
  const iconPath = getAppIconPath();
  logLine("INFO", `Starting main window (gpuDisabled=${gpuDisabled}, preload=${PRELOAD_PATH}, localIndex=${LOCAL_INDEX})`);

  const additionalArgs = activeServerUrl ? [`--tg-server-url=${activeServerUrl}`] : [];

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: "#050508",
    title: "TG NexoRA TV",
    autoHideMenuBar: true,
    show: false,
    icon: iconPath,
    webPreferences: {
      preload: PRELOAD_PATH,
      additionalArguments: additionalArgs,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  });

  // Never stay stuck hidden or showing splash screen if ready-to-show is delayed
  const failsafeShowTimer = setTimeout(() => {
    if (win && !win.isDestroyed() && !win.isVisible()) {
      logLine("WARN", "3.5s ready-to-show failsafe triggered; forcing main window visible.");
      revealMainWindow(win);
    }
  }, 3500);

  win.once("ready-to-show", () => {
    clearTimeout(failsafeShowTimer);
    logLine("INFO", "Main window ready-to-show fired.");
    revealMainWindow(win);
    // Defer non-critical maintenance cleanly after first paint
    setTimeout(() => {
      logLine("INFO", `Logs path: ${getLogFilePath()}`);
    }, 1500);
  });

  win.on("closed", () => {
    clearTimeout(failsafeShowTimer);
    if (mainWindow === win) mainWindow = null;
  });

  win.webContents.on("did-finish-load", () => {
    logLine("INFO", `did-finish-load: ${win.webContents.getURL()}`);
  });

  win.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // ignore subframe or benign user abort
    logLine("ERROR", `did-fail-load code=${errorCode} desc=${errorDescription} url=${validatedURL}`);
    if (validatedURL && validatedURL.startsWith("https://") && fs.existsSync(LOCAL_INDEX)) {
      logLine("INFO", "Remote URL failed; loading bundled local UI fallback.");
      win.loadFile(LOCAL_INDEX).catch(() => {
        showErrorPage(win, `Bağlantı hatası (${errorCode}): ${errorDescription}`);
      });
      return;
    }
    showErrorPage(win, `Sayfa yüklenemedi (${errorCode}): ${errorDescription}`);
  });

  win.webContents.on("render-process-gone", (_event, details) => {
    logLine("ERROR", `render-process-gone reason=${details.reason} exitCode=${details.exitCode}`);
    showErrorPage(win, `Görüntü işleme süreci beklenmedik şekilde kapandı (${details.reason}).`);
  });

  // Support shortcuts: F11 fullscreen, Ctrl+Shift+L opens diagnostics log folder
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    } else if ((input.control || input.meta) && input.shift && input.key.toLowerCase() === "l") {
      event.preventDefault();
      void openLogsFolder();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") {
        shell.openExternal(parsed.toString());
      }
    } catch {
      // deny invalid urls
    }
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol === "file:") {
        const fsPath = path.resolve(fileURLToPath(parsed));
        if (fsPath === APP_BASE_DIR || fsPath.startsWith(APP_BASE_DIR + path.sep)) {
          return;
        }
        event.preventDefault();
        return;
      }
      const allowedOrigin = getAllowedOrigin();
      if (parsed.protocol === "https:" && allowedOrigin && parsed.origin === allowedOrigin) {
        return;
      }
      event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });

  loadAppTarget(win, false);
  return win;
}

async function openLogsFolder() {
  try {
    const logPath = getLogFilePath();
    const dir = path.dirname(logPath);
    logLine("INFO", `Opening log directory: ${dir}`);
    await shell.openPath(dir);
    return { ok: true, path: dir };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

app.on("second-instance", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  // Redirect drive-root /assets/... requests under file:// back into bundled web-dist safely
  if (fs.existsSync(WEB_DIST_DIR)) {
    session.defaultSession.webRequest.onBeforeRequest({ urls: ["file://*/*"] }, (details, callback) => {
      try {
        const u = new URL(details.url);
        const fsPath = path.resolve(fileURLToPath(u));
        if (fsPath.startsWith(APP_BASE_DIR + path.sep)) {
          callback({});
          return;
        }
        // Handle absolute-path asset URLs like file:///assets/... or file:///C:/assets/...
        let pathname = decodeURIComponent(u.pathname || "");
        if (/^\/[A-Za-z]:\//.test(pathname)) {
          pathname = pathname.slice(3);
        }
        pathname = pathname.replace(/^\/+/, "");
        if (pathname) {
          const candidate = path.resolve(WEB_DIST_DIR, pathname);
          if (candidate.startsWith(WEB_DIST_DIR + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            callback({ redirectURL: pathToFileURL(candidate).href });
            return;
          }
        }
      } catch {
        // ignore URL parse error
      }
      callback({});
    });
  }

  ipcMain.handle("desktop:retry", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      loadAppTarget(mainWindow, false);
    }
    return { ok: true };
  });

  ipcMain.handle("desktop:open-local", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      loadAppTarget(mainWindow, true);
    }
    return { ok: true };
  });

  ipcMain.handle("desktop:restart-no-gpu", () => {
    logLine("WARN", "User triggered restart without GPU hardware acceleration.");
    writeSettings({ disableHardwareAcceleration: true });
    app.relaunch({ args: [...process.argv.slice(1), "--disable-gpu"] });
    app.exit(0);
    return { ok: true };
  });

  ipcMain.handle("desktop:open-logs", () => openLogsFolder());

  ipcMain.handle("desktop:get-info", () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    gpuDisabled,
    serverUrl: activeServerUrl,
    logPath: getLogFilePath(),
  }));

  ipcMain.handle("desktop:set-server-url", (_event, rawUrl) => {
    const clean = resolveSafeServerUrl(rawUrl);
    if (rawUrl && !clean) {
      return { ok: false, error: "Sunucu adresi https:// ile başlamalıdır." };
    }
    activeServerUrl = clean;
    writeSettings({ serverUrl: clean });
    if (mainWindow && !mainWindow.isDestroyed()) {
      loadAppTarget(mainWindow, false);
    }
    return { ok: true, serverUrl: activeServerUrl };
  });

  ipcMain.handle("desktop:open-external", (_event, rawUrl) => {
    try {
      const parsed = new URL(String(rawUrl || ""));
      if (parsed.protocol === "https:") {
        void shell.openExternal(parsed.toString());
        return { ok: true };
      }
    } catch {
      // deny
    }
    return { ok: false };
  });

  splashWindow = createSplashWindow();
  mainWindow = createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });
});

app.on("window-all-closed", () => {
  closeSplashSafely();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
