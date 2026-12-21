import test from "node:test";
import assert from "node:assert/strict";
import {
  checkBlastRadiusLimit,
  isPermanentProbeFailure,
  isStreamProtectedFromRemoval,
  verifyAndHandleDeadStreamsOnly,
} from "./dead-stream-guard.server.ts";

test("isStreamProtectedFromRemoval protects working lock, TV Programs, official TG TV, and deleted rows", () => {
  assert.equal(isStreamProtectedFromRemoval({ id: "tgtv-official-channel", category: "Movies" }).protected, true);
  assert.equal(isStreamProtectedFromRemoval({ id: "prog-1", category: "TV Programs" }).protected, true);
  assert.equal(isStreamProtectedFromRemoval({ id: "r-1", category: "Radio", manual_lock: true }).protected, true);
  assert.equal(isStreamProtectedFromRemoval({ id: "x-1", category: "Live TV", deleted_at: "2026-01-01T00:00:00Z" }).protected, true);
  assert.equal(isStreamProtectedFromRemoval({ id: "c-1", category: "Live TV", is_active: true }).protected, false);
});

test("isPermanentProbeFailure never treats transient timeout/403/429/5xx errors as dead", () => {
  assert.equal(isPermanentProbeFailure({ ok: true, status: 200 }), false);
  assert.equal(isPermanentProbeFailure({ ok: false, status: 403 }), false);
  assert.equal(isPermanentProbeFailure({ ok: false, status: 429 }), false);
  assert.equal(isPermanentProbeFailure({ ok: false, status: 500 }), false);
  assert.equal(isPermanentProbeFailure({ ok: false, status: 503 }), false);
  assert.equal(isPermanentProbeFailure({ ok: false, error: "Request timeout" }), false);
  assert.equal(isPermanentProbeFailure({ ok: false, error: "ECONNRESET" }), false);
  assert.equal(isPermanentProbeFailure({ ok: false, status: 404 }), true);
  assert.equal(isPermanentProbeFailure({ ok: false, status: 410 }), true);
  assert.equal(isPermanentProbeFailure({ ok: false, error: "getaddrinfo ENOTFOUND dead.example.invalid" }), true);
});

test("checkBlastRadiusLimit enforces 5% category cap and 20-item cycle limit", () => {
  assert.equal(checkBlastRadiusLimit(100, 4, 4).allowed, true);
  assert.equal(checkBlastRadiusLimit(100, 5, 5).allowed, false);
  assert.equal(checkBlastRadiusLimit(1000, 1, 20).allowed, false);
});

test("verifyAndHandleDeadStreamsOnly never checks healthy active streams or protected TV Programs", async () => {
  const streams: Array<import("./dead-stream-guard.server.ts").StreamRecordLike> = [
    { id: "healthy-1", title: "TRT 1", category: "Live TV", source_url: "https://example.com/trt1.m3u8", is_active: true, failure_count: 0 },
    { id: "healthy-radio", title: "Kral FM", category: "Radio", source_url: "https://example.com/kral.mp3", is_active: true, failure_count: 1 },
    { id: "prog-1", title: "Bir Program", category: "TV Programs", source_url: "https://example.com/p.mp4", is_active: false, failure_count: 10 },
    { id: "locked-1", title: "Kilitli Kanal", category: "Live TV", source_url: "https://example.com/l.m3u8", is_active: false, failure_count: 10, manual_lock: true },
  ];

  const out = await verifyAndHandleDeadStreamsOnly(streams, { limit: 10, allowSoftDelete: true });
  assert.equal(out.checked, 0);
  assert.equal(out.quarantined, 0);
  assert.equal(out.softDeleted, 0);
  assert.equal(streams[0].is_active, true);
  assert.equal(streams[1].is_active, true);
  assert.equal(streams[2].deleted_at, undefined);
  assert.equal(streams[3].deleted_at, undefined);
});
