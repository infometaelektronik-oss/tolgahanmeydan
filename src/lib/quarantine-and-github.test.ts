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
  maskToken,
  readBuildWorkflowYaml,
} from "./github-sync.server.ts";
import { buildReadyColabCellSnippet } from "./colab-gpu.server.ts";
import {
  normalizeGithubRepoSlug,
  resolveVerifiedGithubAsset,
  validateSafeExternalHttpsUrl,
} from "./releases.server.ts";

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

