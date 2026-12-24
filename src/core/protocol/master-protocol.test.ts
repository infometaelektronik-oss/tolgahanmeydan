import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpFile = path.join(os.tmpdir(), `nexora-protocol-test-${Date.now()}.json`);
process.env.MASTER_PROTOCOL_STATE_PATH = tmpFile;

const {
  evaluateQuarantineDecision,
  validateAndRecordEnvelope,
  redactSensitiveData,
  resetProtocolStateForTests,
  startGracePeriod,
  updateDeployGate,
  getProtocolStatus,
  RedLineId,
  ProtocolAction,
  ProtocolVerdict,
  ZeroDowntimeGate,
} = await import("./master-protocol.server.ts");

test.after(() => {
  try {
    fs.unlinkSync(tmpFile);
  } catch {}
});

test("Rule 4 blocks quarantine of protected resource without human approval", () => {
  resetProtocolStateForTests();
  const res = evaluateQuarantineDecision({
    target_id: "stream-trt1",
    protected: true,
    human_approved: false,
    quorum_healthy: 0,
    quorum_total: 3,
    readiness_ok: false,
    throughput_pct: 0,
    client_success_rate_pct: 0,
    consecutive_failures: 5,
    failure_window_seconds: 120,
    cluster_failing_pct: 5,
    soft_drain_completed: true,
    observer_network_ok: true,
    observer_dns_ok: true,
    observer_ntp_ok: true,
    observer_control_plane_ok: true,
  });
  assert.equal(res.action, ProtocolAction.NONE);
  assert.equal(res.rule_triggered, RedLineId.RULE_4_PROTECTED_RESOURCE_LOCK);
});

test("Rule 3 freezes bulk quarantine when >=50% cluster appears failing", () => {
  resetProtocolStateForTests();
  const res = evaluateQuarantineDecision({
    target_id: "cluster-node-1",
    cluster_failing_pct: 55,
    quorum_healthy: 0,
    quorum_total: 3,
    readiness_ok: false,
    throughput_pct: 0,
    client_success_rate_pct: 0,
    consecutive_failures: 4,
    failure_window_seconds: 90,
    protected: false,
    human_approved: false,
    soft_drain_completed: true,
    observer_network_ok: true,
    observer_dns_ok: true,
    observer_ntp_ok: true,
    observer_control_plane_ok: true,
  });
  assert.equal(res.action, ProtocolAction.FREEZE);
  assert.equal(res.rule_triggered, RedLineId.RULE_3_CLUSTER_CIRCUIT_BREAKER);
  assert.equal(res.zero_downtime_gate, ZeroDowntimeGate.HOLD);
});

test("Observer self-check failure triggers OBSERVER_FAULT and FREEZE", () => {
  resetProtocolStateForTests();
  const res = evaluateQuarantineDecision({
    target_id: "stream-a",
    observer_dns_ok: false,
    quorum_healthy: 0,
    quorum_total: 3,
    readiness_ok: false,
    throughput_pct: 0,
    client_success_rate_pct: 0,
    consecutive_failures: 5,
    failure_window_seconds: 120,
    cluster_failing_pct: 10,
    protected: false,
    human_approved: false,
    soft_drain_completed: true,
    observer_network_ok: true,
    observer_ntp_ok: true,
    observer_control_plane_ok: true,
  });
  assert.equal(res.action, ProtocolAction.FREEZE);
  assert.equal(res.verdict, ProtocolVerdict.OBSERVER_FAULT);
});

test("Rule 5 grace period blocks quarantine during first 180s", () => {
  resetProtocolStateForTests();
  startGracePeriod("test deploy", 180);
  const res = evaluateQuarantineDecision({
    target_id: "stream-b",
    quorum_healthy: 0,
    quorum_total: 3,
    readiness_ok: false,
    throughput_pct: 0,
    client_success_rate_pct: 0,
    consecutive_failures: 5,
    failure_window_seconds: 120,
    cluster_failing_pct: 5,
    protected: false,
    human_approved: false,
    soft_drain_completed: true,
    observer_network_ok: true,
    observer_dns_ok: true,
    observer_ntp_ok: true,
    observer_control_plane_ok: true,
  });
  assert.equal(res.action, ProtocolAction.MONITOR);
  assert.equal(res.grace_period_active, true);
  assert.equal(res.rule_triggered, RedLineId.RULE_5_GRACE_PERIOD_180S);
});

test("Data Exchange Envelope validates v2.0.0 schema, redacts secrets, deduplicates, and routes invalid payloads to DLQ", () => {
  resetProtocolStateForTests();
  const bad = validateAndRecordEnvelope({
    schema_version: "1.0.0",
    source_module: "ui",
    payload: { token: "sk-1234567890abcdefghijklmnop" },
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.statusCode, 422);
  assert.equal((bad.dlqEntry?.redacted_preview as any)?.payload?.token, "[REDACTED]");

  const goodInput = {
    schema_version: "2.0.0",
    correlation_id: "11111111-2222-4333-8444-555555555555",
    idempotency_key: "op-key-001",
    timestamp: new Date().toISOString(),
    source_module: "self_healing",
    target_module: "stream_engine",
    payload_type: "HEALTH_EVENT",
    payload: { ok: true, apiKey: "AIzaSySecret12345678901234567890" },
  };
  const first = validateAndRecordEnvelope(goodInput);
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.envelope?.payload.apiKey, "[REDACTED]");

  const dup = validateAndRecordEnvelope(goodInput);
  assert.equal(dup.ok, true);
  assert.equal(dup.duplicate, true);
});

test("Zero-downtime deploy gate supports Canary advance, hold, and rollback", () => {
  resetProtocolStateForTests();
  const hold = updateDeployGate({ action: "ADVANCE", healthCheckOk: false });
  assert.equal(hold.zeroDowntime.gate, ZeroDowntimeGate.HOLD);

  const rolled = updateDeployGate({ action: "ROLLBACK" });
  assert.equal(rolled.zeroDowntime.gate, ZeroDowntimeGate.ROLLBACK);
  assert.equal(rolled.zeroDowntime.currentStagePct, 5);

  const next = updateDeployGate({ action: "ADVANCE", healthCheckOk: true });
  assert.equal(next.zeroDowntime.gate, ZeroDowntimeGate.PASSED);
  assert.equal(next.zeroDowntime.currentStagePct, 25);

  const status = getProtocolStatus([]);
  assert.equal(status.redLines.length, 6);
  const redacted = redactSensitiveData({ bearer: "Bearer abcdef1234567890" }) as { bearer: string };
  assert.equal(redacted.bearer, "[REDACTED]");
});
