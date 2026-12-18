const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("tgInstaller", {
  getInitState: () => ipcRenderer.invoke("installer:get-init"),
  selectInstallDir: (currentDir) => ipcRenderer.invoke("installer:select-dir", currentDir),
  startInstall: (targetDir) => ipcRenderer.invoke("installer:start-install", targetDir),
  startUninstall: (targetDir) => ipcRenderer.invoke("installer:start-uninstall", targetDir),
  launchInstalledApp: (targetDir) => ipcRenderer.invoke("installer:launch-app", targetDir),
  openLogFolder: () => ipcRenderer.invoke("installer:open-logs"),
  quitApp: () => ipcRenderer.invoke("installer:quit"),
  onProgress: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on("installer:progress", handler);
    return () => ipcRenderer.removeListener("installer:progress", handler);
  },
});
