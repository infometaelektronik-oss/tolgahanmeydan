const { contextBridge, ipcRenderer } = require("electron");

const serverArg = process.argv.find((a) => typeof a === "string" && a.startsWith("--tg-server-url="));
const initialServerUrl = serverArg ? serverArg.slice("--tg-server-url=".length) : "";

contextBridge.exposeInMainWorld("tgDesktop", {
  isDesktop: true,
  platform: process.platform,
  arch: process.arch,
  serverUrl: initialServerUrl,
  retryLoad: () => ipcRenderer.invoke("desktop:retry"),
  openLocalApp: () => ipcRenderer.invoke("desktop:open-local"),
  restartWithoutGpu: () => ipcRenderer.invoke("desktop:restart-no-gpu"),
  openLogFolder: () => ipcRenderer.invoke("desktop:open-logs"),
  getInfo: () => ipcRenderer.invoke("desktop:get-info"),
  setServerUrl: (url) => ipcRenderer.invoke("desktop:set-server-url", url),
  openExternal: (url) => ipcRenderer.invoke("desktop:open-external", url),
});
