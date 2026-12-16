// SERVER-ONLY: On-demand Multi-Platform Package Archive Builder (Pure Node.js zlib)
// Produces real downloadable .wgt (Samsung TizenOS), .zip (LG webOS, Windows, macOS, Linux, Android/TV)
// containing the built web app (dist/ if present) + native wrapper configs + 1-click launchers.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export type DownloadablePlatformId =
  | "windows"
  | "macos"
  | "linux"
  | "android"
  | "android-tv"
  | "tizen"
  | "webos";

type ArchiveEntry = {
  relPath: string;
  content: Buffer;
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries: ArchiveEntry[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.relPath.replace(/^\/+/, "").replace(/\\/g, "/");
    const nameBuf = Buffer.from(cleanName, "utf8");
    const raw = entry.content;
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralChunks.reduce((acc, b) => acc + b.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, ...centralChunks, endRecord]);
}

function readDirFiles(dirPath: string, prefix: string, maxFiles = 200): ArchiveEntry[] {
  const out: ArchiveEntry[] = [];
  if (!fs.existsSync(dirPath)) return out;

  const walk = (currentDir: string) => {
    if (out.length >= maxFiles) return;
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      if (out.length >= maxFiles) break;
      const full = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const rel = path.relative(dirPath, full).replace(/\\/g, "/");
        out.push({
          relPath: prefix ? `${prefix}/${rel}` : rel,
          content: fs.readFileSync(full),
        });
      }
    }
  };
  walk(dirPath);
  return out;
}

const MAX_PACKAGE_MEM_CACHE = 24;
const packageMemCache = new Map<string, { fileName: string; mimeType: string; data: Buffer; builtAt: number }>();

function cachePackageBundle(
  key: string,
  entry: { fileName: string; mimeType: string; data: Buffer; builtAt: number },
) {
  if (packageMemCache.has(key)) packageMemCache.delete(key);
  while (packageMemCache.size >= MAX_PACKAGE_MEM_CACHE) {
    const oldest = packageMemCache.keys().next().value;
    if (!oldest) break;
    packageMemCache.delete(oldest);
  }
  packageMemCache.set(key, entry);
}

