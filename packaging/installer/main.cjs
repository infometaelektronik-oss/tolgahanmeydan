const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFile, spawn } = require("child_process");

const BASE_DIR = __dirname;
const PAYLOAD_DIR = path.join(BASE_DIR, "app-payload");
const PRELOAD_PATH = path.join(BASE_DIR, "preload.cjs");
const INDEX_HTML = path.join(BASE_DIR, "index.html");
const SLIDES_JSON = path.join(BASE_DIR, "slides.json");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

function getLogFilePath() {
  try {
    const dir = app.getPath("logs");
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, "tg-nexora-installer.log");
  } catch {
    return path.join(os.tmpdir(), "tg-nexora-installer.log");
  }
}

function logLine(level, message) {
  try {
    fs.appendFileSync(getLogFilePath(), `[${new Date().toISOString()}] [${level}] ${message}\n`, "utf8");
  } catch {
    // ignore
  }
}

function getDefaultInstallDir() {
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(localAppData, "Programs", "TG NexoRA TV");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Applications", "TG NexoRA TV");
  }
  return path.join(os.homedir(), ".local", "share", "tg-nexora-tv");
}

function parseUninstallTarget() {
  const arg = process.argv.find((a) => typeof a === "string" && a.startsWith("--install-dir="));
  if (arg) return path.resolve(arg.slice("--install-dir=".length));
  return getDefaultInstallDir();
}

const isUninstallMode = process.argv.includes("--uninstall");
let mainWindow = null;

function getIconPath() {
  const candidates =
    process.platform === "win32"
      ? [path.join(BASE_DIR, "assets", "icon.ico"), path.join(BASE_DIR, "assets", "icon.png")]
      : [path.join(BASE_DIR, "assets", "icon.png")];
  return candidates.find((p) => fs.existsSync(p));
}

function countFiles(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += countFiles(full);
    else if (entry.isFile() || entry.isSymbolicLink()) total += 1;
  }
  return total;
}

async function copyDirWithProgress(srcRoot, destRoot, onFile) {
  const total = Math.max(1, countFiles(srcRoot));
  let copied = 0;

  async function walk(src, dest) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const s = path.join(src, entry.name);
      const d = path.join(dest, entry.name);
      if (entry.isDirectory()) {
        await walk(s, d);
      } else if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(s);
        try {
          if (fs.existsSync(d)) fs.unlinkSync(d);
        } catch {}
        fs.symlinkSync(target, d);
        copied += 1;
        onFile(copied, total, entry.name);
      } else if (entry.isFile()) {
        fs.copyFileSync(s, d);
        const st = fs.statSync(s);
        if (process.platform !== "win32") {
          fs.chmodSync(d, st.mode);
        }
        copied += 1;
        if (copied % 5 === 0 || copied === total) {
          onFile(copied, total, entry.name);
          await new Promise((r) => setTimeout(r, 4));
        }
      }
    }
  }

  await walk(srcRoot, destRoot);
}

function execPowerShellScript(scriptBody, envVars) {
  return new Promise((resolve, reject) => {
    const tmpScript = path.join(os.tmpdir(), `tgnexora-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`);
    fs.writeFileSync(tmpScript, scriptBody, "utf8");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", tmpScript],
      { env: { ...process.env, ...envVars }, timeout: 25000 },
      (err, _stdout, stderr) => {
        try {
          fs.unlinkSync(tmpScript);
        } catch {}
        if (err) {
          reject(new Error(stderr || err.message));
          return;
        }
        resolve();
      },
    );
  });
}

