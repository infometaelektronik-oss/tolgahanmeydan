const { app, BrowserWindow, shell, globalShortcut } = require("electron");
const path = require("path");
const fs = require("fs");

// Hardware acceleration & smooth 4K/60fps streaming flags for Windows / macOS / Linux
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-zero-copy");
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

const APP_URL = process.env.TG_NEXORA_SERVER_URL || "";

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
      backgroundThrottling: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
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
