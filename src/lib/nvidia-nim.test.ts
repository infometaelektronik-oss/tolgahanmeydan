import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_TASK_ROUTING,
  NVIDIA_NIM_CATALOG,
  callNvidiaNimTask,
  getNvidiaNimRoutingStatus,
  resetNvidiaNimCooldownsForTests,
} from "./nvidia-nim.server.ts";

const ENV_KEYS = ["NVIDIA_API_KEY", "NVIDIA_NIM_API_KEY", "NVAPI_KEY"] as const;

function withCleanNvidiaEnv(fn: () => Promise<void> | void) {
  const saved: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  resetNvidiaNimCooldownsForTests();
  const restore = () => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    resetNvidiaNimCooldownsForTests();
  };
  try {
    const out = fn();
    if (out instanceof Promise) return out.finally(restore);
    restore();
  } catch (err) {
    restore();
    throw err;
  }
}

test("All 11 task domains are assigned 11 distinct primary NVIDIA NIM models", () => {
  const routes = Object.values(AI_TASK_ROUTING);
  assert.equal(routes.length, 11);
  const primaries = routes.map((r) => r.primaryModel);
  const uniquePrimaries = new Set(primaries);
  assert.equal(uniquePrimaries.size, 11, `Expected 11 distinct primary models, got: ${primaries.join(", ")}`);
  const catalogIds = new Set(NVIDIA_NIM_CATALOG.map((m) => m.id));
  for (const route of routes) {
    assert.ok(catalogIds.has(route.primaryModel), `Primary model ${route.primaryModel} missing from catalog`);
    for (const fb of route.fallbackModels) {
      assert.ok(catalogIds.has(fb), `Fallback model ${fb} missing from catalog`);
    }
  }
});

test("All 33 NVIDIA NIM catalog models use valid vendor/model identifiers", () => {
  assert.equal(NVIDIA_NIM_CATALOG.length, 33);
  const ids = new Set<string>();
  for (const entry of NVIDIA_NIM_CATALOG) {
    assert.match(entry.id, /^[a-z0-9._-]+\/[a-z0-9._-]+$/i);
    assert.ok(!ids.has(entry.id), `Duplicate model ID in catalog: ${entry.id}`);
    ids.add(entry.id);
  }
});

test("getNvidiaNimRoutingStatus never leaks raw NVIDIA_API_KEY", () => {
  withCleanNvidiaEnv(() => {
    const secret = "nvapi-SUPER-SECRET-SHOULD-NEVER-APPEAR-12345";
    process.env.NVIDIA_API_KEY = secret;
    const status = getNvidiaNimRoutingStatus();
    const serialized = JSON.stringify(status);
    assert.equal(serialized.includes(secret), false);
    assert.equal(status.nvidiaConfigured, true);
    assert.equal(status.provider, "nvidia-nim");
    assert.equal(status.activeGateway, "nvidia-nim-multi-model");
    assert.equal(status.catalogCount, 33);
    assert.equal(status.taskDistribution.length, 11);
  });
});

test("callNvidiaNimTask degrades gracefully without crashing when NVIDIA_API_KEY is missing", async () => {
  await withCleanNvidiaEnv(async () => {
    const res = await callNvidiaNimTask({
      task: "categorize",
      prompt: "Test",
      timeoutMs: 1000,
    });
    assert.equal(res.ok, false);
    assert.equal(res.provider, "none");
    assert.equal(res.text, null);
  });
});

test("HTTP 401/402/403 activates key-scoped cooldown to prevent request storms", async () => {
  const prevFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ detail: "unauthorized" }), { status: 401 });
  }) as typeof fetch;

  try {
    await withCleanNvidiaEnv(async () => {
      process.env.NVIDIA_API_KEY = "nvapi-test-key-401-cooldown";
      const r1 = await callNvidiaNimTask({ task: "epg", prompt: "First", timeoutMs: 2000 });
      assert.equal(r1.ok, false);
      const callsAfterFirst = calls;
      assert.equal(callsAfterFirst, 1);

      const status = getNvidiaNimRoutingStatus();
      assert.equal(status.keyCooldownActive, true);

      const r2 = await callNvidiaNimTask({ task: "categorize", prompt: "Second", timeoutMs: 2000 });
      assert.equal(r2.ok, false);
      assert.equal(calls, callsAfterFirst, "Expected key cooldown to short-circuit second call");
    });
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("HTTP 404/429 caches per-model cooldown and falls back to next model in chain", async () => {
  const prevFetch = globalThis.fetch;
  const hitModels: string[] = [];
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || "{}"));
    const model = String(body.model || "");
    hitModels.push(model);
    if (model === AI_TASK_ROUTING.categorize.primaryModel) {
      return new Response("not found", { status: 404 });
    }
    return new Response(
      JSON.stringify({
        model,
        choices: [{ message: { content: "NVIDIA NIM fallback OK" } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  try {
    await withCleanNvidiaEnv(async () => {
      process.env.NVIDIA_API_KEY = "nvapi-test-key-404-fallback";
      const r1 = await callNvidiaNimTask({ task: "categorize", prompt: "First", timeoutMs: 2000 });
      assert.equal(r1.ok, true);
      assert.equal(r1.provider, "nvidia-nim");
      assert.equal(r1.text, "NVIDIA NIM fallback OK");
      assert.equal(hitModels[0], AI_TASK_ROUTING.categorize.primaryModel);

      const primaryHitsBefore = hitModels.filter((m) => m === AI_TASK_ROUTING.categorize.primaryModel).length;
      const r2 = await callNvidiaNimTask({ task: "categorize", prompt: "Second", timeoutMs: 2000 });
      assert.equal(r2.ok, true);
      const primaryHitsAfter = hitModels.filter((m) => m === AI_TASK_ROUTING.categorize.primaryModel).length;
      assert.equal(primaryHitsAfter, primaryHitsBefore, "Cooled primary model should be skipped on subsequent call");
    });
  } finally {
    globalThis.fetch = prevFetch;
  }
});
