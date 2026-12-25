#!/usr/bin/env node
/**
 * Syncs ONLY non-UI backend modules and backup data from Stream-Core-Engine-v2
 * into TG TV Nexora's isolated src/core/stream/engine/ directory.
 * Never touches TG TV Nexora UI, routes, data/database.json, or Cloud SQL.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_URL =
  process.env.CORE_ENGINE_REPO_URL ||
  "https://github.com/infometaelektronik-oss/Stream-Core-Engine-v2.git";
const REPO_BRANCH = process.env.CORE_ENGINE_BRANCH || "main";
const TOKEN = process.env.CORE_ENGINE_READ_TOKEN || "";

const root = process.cwd();
const engineDir = path.join(root, "src", "core", "stream", "engine");
const versionFile = path.join(root, "src", "core", "stream", "UPSTREAM_VERSION.json");
const backupDest = path.join(root, "data", "backup");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sce-sync-"));

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
}

function copyFileSafe(src, dest) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function patchOptionalPlaywright(filePath) {
  if (!fs.existsSync(filePath)) return;
  const orig = fs.readFileSync(filePath, "utf8");
  const patched = orig.replace(
    /const\s*\{\s*chromium\s*\}\s*=\s*await\s+import\(\s*["']playwright["']\s*\);/g,
    'const pwModule = "playwright";\n        const { chromium } = (await import(/* @vite-ignore */ pwModule)) as any;',
  );
  if (patched !== orig) {
    fs.writeFileSync(filePath, patched, "utf8");
  }
}

try {
  const cloneUrl = TOKEN
    ? REPO_URL.replace(/^https:\/\//, `https://x-access-token:${TOKEN}@`)
    : REPO_URL;

  run("git", ["clone", "--depth", "1", "--branch", REPO_BRANCH, cloneUrl, tmpDir]);
  const latestCommit = run("git", ["-C", tmpDir, "rev-parse", "HEAD"]);
  const shortCommit = latestCommit.slice(0, 7);

  let prev = { commit: "" };
  if (fs.existsSync(versionFile)) {
    try {
      prev = JSON.parse(fs.readFileSync(versionFile, "utf8"));
    } catch {
      prev = { commit: "" };
    }
  }

  if (prev.commit === latestCommit && process.env.FORCE_SYNC !== "true") {
    console.log(`Already up to date at ${shortCommit}.`);
    process.exit(0);
  }

  // Copy root-level non-UI engine files
  for (const name of ["CORE_STREAM_AUTONOMOUS_ENGINE.ts", "CORE_STREAM_AUTONOMOUS_MASTER.ts"]) {
    copyFileSafe(path.join(tmpDir, name), path.join(engineDir, name));
  }

  // Copy pure non-UI lib files (strictly excluding UI, Firebase client config, and test files)
  const libDir = path.join(tmpDir, "src", "lib");
  const skipLib = new Set([
    "api-client.ts",
    "client-cache-queue.ts",
    "error-capture.ts",
    "error-page.ts",
    "firebase.ts",
    "lazy-with-retry.tsx",
    "next-route-adapter.ts",
    "server-api.ts",
    "utils.ts",
  ]);
  if (fs.existsSync(libDir)) {
    for (const entry of fs.readdirSync(libDir, { withFileTypes: true })) {
      if (entry.isFile()) {
        if (skipLib.has(entry.name) || /\.test\./.test(entry.name)) continue;
        // Preserve Nexora's isolated SQLite path patch in db.ts if upstream overwrites it
        if (entry.name === "db.ts") continue;
        copyFileSafe(path.join(libDir, entry.name), path.join(engineDir, entry.name));
      }
    }
  }

  // Copy scraper/ and scraper/ai-skills/ (excluding *.test.ts)
  const copyDirFiltered = (srcDir, dstDir) => {
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(dstDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const s = path.join(srcDir, entry.name);
      const d = path.join(dstDir, entry.name);
      if (entry.isDirectory()) {
        copyDirFiltered(s, d);
      } else if (!/\.test\./.test(entry.name)) {
        copyFileSafe(s, d);
      }
    }
  };
  copyDirFiltered(path.join(libDir, "scraper"), path.join(engineDir, "scraper"));

  // Ensure optional playwright imports remain Vite/TS-safe
  for (const rel of [
    "scraper/fetch.server.ts",
    "scraper/turkish-media-crawler.server.ts",
    "scraper/tvbro-agent.server.ts",
    "scraper/vod-quality.server.ts",
  ]) {
    patchOptionalPlaywright(path.join(engineDir, rel));
  }

  // Normalize extensionless relative imports to .ts for Node.js 22 native strip-types runtime
  const normalizeRelativeTsImports = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        normalizeRelativeTsImports(fullPath);
      } else if (/\.(ts|mts)$/.test(entry.name)) {
        const orig = fs.readFileSync(fullPath, "utf8");
        const next = orig.replace(
          /((?:\bfrom\s+|\bimport\s*\(\s*))(["'])(\.\.?\/[^"']+)\2/g,
          (m, prefix, q, spec) => {
            if (/\.(ts|mts|js|mjs|cjs|json)$/.test(spec)) return m;
            const base = path.resolve(path.dirname(fullPath), spec);
            if (fs.existsSync(base + ".ts")) return `${prefix}${q}${spec}.ts${q}`;
            if (fs.existsSync(path.join(base, "index.ts"))) {
              return `${prefix}${q}${spec.replace(/\/$/, "")}/index.ts${q}`;
            }
            return m;
          },
        );
        if (next !== orig) fs.writeFileSync(fullPath, next, "utf8");
      }
    }
  };
  normalizeRelativeTsImports(engineDir);

  // Sync pure utility streamDetector if present
  copyFileSafe(
    path.join(tmpDir, "src", "utils", "streamDetector.ts"),
    path.join(engineDir, "utils", "streamDetector.ts"),
  );

  // Sync backup snapshots (never deletes Nexora's data/database.json)
  const srcBackup = path.join(tmpDir, "data", "backup");
  if (fs.existsSync(srcBackup)) {
    fs.mkdirSync(backupDest, { recursive: true });
    for (const name of fs.readdirSync(srcBackup)) {
      copyFileSafe(path.join(srcBackup, name), path.join(backupDest, name));
    }
  }
  copyFileSafe(path.join(tmpDir, "yerli_arsiv.txt"), path.join(backupDest, "yerli_arsiv.txt"));

  const meta = {
    repository: REPO_URL,
    branch: REPO_BRANCH,
    commit: latestCommit,
    shortCommit,
    syncedAt: new Date().toISOString(),
  };
  fs.writeFileSync(versionFile, JSON.stringify(meta, null, 2) + "\n", "utf8");
  console.log(`Synced Stream-Core-Engine-v2 non-UI modules: ${prev.commit?.slice(0, 7) || "none"} -> ${shortCommit}`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
