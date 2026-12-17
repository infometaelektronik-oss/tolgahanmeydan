import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import {
  isStreamPermanentlyDeleted,
  normalizeBlockedTitleKey,
  normalizeBlockedUrl,
  recordDeletedStreams,
  unblockRestoredStream,
} from "./deleted-blocklist.server.ts";
import {
  collectSyncableWorkspaceFiles,
  findRemoteSensitivePathsToPrune,
  maskToken,
  readBuildWorkflowYaml,
} from "./github-sync.server.ts";
import { buildReadyColabCellSnippet } from "./colab-gpu.server.ts";
import {
  normalizeGithubRepoSlug,
  resolveVerifiedGithubAsset,
  validateSafeExternalHttpsUrl,
} from "./releases.server.ts";
import { isBlockedSensitiveHttpPath, sanitizeHttpHeaderUrl, validatePublicHttpUrl } from "./url-security.server.ts";
import { maskCustomerCode, sanitizeCustomerForClient } from "./customers.server.ts";

test("deleted-blocklist blocks permanently deleted stream URLs/titles and unblocks on restore", async () => {
  const testItem = {
    id: "test-lazio-tv-9999",
    title: "Test Kanal Block 99",
    source_url: "https://example.invalid/live/test-block-99.m3u8",
    category: "Live TV",
  };

  assert.equal(normalizeBlockedUrl("HTTPS://Example.Invalid/live/test/"), "example.invalid/live/test");
  assert.ok(normalizeBlockedTitleKey("Lazio Tv HD", "Live TV").includes("laziotv"));

  await recordDeletedStreams([testItem]);
  assert.equal(
    isStreamPermanentlyDeleted({
      title: "Test Kanal Block 99 HD",
      source_url: "http://example.invalid/live/test-block-99.m3u8/",
      category: "Live TV",
    }),
    true,
  );

  await unblockRestoredStream(testItem);
  assert.equal(isStreamPermanentlyDeleted(testItem), false);
});

test("github-sync collects workflow and lockfile while excluding secrets, db, and screenshots", () => {
  const files = collectSyncableWorkspaceFiles();
  const paths = new Set(files.map((f) => f.relPath));

  assert.equal(paths.has(".github/workflows/build-all-platforms.yml"), true);
  assert.equal(paths.has("package.json"), true);
  assert.equal(paths.has("package-lock.json"), true);
  assert.equal(paths.has("scripts/colab_gpu_worker.py"), true);

  for (const p of paths) {
    assert.equal(p.startsWith("data/"), false, `data/ must never be pushed: ${p}`);
    assert.equal(p.startsWith("node_modules/"), false);
    assert.equal(p.startsWith("public/assets/aistudio/Screenshot_"), false);
    assert.equal(p === ".env" || p.startsWith(".env.local"), false);
  }

  assert.equal(maskToken("ghp_1234567890abcdef1234567890"), "ghp_12••••••7890");

  const wfYaml = readBuildWorkflowYaml();
  assert.equal(wfYaml.includes("npm ci"), true);
  assert.equal(wfYaml.includes("windows-latest"), true);
  assert.equal(wfYaml.includes("macos-latest"), true);
});

test("releases helpers validate external https URLs, repo slugs, and asset ID bounds", async () => {
  assert.equal(
    normalizeGithubRepoSlug("https://github.com/infometaelektronik-oss/tolgahan-meydan.git"),
    "infometaelektronik-oss/tolgahan-meydan",
  );
  assert.throws(() => normalizeGithubRepoSlug("invalid-slug"));
  assert.throws(() => validateSafeExternalHttpsUrl("http://127.0.0.1:8080/app.exe"));
  assert.equal(
    validateSafeExternalHttpsUrl("https://cdn.example.com/TG-NexoRA-TV.exe"),
    "https://cdn.example.com/TG-NexoRA-TV.exe",
  );
  assert.equal(await resolveVerifiedGithubAsset(-1), null);
  assert.equal(await resolveVerifiedGithubAsset(0), null);
});

test("colab cell snippet configures unbuffered live output and omits localhost callback", async () => {
  const localCell = await buildReadyColabCellSnippet("http://localhost:3000");
  assert.equal(localCell.cellCode.includes('PYTHONUNBUFFERED'), true);
  assert.equal(localCell.cellCode.includes("!python -u colab_gpu_worker.py"), true);
  assert.equal(localCell.callbackUrl, "");
  assert.equal(localCell.cellCode.includes("TG_PANEL_CALLBACK_URL"), false);
});