export function buildPlatformDownloadBundle(
  platform: DownloadablePlatformId,
  originUrl: string,
): { fileName: string; mimeType: string; data: Buffer } {
  const safeOrigin = /^https?:\/\//i.test(originUrl) ? originUrl.replace(/\/+$/, "") : "https://tgnexora.tv";
  const cacheKey = `${platform}:${safeOrigin}`;
  const cached = packageMemCache.get(cacheKey);
  if (cached && Date.now() - cached.builtAt < 5 * 60_000) {
    return { fileName: cached.fileName, mimeType: cached.mimeType, data: cached.data };
  }

  const rootDir = process.cwd();
  const distDir = path.join(rootDir, "dist");
  const publicDir = path.join(rootDir, "public");
  const packagingDir = path.join(rootDir, "packaging");

  // Always prefer built dist/ assets for Tizen/webOS; fall back gracefully to public core files if dist missing
  const webRootEntries = fs.existsSync(distDir)
    ? readDirFiles(distDir, "", 160)
    : readDirFiles(publicDir, "", 40);

  if (platform === "tizen") {
    const entries = [...webRootEntries];
    const tizenCfg = fs.existsSync(path.join(publicDir, "tizen-config.xml"))
      ? path.join(publicDir, "tizen-config.xml")
      : path.join(distDir, "tizen-config.xml");
    if (fs.existsSync(tizenCfg)) {
      entries.push({ relPath: "config.xml", content: fs.readFileSync(tizenCfg) });
    }
    const buf = buildZipBuffer(entries);
    const res = {
      fileName: "TG-NexoRA-TV-Samsung-TizenOS.wgt",
      mimeType: "application/x-tizen-widget",
      data: buf,
    };
    cachePackageBundle(cacheKey, { ...res, builtAt: Date.now() });
    return res;
  }

  if (platform === "webos") {
    const entries = [...webRootEntries];
    const webosCfg = fs.existsSync(path.join(publicDir, "webos-appinfo.json"))
      ? path.join(publicDir, "webos-appinfo.json")
      : path.join(distDir, "webos-appinfo.json");
    if (fs.existsSync(webosCfg)) {
      entries.push({ relPath: "appinfo.json", content: fs.readFileSync(webosCfg) });
    }
    entries.push({
      relPath: "KURULUM-LG-WEBOS.txt",
      content: Buffer.from(
        [
          "TG NexoRA TV — LG webOS Smart TV Kurulum Paketi",
          "================================================",
          "1. LG TV'nizde Developer Mode uygulamasini acin ve Dev Mode'u etkinlestirin.",
          "2. PC'de ares-package komutu ile bu klasorden .ipk uretin:",
          "   ares-package . -o ./out",
          "3. TV'ye yukleyin: ares-install --device tv ./out/com.tgnexora.tv_2.0.0_all.ipk",
        ].join("\r\n"),
        "utf8",
      ),
    });
    const buf = buildZipBuffer(entries);
    const res = {
      fileName: "TG-NexoRA-TV-LG-webOS-Paketi.zip",
      mimeType: "application/zip",
      data: buf,
    };
    cachePackageBundle(cacheKey, { ...res, builtAt: Date.now() });
    return res;
  }

  if (platform === "windows") {
    const entries: ArchiveEntry[] = [
      {
        relPath: "TG-NexoRA-TV-Baslat.bat",
        content: Buffer.from(
          [
            "@echo off",
            "title TG NexoRA TV",
            `set TARGET_URL=${safeOrigin}`,
            'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" (',
            '  start "" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%TARGET_URL%" --start-maximized',
            "  exit /b 0",
            ")",
            'if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" (',
            '  start "" "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" --app="%TARGET_URL%" --start-maximized',
            "  exit /b 0",
            ")",
            'start "" "%TARGET_URL%"',
          ].join("\r\n"),
          "utf8",
        ),
      },
      {
        relPath: "TG-NexoRA-TV.url",
        content: Buffer.from(`[InternetShortcut]\r\nURL=${safeOrigin}\r\n`, "utf8"),
      },
      {
        relPath: "KURULUM-OKU.txt",
        content: Buffer.from(
          [
            "TG NexoRA TV — Windows Masaustu Baslatici & Electron Paketi",
            "==========================================================",
            "Hizli Kullanim: TG-NexoRA-TV-Baslat.bat dosyasina cift tiklayin.",
            "Uygulama tarayici cercevesi olmadan tam ekran masaustu penceresinde acilir.",
            "",
            "Resmi .exe NSIS kurulumu derlemek icin:",
            "GitHub deponuzda v2.0.0 tag'i olusturun veya packaging/electron klasorunde npm install && npx electron-builder --win calistirin.",
          ].join("\r\n"),
          "utf8",
        ),
      },
      ...readDirFiles(path.join(packagingDir, "electron"), "electron-source", 20),
    ];
    const buf = buildZipBuffer(entries);
    const res = {
      fileName: "TG-NexoRA-TV-Windows-Kurulum.zip",
      mimeType: "application/zip",
      data: buf,
    };
    cachePackageBundle(cacheKey, { ...res, builtAt: Date.now() });
    return res;
  }

  if (platform === "macos") {
    const entries: ArchiveEntry[] = [
      {
        relPath: "TG-NexoRA-TV-Baslat.command",
        content: Buffer.from(
          [
            "#!/bin/bash",
            `URL="${safeOrigin}"`,
            'if [ -d "/Applications/Google Chrome.app" ]; then',
            '  open -a "Google Chrome" --args --app="$URL"',
            'elif [ -d "/Applications/Microsoft Edge.app" ]; then',
            '  open -a "Microsoft Edge" --args --app="$URL"',
            "else",
            '  open "$URL"',
            "fi",
          ].join("\n"),
          "utf8",
        ),
      },
      {
        relPath: "KURULUM-OKU.txt",
        content: Buffer.from(
          [
            "TG NexoRA TV — macOS Universal Uygulama Paketi",
            "==============================================",
            "1. Terminalde: chmod +x TG-NexoRA-TV-Baslat.command",
            "2. Cift tiklayarak TG NexoRA TV'yi bagimsiz uygulama penceresinde baslatin.",
            "Resmi .dmg paketi GitHub Releases (.github/workflows/build-all-platforms.yml) ile uretilir.",
          ].join("\n"),
          "utf8",
        ),
      },
      ...readDirFiles(path.join(packagingDir, "electron"), "electron-source", 20),
    ];
    const buf = buildZipBuffer(entries);
    const res = {
      fileName: "TG-NexoRA-TV-macOS-Kurulum.zip",
      mimeType: "application/zip",
      data: buf,
    };
    cachePackageBundle(cacheKey, { ...res, builtAt: Date.now() });
    return res;
  }

  if (platform === "linux") {
    const entries: ArchiveEntry[] = [
      {
        relPath: "tg-nexora-tv-baslat.sh",
        content: Buffer.from(
          [
            "#!/usr/bin/env bash",
            `URL="${safeOrigin}"`,
            'if command -v google-chrome >/dev/null 2>&1; then',
            '  exec google-chrome --app="$URL" --start-maximized',
            'elif command -v chromium >/dev/null 2>&1; then',
            '  exec chromium --app="$URL" --start-maximized',
            "else",
            '  exec xdg-open "$URL"',
            "fi",
          ].join("\n"),
          "utf8",
        ),
      },
      {
        relPath: "tg-nexora-tv.desktop",
        content: Buffer.from(
          [
            "[Desktop Entry]",
            "Name=TG NexoRA TV",
            "Comment=TG NexoRA TV Otonom Yayin Platformu",
            `Exec=xdg-open ${safeOrigin}`,
            "Terminal=false",
            "Type=Application",
            "Categories=AudioVideo;Video;TV;",
          ].join("\n"),
          "utf8",
        ),
      },
      ...readDirFiles(path.join(packagingDir, "electron"), "electron-source", 20),
    ];
    const buf = buildZipBuffer(entries);
    const res = {
      fileName: "TG-NexoRA-TV-Linux-Kurulum.zip",
      mimeType: "application/zip",
      data: buf,
    };
    cachePackageBundle(cacheKey, { ...res, builtAt: Date.now() });
    return res;
  }

  // Android / Android TV / OTT Box local package bundle
  const isTv = platform === "android-tv";
  const entries: ArchiveEntry[] = [
    {
      relPath: "TG-NexoRA-TV-Ac.html",
      content: Buffer.from(
        `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${safeOrigin}"><title>TG NexoRA TV</title></head><body style="background:#050508;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh"><a href="${safeOrigin}" style="color:#a78bfa;font-size:20px;font-weight:bold">TG NexoRA TV Ac</a></body></html>`,
        "utf8",
      ),
    },
    {
      relPath: "KURULUM-ANDROID.txt",
      content: Buffer.from(
        [
          isTv
            ? "TG NexoRA TV — Android TV & OTT Box Kurulum Paketi"
            : "TG NexoRA TV — Android Mobil Kurulum Paketi",
          "==================================================",
          `1. Hizli Baglanti: Tarayicida ${safeOrigin} adresini acip 'Ana Ekrana Ekle' secin.`,
          "2. Yerel APK Derleme: GitHub Actions (build-android-tv) is akisi Capacitor + Leanback manifesti ile otomatik .apk uretir.",
          "3. Ekli capacitor/android-tv-manifest-patch.xml dosyasi kumanda (D-Pad) destegini icerir.",
        ].join("\n"),
        "utf8",
      ),
    },
    ...readDirFiles(path.join(packagingDir, "capacitor"), "capacitor", 10),
  ];

  const buf = buildZipBuffer(entries);
  const res = {
    fileName: isTv ? "TG-NexoRA-TV-Android-TV-Paketi.zip" : "TG-NexoRA-TV-Android-Paketi.zip",
    mimeType: "application/zip",
    data: buf,
  };
  cachePackageBundle(cacheKey, { ...res, builtAt: Date.now() });
  return res;
}
