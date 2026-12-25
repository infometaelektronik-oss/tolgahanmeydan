import test from "node:test";
import assert from "node:assert/strict";
import {
  CoreStreamEngineAdapter,
  StreamErrorCode,
  StreamEngineError,
  StreamState,
  type StreamStateEvent,
} from "./index.ts";

test("CoreStreamEngineAdapter rejects calls before initialize with ENGINE_NOT_INITIALIZED", async () => {
  const adapter = new CoreStreamEngineAdapter();
  await assert.rejects(
    () => adapter.openStream({ source: { url: "https://example.com/live.m3u8" }, validateBeforeOpen: false }),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.ENGINE_NOT_INITIALIZED,
  );
  assert.throws(
    () => adapter.getSessionState("sess-missing"),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.ENGINE_NOT_INITIALIZED,
  );
});

test("CoreStreamEngineAdapter supports idempotent initialize, session lifecycle, events, and unsubscribe", async () => {
  const adapter = new CoreStreamEngineAdapter();
  await adapter.initialize({ validateOnOpen: false, sqlitePath: ":memory:" });
  await adapter.initialize({ validateOnOpen: false }); // idempotent double init

  const events: StreamStateEvent[] = [];
  const unsubscribe = adapter.onStateChange((ev) => events.push(ev));

  const session = await adapter.openStream({
    source: {
      id: "ch-1",
      title: "TRT 1",
      url: "https://example.com/trt1/index.m3u8",
      category: "Live TV",
    },
    validateBeforeOpen: false,
  });

  assert.match(session.sessionId, /^sess-/);
  assert.equal(session.state, StreamState.OPEN);
  assert.equal(session.protocol, "hls");
  assert.equal(adapter.getSessionState(session.sessionId), StreamState.OPEN);

  unsubscribe();
  await adapter.closeStream(session.sessionId);

  // Only INITIALIZING + OPEN should have been observed before unsubscribe
  assert.deepEqual(
    events.map((e) => e.state),
    [StreamState.INITIALIZING, StreamState.OPEN],
  );

  assert.throws(
    () => adapter.getSessionState(session.sessionId),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.SESSION_NOT_FOUND,
  );
  await assert.rejects(
    () => adapter.closeStream("sess-does-not-exist"),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.SESSION_NOT_FOUND,
  );

  await adapter.dispose();
});

test("CoreStreamEngineAdapter rejects malformed URLs and blocked preview-proxy hosts with INVALID_SOURCE", async () => {
  const adapter = new CoreStreamEngineAdapter();
  await adapter.initialize({ validateOnOpen: false });

  await assert.rejects(
    () => adapter.openStream({ source: { url: "ftp://example.com/video.mp4" }, validateBeforeOpen: false }),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.INVALID_SOURCE,
  );
  await assert.rejects(
    () => adapter.openStream({ source: { url: "not-a-url" }, validateBeforeOpen: false }),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.INVALID_SOURCE,
  );
  await assert.rejects(
    () =>
      adapter.openStream({
        source: { url: "https://ais-dev-huuxdzemgo7ekmtcd74fbq.europe-west2.run.app/live/1.m3u8" },
        validateBeforeOpen: false,
      }),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.INVALID_SOURCE,
  );

  await adapter.dispose();
});

test("CoreStreamEngineAdapter rejects calls after dispose with DISPOSED_INSTANCE", async () => {
  const adapter = new CoreStreamEngineAdapter();
  await adapter.initialize({ validateOnOpen: false });
  await adapter.dispose();

  await assert.rejects(
    () => adapter.openStream({ source: { url: "https://example.com/live.m3u8" }, validateBeforeOpen: false }),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.DISPOSED_INSTANCE,
  );
  const status = await adapter.getEngineStatus();
  assert.equal(status.disposed, true);
  assert.equal(status.activeSessions, 0);
});