function findInstalledExecutable(targetDir) {
  if (process.platform === "win32") {
    const candidates = ["TG NexoRA TV.exe", "tg-nexora-tv.exe"];
    for (const c of candidates) {
      const p = path.join(targetDir, c);
      if (fs.existsSync(p)) return p;
    }
    const exe = fs.existsSync(targetDir)
      ? fs.readdirSync(targetDir).find((f) => f.toLowerCase().endsWith(".exe"))
      : null;
    return exe ? path.join(targetDir, exe) : null;
  }
  if (process.platform === "darwin") {
    const appBundle = path.join(targetDir, "TG NexoRA TV.app");
    if (fs.existsSync(appBundle)) return appBundle;
    return null;
  }
  const candidates = ["tg-nexora-tv", "TG NexoRA TV"];
  for (const c of candidates) {
    const p = path.join(targetDir, c);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function createPlatformShortcutsAndMetadata(targetDir) {
  const exePath = findInstalledExecutable(targetDir);
  if (!exePath) {
    throw new Error(`Kurulan uygulama çalıştırılabilir dosyası bulunamadı (${targetDir}).`);
  }

  if (process.platform === "win32") {
    // Write small uninstaller launcher + register Add/Remove Programs + shortcuts safely via env vars
    const uninstallLauncher = path.join(targetDir, "TG-NexoRA-TV-Kaldir.bat");
    const installerExe = process.execPath;
    const iconFile = path.join(targetDir, "resources", "app.asar.unpacked", "assets", "icon.ico");
    const resolvedIcon = fs.existsSync(iconFile) ? iconFile : exePath;

    fs.writeFileSync(
      uninstallLauncher,
      `@echo off\r\nstart "" "${installerExe}" --uninstall --install-dir="${targetDir}"\r\n`,
      "utf8",
    );

    const psScript = `
$WshShell = New-Object -ComObject WScript.Shell
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$StartPrograms = Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs\\TG NexoRA TV'
New-Item -ItemType Directory -Force -Path $StartPrograms | Out-Null

$DesktopLink = $WshShell.CreateShortcut((Join-Path $DesktopDir 'TG NexoRA TV.lnk'))
$DesktopLink.TargetPath = $env:TG_EXE_PATH
$DesktopLink.WorkingDirectory = $env:TG_INSTALL_DIR
$DesktopLink.IconLocation = $env:TG_ICON_PATH
$DesktopLink.Description = 'TG NexoRA TV Masaustu Yayin Istemcisi'
$DesktopLink.Save()

$StartLink = $WshShell.CreateShortcut((Join-Path $StartPrograms 'TG NexoRA TV.lnk'))
$StartLink.TargetPath = $env:TG_EXE_PATH
$StartLink.WorkingDirectory = $env:TG_INSTALL_DIR
$StartLink.IconLocation = $env:TG_ICON_PATH
$StartLink.Description = 'TG NexoRA TV Masaustu Yayin Istemcisi'
$StartLink.Save()

$UninstallLink = $WshShell.CreateShortcut((Join-Path $StartPrograms 'TG NexoRA TV Kaldir.lnk'))
$UninstallLink.TargetPath = $env:TG_INSTALLER_EXE
$UninstallLink.Arguments = "--uninstall --install-dir=\`"$($env:TG_INSTALL_DIR)\`""
$UninstallLink.WorkingDirectory = $env:TG_INSTALL_DIR
$UninstallLink.IconLocation = $env:TG_ICON_PATH
$UninstallLink.Save()

$RegPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\TGNexoraTV'
New-Item -Path $RegPath -Force | Out-Null
Set-ItemProperty -Path $RegPath -Name 'DisplayName' -Value 'TG NexoRA TV'
Set-ItemProperty -Path $RegPath -Name 'DisplayVersion' -Value '1.0.0'
Set-ItemProperty -Path $RegPath -Name 'Publisher' -Value 'TG NexoRA TV'
Set-ItemProperty -Path $RegPath -Name 'InstallLocation' -Value $env:TG_INSTALL_DIR
Set-ItemProperty -Path $RegPath -Name 'DisplayIcon' -Value $env:TG_ICON_PATH
Set-ItemProperty -Path $RegPath -Name 'UninstallString' -Value "\`"$($env:TG_INSTALLER_EXE)\`" --uninstall --install-dir=\`"$($env:TG_INSTALL_DIR)\`""
Set-ItemProperty -Path $RegPath -Name 'NoModify' -Value 1 -Type DWord
Set-ItemProperty -Path $RegPath -Name 'NoRepair' -Value 1 -Type DWord
`;
    await execPowerShellScript(psScript, {
      TG_EXE_PATH: exePath,
      TG_INSTALL_DIR: targetDir,
      TG_ICON_PATH: resolvedIcon,
      TG_INSTALLER_EXE: installerExe,
    });
  } else if (process.platform === "linux") {
    fs.chmodSync(exePath, 0o755);
    const iconDest = path.join(targetDir, "tg-nexora-tv.png");
    const srcIcon = path.join(BASE_DIR, "assets", "icon.png");
    if (fs.existsSync(srcIcon)) fs.copyFileSync(srcIcon, iconDest);

    const desktopDir = path.join(os.homedir(), ".local", "share", "applications");
    fs.mkdirSync(desktopDir, { recursive: true });
    const desktopEntry = [
      "[Desktop Entry]",
      "Type=Application",
      "Name=TG NexoRA TV",
      "Comment=TG NexoRA TV Masaüstü Yayın İstemcisi",
      `Exec="${exePath}" %U`,
      `Icon=${iconDest}`,
      "Terminal=false",
      "Categories=AudioVideo;Video;TV;",
      "StartupNotify=true",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(desktopDir, "tg-nexora-tv.desktop"), desktopEntry, { mode: 0o755 });
  } else if (process.platform === "darwin") {
    const innerMacOsDir = path.join(exePath, "Contents", "MacOS");
    if (fs.existsSync(innerMacOsDir)) {
      for (const f of fs.readdirSync(innerMacOsDir)) {
        fs.chmodSync(path.join(innerMacOsDir, f), 0o755);
      }
    }
  }
}

async function performUninstall(targetDir) {
  if (process.platform === "win32") {
    const psScript = `
$DesktopLink = Join-Path ([Environment]::GetFolderPath('Desktop')) 'TG NexoRA TV.lnk'
if (Test-Path $DesktopLink) { Remove-Item $DesktopLink -Force -ErrorAction SilentlyContinue }
$StartPrograms = Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs\\TG NexoRA TV'
if (Test-Path $StartPrograms) { Remove-Item $StartPrograms -Recurse -Force -ErrorAction SilentlyContinue }
$RegPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\TGNexoraTV'
if (Test-Path $RegPath) { Remove-Item $RegPath -Recurse -Force -ErrorAction SilentlyContinue }
`;
    await execPowerShellScript(psScript, {});
  } else if (process.platform === "linux") {
    const desktopFile = path.join(os.homedir(), ".local", "share", "applications", "tg-nexora-tv.desktop");
    if (fs.existsSync(desktopFile)) fs.unlinkSync(desktopFile);
  }

  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
}

function sendProgress(percent, stepText) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("installer:progress", { percent, stepText });
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 960,
    height: 660,
    minWidth: 760,
    minHeight: 540,
    backgroundColor: "#050508",
    title: isUninstallMode ? "TG NexoRA TV — Kaldırma Sihirbazı" : "TG NexoRA TV — Özel Kurulum",
    autoHideMenuBar: true,
    show: false,
    icon: getIconPath(),
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  const failsafe = setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) win.show();
  }, 3000);

  win.once("ready-to-show", () => {
    clearTimeout(failsafe);
    win.show();
    win.focus();
  });

  win.webContents.on("did-fail-load", (_e, code, desc) => {
    logLine("ERROR", `Installer UI failed to load: ${code} ${desc}`);
    win.show();
  });

  win.loadFile(INDEX_HTML).catch((err) => {
    logLine("ERROR", `loadFile failed: ${err && err.message ? err.message : String(err)}`);
    win.show();
  });

  return win;
}

