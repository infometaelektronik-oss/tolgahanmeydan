import assert from "node:assert/strict";
import test from "node:test";
import { AI_TASK_ROUTING, callOpenRouterTask, getOpenRouterRoutingStatus, type AiTaskDomain } from "./openrouter.server.ts";

test("All 10 OpenRouter flagship task workflows are configured with distinct primary and fallback models", () => {
  const expectedDomains: AiTaskDomain[] = [
    "quarantine",
    "categorize",
    "stream_health",
    "vision",
    "epg",
    "dubbing",
    "metadata",
    "security_audit",
    "executive_summary",
    "assistant_ops",
  ];

  for (const domain of expectedDomains) {
    const spec = AI_TASK_ROUTING[domain];
    assert.ok(spec, `Missing routing spec for ${domain}`);
    assert.ok(spec.primaryModel.includes("/"), `Primary model for ${domain} must be an OpenRouter vendor/model ID`);
    assert.ok(spec.fallbackModels.length >= 2, `Fallback chain for ${domain} must have >= 2 models`);
  }

  // Distinct multi-vendor flagship diversity across critical responsibilities
  assert.equal(AI_TASK_ROUTING.quarantine.primaryModel, "anthropic/claude-sonnet-4");
  assert.equal(AI_TASK_ROUTING.categorize.primaryModel, "openai/gpt-4.1");
  assert.equal(AI_TASK_ROUTING.stream_health.primaryModel, "google/gemini-2.5-pro");
  assert.equal(AI_TASK_ROUTING.epg.primaryModel, "deepseek/deepseek-r1");
  assert.equal(AI_TASK_ROUTING.executive_summary.primaryModel, "x-ai/grok-3");
});

test("getOpenRouterRoutingStatus never leaks raw API keys and summarizes all workflows", () => {
  const prevOr = process.env.OPENROUTER_API_KEY;
  try {
    process.env.OPENROUTER_API_KEY = "sk-or-v1-secret-should-never-appear";
    const status = getOpenRouterRoutingStatus();
    assert.equal(status.ok, true);
    assert.equal(status.openRouterConfigured, true);
    assert.equal(status.activeGateway, "openrouter-multi-flagship");
    assert.equal(status.taskDistribution.length, 10);
    const serialized = JSON.stringify(status);
    assert.equal(serialized.includes("sk-or-v1-secret"), false);
  } finally {
    if (prevOr === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prevOr;
  }
});

test("callOpenRouterTask degrades gracefully without crashing when neither key is set", async () => {
  const prevOr = process.env.OPENROUTER_API_KEY;
  const prevGem = process.env.GEMINI_API_KEY;
  try {
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPEN_ROUTER_API_KEY;
    delete process.env.OPENROUTER_KEY;
    delete process.env.GEMINI_API_KEY;

    const res = await callOpenRouterTask({
      task: "quarantine",
      prompt: "Test graceful degradation",
      timeoutMs: 2000,
    });
    assert.equal(res.ok, false);
    assert.equal(res.provider, "none");
    assert.equal(res.task, "quarantine");
  } finally {
    if (prevOr === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prevOr;
    if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGem;
  }
});