test("CoreStreamEngineAdapter parseM3u filters blocked hosts, detects series, resolves UA & status", async () => {
  const adapter = new CoreStreamEngineAdapter();
  await adapter.initialize({ validateOnOpen: false });

  const m3u = [
    "#EXTM3U",
    `#EXTINF:-1 tvg-logo="https://cdn.example.com/trt1.png" group-title="Ulusal",TRT 1 HD`,
    "https://stream.example.com/trt1/master.m3u8",
    `#EXTINF:-1 group-title="Dead",Dead Proxy Channel`,
    "https://ais-dev-huuxdzemgo7ekmtcd74fbq.europe-west2.run.app/dead.m3u8",
    `#EXTINF:-1 group-title="Diziler",Kuzey Guney S02E05`,
    "https://cdn.example.com/kg/s02e05.mp4",
  ].join("\n");

  const parsed = adapter.parseM3u(m3u);
  assert.equal(parsed.accepted, 2);
  assert.equal(parsed.rejected, 1);
  assert.equal(parsed.entries[0].title, "TRT 1 HD");
  assert.equal(parsed.entries[1].seriesMeta?.season, 2);
  assert.equal(parsed.entries[1].seriesMeta?.episode, 5);

  const det = adapter.detectSeries("Behzat C S01E03");
  assert.ok(det);
  assert.equal(det.season, 1);
  assert.equal(det.episode, 3);

  const ua = adapter.pickUserAgent();
  assert.ok(ua.length > 10);

  const resolved = adapter.resolveChannel("https://cdn.example.com/trt1/master.m3u8", "TRT 1");
  assert.ok(resolved === null || typeof resolved.title === "string");

  const status = await adapter.getEngineStatus();
  assert.equal(status.initialized, true);
  assert.equal(status.engineVersion, "Stream-Core-Engine-v2");
  assert.equal(status.capabilities.automation, true);
  assert.equal(status.capabilities.aiAgents, true);
  assert.equal(status.capabilities.mediaCrawler, true);
  assert.equal(status.capabilities.m3uParser, true);
  assert.equal(status.capabilities.selfHealing, true);
  assert.equal(status.capabilities.cdnProbe, true);
  assert.equal(status.capabilities.proxyPool, true);
  assert.equal(status.capabilities.consortiumAudit, true);
  assert.equal(status.capabilities.masterEngine, true);
  assert.equal(status.capabilities.vodQualityUpgrade, true);
  assert.equal(status.capabilities.epgSync, true);
  assert.equal(status.capabilities.scheduler, true);
  assert.equal(status.capabilities.categorySanitization, true);

  // Proxy self-reference (SSRF) protection must reject loopback/self-referencing templates
  const badProxy = await adapter.verifyProxy("http://127.0.0.1:3000/api/public/v1/cors-proxy?url={url}");
  assert.equal(badProxy.safe, false);
  assert.equal(badProxy.reachable, false);

  const badSchemeProxy = await adapter.verifyProxy("ftp://proxy.example.com/get");
  assert.equal(badSchemeProxy.safe, false);

  // CDN probe must reject blocked preview-proxy host with INVALID_SOURCE
  await assert.rejects(
    () => adapter.probeCdn("https://ais-dev-huuxdzemgo7ekmtcd74fbq.europe-west2.run.app/live/test.m3u8"),
    (err: unknown) => err instanceof StreamEngineError && err.code === StreamErrorCode.INVALID_SOURCE,
  );

  // Newly wired non-UI Core Stream Engine capabilities
  assert.equal(status.capabilities.posterResolver, true);
  assert.equal(status.capabilities.turkishMediaCrawler, true);
  assert.equal(status.capabilities.tvBroAgent, true);
  assert.equal(status.capabilities.forumCrawler, true);
  assert.equal(status.capabilities.youtubeSearch, true);
  assert.equal(status.capabilities.nomosGuard, true);
  assert.equal(status.capabilities.streamDetector, true);

  const sched = adapter.getSchedulerStatus();
  assert.equal(typeof sched.active, "boolean");

  const tvbro = adapter.getTvBroStatus();
  assert.equal(tvbro.available, true);

  const nomos = adapter.evaluateNomosPolicy("DELETE_STREAM");
  assert.equal(nomos.zeroDeleteEnforced, true);

  const hlsDet = adapter.detectStreamFormat("https://cdn.example.com/live/master.m3u8");
  assert.equal(hlsDet.privateOrLoopback, false);
  assert.ok(hlsDet.detectedType.length > 0);

  const ssrfDet = adapter.detectStreamFormat("http://127.0.0.1:8080/internal.m3u8");
  assert.equal(ssrfDet.privateOrLoopback, true);

  await adapter.dispose();
});
