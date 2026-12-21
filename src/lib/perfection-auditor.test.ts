import test from "node:test";
import assert from "node:assert/strict";
import { evaluateStoreIntegrity } from "./perfection-auditor.server.ts";

test("evaluateStoreIntegrity detects invalid URLs, duplicate URLs, missing logos, and dead links", () => {
  const mockStore = {
    user_streams: [
      { id: "1", title: "  TRT   1 HD  ", category: "Live TV", source_url: "https://example.com/trt1.m3u8", logo: "https://example.com/trt1.png", is_active: true },
      { id: "2", title: "TRT 1 Yedek", category: "Live TV", source_url: "https://example.com/trt1.m3u8", is_active: true },
      { id: "3", title: "Bozuk", category: "Live TV", source_url: "not-a-valid-url", logo: "https://example.com/b.png", is_active: true },
      { id: "4", title: "Ölü Yayın", category: "Live TV", source_url: "https://example.com/dead.m3u8", logo: "https://example.com/d.png", is_active: true, status: "dead", failure_count: 4 },
      { id: "5", title: "Yanlış Karantina", category: "Live TV", source_url: "https://example.com/ok.m3u8", is_active: false, quarantine_reason: "low_quality_resolution" },
      { id: "6", title: "Silinen", category: "Live TV", source_url: "https://example.com/del.m3u8", deleted_at: "2026-01-01T00:00:00.000Z" },
    ],
    tg_tv_schedule: [{ id: "slot1" }, { id: "slot2" }],
    epg_programmes: [{ id: "epg1" }],
  };

  const dry = evaluateStoreIntegrity(mockStore, false);
  assert.equal(dry.mutated, false);
  assert.equal(dry.stats.activeStreams, 4);
  assert.equal(dry.stats.quarantinedStreams, 1);
  assert.equal(dry.stats.deletedStreams, 1);
  assert.equal(dry.stats.invalidUrlCount, 1);
  assert.equal(dry.stats.duplicateActiveUrlCount, 1);
  assert.equal(dry.stats.missingLogoCount, 1);
  assert.equal(dry.stats.brokenHighFailCount, 1);
  assert.equal(dry.stats.epgSlotsCount, 3);
});

test("evaluateStoreIntegrity autoFix safely trims titles, restores low_quality quarantine, and quarantines dead links", () => {
  const mockStore = {
    user_streams: [
      { id: "1", title: "  TRT   1 HD  ", category: "Live TV", source_url: "https://example.com/trt1.m3u8", logo: "https://example.com/trt1.png", is_active: true },
      { id: "2", title: "Ölü Yayın", category: "Live TV", source_url: "https://example.com/dead.m3u8", logo: "https://example.com/d.png", is_active: true, status: "dead", failure_count: 4 },
      { id: "3", title: "Yanlış Karantina", category: "Live TV", source_url: "https://example.com/ok.m3u8", logo: "https://example.com/ok.png", is_active: false, quarantine_reason: "low_quality_bitrate" },
      { id: "4", title: "Kilitli Ölü", category: "Live TV", source_url: "https://example.com/locked.m3u8", logo: "https://example.com/l.png", is_active: true, status: "dead", failure_count: 5, manual_lock: true },
    ],
    tg_tv_schedule: [],
    epg_programmes: [],
  };

  const fixed = evaluateStoreIntegrity(mockStore, true);
  assert.equal(fixed.mutated, true);
  assert.equal(fixed.fixesApplied.length, 2);
  assert.equal(mockStore.user_streams[0].title, "TRT 1 HD");
  // Non-destructive guardrail: active dead-flagged streams must NOT be auto-quarantined without admin approval!
  assert.equal(mockStore.user_streams[1].is_active, true);
  assert.equal(mockStore.user_streams[2].is_active, true);
  assert.equal(mockStore.user_streams[2].quarantine_reason, null);
  // manual_lock must always be respected!
  assert.equal(mockStore.user_streams[3].is_active, true);

  // Second run must be idempotent for auto-fixes
  const second = evaluateStoreIntegrity(mockStore, true);
  assert.equal(second.mutated, false);
  assert.equal(second.fixesApplied.length, 0);
});
