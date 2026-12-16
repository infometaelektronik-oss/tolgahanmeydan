#!/usr/bin/env node
/**
 * TG NexoRA TV Smart TV Packager
 * Produces Samsung TizenOS (.wgt) and LG webOS (.ipk / bundle) archives from built ./dist
 * Uses pure Node.js zlib so packaging works identically across Linux, macOS, Windows, and GitHub Actions.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, "dist");
const PUBLIC_DIR = path.join(ROOT, "public");
const OUT_DIR = path.join(ROOT, "release-artifacts", "smart-tv");
const TIZEN_STAGE = path.join(OUT_DIR, "tizen-stage");
const WEBOS_STAGE = path.join(OUT_DIR, "webos-stage");

if (!fs.existsSync(DIST_DIR)) {
  console.error("[SmartTV] ./dist not found. Run `npm run build` first.");
  process.exit(1);
}

// Pure-Node CRC32 & ZIP archive writer (no external `zip` binary needed)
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

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, base));
    } else if (entry.isFile()) {
      out.push({
        rel: path.relative(base, full).replace(/\\/g, "/"),
        full,
      });
    }
  }
  return out;
}

function writeZipArchive(sourceDir, outZipPath) {
  const files = collectFiles(sourceDir);
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const f of files) {
    const raw = fs.readFileSync(f.full);
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const nameBuf = Buffer.from(f.rel, "utf8");
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // deflate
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
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  fs.writeFileSync(outZipPath, Buffer.concat([...localChunks, ...centralChunks, endRecord]));
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.rmSync(TIZEN_STAGE, { recursive: true, force: true });
fs.rmSync(WEBOS_STAGE, { recursive: true, force: true });

fs.cpSync(DIST_DIR, TIZEN_STAGE, { recursive: true });
fs.cpSync(DIST_DIR, WEBOS_STAGE, { recursive: true });

const tizenConfigSrc = path.join(PUBLIC_DIR, "tizen-config.xml");
if (fs.existsSync(tizenConfigSrc)) {
  fs.copyFileSync(tizenConfigSrc, path.join(TIZEN_STAGE, "config.xml"));
}

const webosAppInfoSrc = path.join(PUBLIC_DIR, "webos-appinfo.json");
if (fs.existsSync(webosAppInfoSrc)) {
  fs.copyFileSync(webosAppInfoSrc, path.join(WEBOS_STAGE, "appinfo.json"));
}

// 1. Samsung TizenOS .wgt
const wgtPath = path.join(OUT_DIR, "TG-NexoRA-TV-Samsung-TizenOS.wgt");
writeZipArchive(TIZEN_STAGE, wgtPath);
console.log(`[SmartTV] TG NexoRA TV Samsung TizenOS widget created: ${wgtPath}`);

// 2. LG webOS .ipk (via ares-package if available, else pure-Node bundle)
const ipkOutDir = path.join(OUT_DIR, "ipk-out");
fs.mkdirSync(ipkOutDir, { recursive: true });
let ipkBuilt = false;
if (process.env.GITHUB_ACTIONS === "true" || process.env.BUILD_WEBOS_IPK === "1") {
  try {
    execFileSync(
      "npx",
      ["--yes", "--package=@webosose/ares-cli", "ares-package", WEBOS_STAGE, "-o", ipkOutDir],
      { stdio: "inherit" },
    );
    const builtFiles = fs.readdirSync(ipkOutDir).filter((f) => f.endsWith(".ipk"));
    if (builtFiles.length > 0) {
      fs.copyFileSync(
        path.join(ipkOutDir, builtFiles[0]),
        path.join(OUT_DIR, "TG-NexoRA-TV-LG-webOS.ipk"),
      );
      ipkBuilt = true;
      console.log("[SmartTV] TG NexoRA TV LG webOS .ipk created via ares-package.");
    }
  } catch {
    console.log("[SmartTV] ares-package skipped; falling back to webOS archive.");
  }
}

if (!ipkBuilt) {
  const webosZip = path.join(OUT_DIR, "TG-NexoRA-TV-LG-webOS-bundle.zip");
  writeZipArchive(WEBOS_STAGE, webosZip);
  console.log(`[SmartTV] TG NexoRA TV LG webOS bundle created: ${webosZip}`);
}