app.on("second-instance", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  ipcMain.handle("installer:get-init", () => {
    let slidesPayload = { introVideoUrl: "", slides: [] };
    try {
      if (fs.existsSync(SLIDES_JSON)) {
        slidesPayload = JSON.parse(fs.readFileSync(SLIDES_JSON, "utf8"));
      }
    } catch {}
    return {
      mode: isUninstallMode ? "uninstall" : "install",
      version: app.getVersion(),
      platform: process.platform,
      defaultInstallDir: isUninstallMode ? parseUninstallTarget() : getDefaultInstallDir(),
      hasPayload: fs.existsSync(PAYLOAD_DIR) && countFiles(PAYLOAD_DIR) > 0,
      slides: Array.isArray(slidesPayload.slides) ? slidesPayload.slides : [],
      introVideoUrl: slidesPayload.introVideoUrl || "",
    };
  });

  ipcMain.handle("installer:select-dir", async (_event, currentDir) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: "TG NexoRA TV Kurulum Klasörünü Seçin",
      defaultPath: currentDir || getDefaultInstallDir(),
      properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const chosen = res.filePaths[0];
    return chosen.toLowerCase().includes("tg nexora tv") ? chosen : path.join(chosen, "TG NexoRA TV");
  });

  ipcMain.handle("installer:start-install", async (_event, targetDirRaw) => {
    try {
      const targetDir = path.resolve(String(targetDirRaw || getDefaultInstallDir()));
      if (!fs.existsSync(PAYLOAD_DIR) || countFiles(PAYLOAD_DIR) === 0) {
        return {
          ok: false,
          error: "Uygulama kurulum paketi (app-payload) bulunamadı. Lütfen tam sürüm kurulum dosyasını indirin.",
        };
      }
      sendProgress(5, "Kurulum klasörü hazırlanıyor…");
      fs.mkdirSync(targetDir, { recursive: true });

      await copyDirWithProgress(PAYLOAD_DIR, targetDir, (copied, total, name) => {
        const pct = Math.min(88, Math.round(5 + (copied / total) * 83));
        sendProgress(pct, `Kopyalanıyor: ${name} (${copied}/${total})`);
      });

      sendProgress(92, "Kısayollar ve sistem kaydı oluşturuluyor…");
      await createPlatformShortcutsAndMetadata(targetDir);

      sendProgress(100, "Kurulum başarıyla tamamlandı.");
      return { ok: true, installDir: targetDir };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      logLine("ERROR", `Install failed: ${msg}`);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle("installer:start-uninstall", async (_event, targetDirRaw) => {
    try {
      const targetDir = path.resolve(String(targetDirRaw || parseUninstallTarget()));
      sendProgress(25, "Kısayollar ve sistem kayıtları temizleniyor…");
      await performUninstall(targetDir);
      sendProgress(100, "TG NexoRA TV cihazınızdan kaldırıldı.");
      return { ok: true };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      logLine("ERROR", `Uninstall failed: ${msg}`);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle("installer:launch-app", (_event, targetDirRaw) => {
    const targetDir = path.resolve(String(targetDirRaw || getDefaultInstallDir()));
    const exePath = findInstalledExecutable(targetDir);
    if (!exePath) return { ok: false, error: "Uygulama dosyası bulunamadı." };
    if (process.platform === "darwin") {
      spawn("open", [exePath], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn(exePath, [], { detached: true, cwd: targetDir, stdio: "ignore" }).unref();
    }
    return { ok: true };
  });

  ipcMain.handle("installer:open-logs", () => {
    const logDir = path.dirname(getLogFilePath());
    void shell.openPath(logDir);
    return { ok: true };
  });

  ipcMain.handle("installer:quit", () => {
    app.quit();
  });

  mainWindow = createWindow();
});

app.on("window-all-closed", () => {
  app.quit();
});