test("security: excludes firebase-applet-config.json from github sync, blocks SSRF variants, and masks customer PII", () => {
  const files = collectSyncableWorkspaceFiles();
  const paths = new Set(files.map((f) => f.relPath));
  assert.equal(paths.has("firebase-applet-config.json"), false);
  assert.equal(paths.has("packaging/electron/package-lock.json"), true);

  assert.throws(() => validatePublicHttpUrl("http://[::ffff:127.0.0.1]/secret"));
  assert.throws(() => validatePublicHttpUrl("http://100.64.0.1/internal"));
  assert.throws(() => validatePublicHttpUrl("http://metadata.google.internal/computeMetadata/v1/"));
  assert.doesNotThrow(() => validatePublicHttpUrl("https://cdn.example.com/live/channel.m3u8"));

  assert.equal(maskCustomerCode("NX-A1B2-C3D4"), "NX-••••-C3D4");
  const sanitized = sanitizeCustomerForClient({
    id: 1,
    customerCode: "NX-A1B2-C3D4",
    fullName: "Test Müşteri",
    packageName: "VIP",
    status: "active",
    startsAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    allowedCategories: ["Live TV"],
    allowedSubCategories: ["Ulusal"],
    allowedFeatures: ["live-tv"],
    maxDevices: 2,
    notes: "OWNER_VIP_SEED",
    createdAt: new Date().toISOString(),
    remainingMs: 86400_000,
    isExpiredNow: false,
    isUnlimited: false,
  });
  assert.equal(sanitized.notes, null);

  const electronPkg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "packaging/electron/package.json"), "utf8"),
  );
  assert.ok(electronPkg.homepage);
  assert.ok(electronPkg.author?.email);
  assert.ok(electronPkg.build?.linux?.maintainer);
  assert.ok(electronPkg.build?.linux?.synopsis);
});

test("security: package-lock resolves vite >= 8.3.7 and github-sync prunes leaked firebase config & env files", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8"));
  const lock = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package-lock.json"), "utf8"));
  const lockViteVer = String(lock.packages?.["node_modules/vite"]?.version || "");
  const [maj, min, patch] = lockViteVer.split(".").map(Number);

  assert.ok(pkg.devDependencies?.vite === "^8.4.4" || pkg.devDependencies?.vite === "^8.3.7");
  assert.ok(
    maj > 8 || (maj === 8 && (min > 3 || (min === 3 && patch >= 7))),
    `Expected vite >= 8.3.7 in package-lock.json, got ${lockViteVer}`,
  );

  const toPrune = findRemoteSensitivePathsToPrune([
    "src/App.tsx",
    ".env.example",
    ".env",
    ".env.local",
    "data/database.json",
    "firebase-applet-config.json",
    "nested/firebase-applet-config.json",
    "vernal-song-firebase-adminsdk-abc.json",
    "package-lock.json",
  ]);
  assert.deepEqual(toPrune, [
    ".env",
    ".env.local",
    "data/database.json",
    "firebase-applet-config.json",
    "nested/firebase-applet-config.json",
    "vernal-song-firebase-adminsdk-abc.json",
  ]);

  const gitignore = fs.readFileSync(path.resolve(process.cwd(), ".gitignore"), "utf8");
  assert.equal(gitignore.includes("firebase-applet-config.json"), true);
  assert.equal(/^\/data\/$/m.test(gitignore), true, ".gitignore must anchor /data/ so src/data/ is tracked");
  assert.equal(gitignore.includes(".env*"), true);

  const syncedPaths = new Set(collectSyncableWorkspaceFiles(process.cwd()).map((f) => f.relPath));
  assert.equal(syncedPaths.has("src/data/seriesEpisodes.ts"), true);
  assert.equal(syncedPaths.has("src/data/seriesEpisodesFull.json"), true);
  assert.equal(syncedPaths.has("src/data/tvProgramEpisodes.ts"), true);
  assert.equal(syncedPaths.has("data/database.json"), false);
  assert.equal(syncedPaths.has("firebase-applet-config.json"), false);

  assert.equal(isBlockedSensitiveHttpPath("/firebase-applet-config.json"), true);
  assert.equal(isBlockedSensitiveHttpPath("/@fs/app/applet/firebase-applet-config.json"), true);
  assert.equal(isBlockedSensitiveHttpPath("/data/database.json"), true);
  assert.equal(isBlockedSensitiveHttpPath("/@fs/app/applet/data/database.json"), true);
  assert.equal(isBlockedSensitiveHttpPath("/server.ts"), true);
  assert.equal(isBlockedSensitiveHttpPath("/src/lib/customers.server.ts"), true);
  assert.equal(isBlockedSensitiveHttpPath("/.env"), true);
  assert.equal(isBlockedSensitiveHttpPath("/node_modules/.vite/deps/react.js"), false);
  assert.equal(isBlockedSensitiveHttpPath("/src/data/live-tv-channels.ts"), false);
  assert.equal(isBlockedSensitiveHttpPath("/@id/__x00__virtual:tg-firebase-config"), false);

  assert.equal(sanitizeHttpHeaderUrl("https://cdn.example.com/live/stream.m3u8\r\nX-Evil: 1"), "https://cdn.example.com/live/stream.m3u8X-Evil:%201");
  assert.equal(sanitizeHttpHeaderUrl("https://cdn.example.com/live/stream.m3u8", true), "https://cdn.example.com");
  assert.equal(sanitizeHttpHeaderUrl("javascript:alert(1)"), undefined);
  assert.equal(sanitizeHttpHeaderUrl("not-a-url"), undefined);
});



