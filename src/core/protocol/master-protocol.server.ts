import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export const MASTER_PROTOCOL_VERSION = "2.0.0";
export const GRACE_PERIOD_SECONDS = 180;
export const QUARANTINE_TTL_SECONDS = 600;
export const DEBOUNCE_WINDOW_SECONDS = 60;
export const DEBOUNCE_FAIL_THRESHOLD = 3;
export const ACTIVE_TRAFFIC_THRESHOLD_PCT = 15;
export const CLUSTER_FREEZE_THRESHOLD_PCT = 50;

export const CANARY_STAGES = [5, 25, 50, 100] as const;
export type CanaryStage = (typeof CANARY_STAGES)[number];

export const RedLineId = {
  RULE_1_NO_SINGLE_ERROR_QUARANTINE: "RULE_1_NO_SINGLE_ERROR_QUARANTINE",
  RULE_2_ACTIVE_TRAFFIC_PROTECTION: "RULE_2_ACTIVE_TRAFFIC_PROTECTION",
  RULE_3_CLUSTER_CIRCUIT_BREAKER: "RULE_3_CLUSTER_CIRCUIT_BREAKER",
  RULE_4_PROTECTED_RESOURCE_LOCK: "RULE_4_PROTECTED_RESOURCE_LOCK",
  RULE_5_GRACE_PERIOD_180S: "RULE_5_GRACE_PERIOD_180S",
  RULE_6_SOFT_DRAIN_REQUIRED: "RULE_6_SOFT_DRAIN_REQUIRED",
} as const;
export type RedLineId = (typeof RedLineId)[keyof typeof RedLineId];

export const ProtocolAction = {
  NONE: "NONE",
  MONITOR: "MONITOR",
  SOFT_HEAL: "SOFT_HEAL",
  QUARANTINE: "QUARANTINE",
  ROLLBACK: "ROLLBACK",
  FREEZE: "FREEZE",
} as const;
export type ProtocolAction = (typeof ProtocolAction)[keyof typeof ProtocolAction];

export const ProtocolVerdict = {
  HEALTHY: "HEALTHY",
  SUSPECT: "SUSPECT",
  CONFIRMED_FAILED: "CONFIRMED_FAILED",
  OBSERVER_FAULT: "OBSERVER_FAULT",
} as const;
export type ProtocolVerdict = (typeof ProtocolVerdict)[keyof typeof ProtocolVerdict];

export const ZeroDowntimeGate = {
  PASSED: "PASSED",
  HOLD: "HOLD",
  ROLLBACK: "ROLLBACK",
} as const;
export type ZeroDowntimeGate = (typeof ZeroDowntimeGate)[keyof typeof ZeroDowntimeGate];

export const DataExchangeEnvelopeSchema = z.object({
  schema_version: z.literal(MASTER_PROTOCOL_VERSION),
  correlation_id: z.string().min(8).max(128),
  idempotency_key: z.string().min(4).max(160),
  timestamp: z.string().datetime({ offset: true }),
  source_module: z.enum(["kurallar", "self_healing", "stream_engine", "ui"]),
  target_module: z.string().min(1).max(120),
  payload_type: z.enum(["HEALTH_EVENT", "RULE_EVALUATION", "DEPLOY_GATE", "AUDIT_LOG"]),
  payload: z.record(z.string(), z.unknown()),
  validation_status: z.enum(["VALID", "REJECTED_DLQ"]).optional(),
});

export type DataExchangeEnvelope = z.infer<typeof DataExchangeEnvelopeSchema>;

export const GateEvaluationInputSchema = z.object({
  target_id: z.string().min(1).max(200),
  correlation_id: z.string().min(4).max(128).optional(),
  quorum_healthy: z.number().int().min(0).max(10).default(3),
  quorum_total: z.number().int().min(3).max(10).default(3),
  readiness_ok: z.boolean().default(true),
  throughput_pct: z.number().min(0).max(1000).default(100),
  client_success_rate_pct: z.number().min(0).max(100).default(100),
  consecutive_failures: z.number().int().min(0).max(1000).default(0),
  failure_window_seconds: z.number().min(0).max(86400).default(0),
  cluster_failing_pct: z.number().min(0).max(100).default(0),
  protected: z.boolean().default(false),
  human_approved: z.boolean().default(false),
  soft_drain_completed: z.boolean().default(false),
  observer_network_ok: z.boolean().default(true),
  observer_dns_ok: z.boolean().default(true),
  observer_ntp_ok: z.boolean().default(true),
  observer_control_plane_ok: z.boolean().default(true),
});

export type GateEvaluationInput = z.infer<typeof GateEvaluationInputSchema>;

export interface ProtocolAuditLogEntry {
  timestamp: string;
  correlation_id: string;
  target_id: string;
  action: ProtocolAction;
  verdict: ProtocolVerdict;
  quorum_passed: string;
  active_traffic_detected: boolean;
  grace_period_active: boolean;
  rule_triggered: RedLineId | "NONE";
  reversible_ttl_seconds: number;
  zero_downtime_gate: ZeroDowntimeGate;
  evidence_summary: string;
}

export interface DlqEntry {
  id: string;
  timestamp: string;
  correlation_id: string;
  source_module: string;
  payload_type: string;
  error_code: string;
  issues: string[];
  redacted_preview: unknown;
}

export interface RedLineStatus {
  id: RedLineId;
  order: number;
  title: string;
  description: string;
  triggerCount: number;
  lastTriggeredAt: string | null;
}

export interface PersistedProtocolState {
  schemaVersion: string;
  deployStartedAt: string;
  gracePeriodUntil: string;
  freezeActive: boolean;
  freezeReason: string | null;
  canaryStage: CanaryStage;
  deployStrategy: "CANARY" | "BLUE_GREEN";
  zeroDowntimeGate: ZeroDowntimeGate;
  lastRollbackAt: string | null;
  lastDeployCheckAt: string | null;
  totalEnvelopesValid: number;
  totalEnvelopesRejected: number;
  seenIdempotencyKeys: string[];
  redLineCounts: Record<RedLineId, { count: number; lastTriggeredAt: string | null }>;
  lastGateSnapshot: {
    quorum: { ok: boolean; ratio: string; detail: string };
    crossSignal: { ok: boolean; detail: string };
    debounce: { ok: boolean; detail: string };
    observer: { ok: boolean; detail: string };
    evaluatedAt: string;
  };
  dlq: DlqEntry[];
  auditLogs: ProtocolAuditLogEntry[];
}

const RED_LINE_CATALOG: Omit<RedLineStatus, "triggerCount" | "lastTriggeredAt">[] = [
  {
    id: RedLineId.RULE_1_NO_SINGLE_ERROR_QUARANTINE,
    order: 1,
    title: "Tekil Hata ile Karantina Yasağı",
    description: "Tekil timeout, 5xx veya anlık hata ile kaynak karantinaya alınamaz.",
  },
  {
    id: RedLineId.RULE_2_ACTIVE_TRAFFIC_PROTECTION,
    order: 2,
    title: "Aktif Trafik Koruması",
    description: "Taban çizginin %15 üzerinde aktif trafik taşıyan yayın karantinaya alınamaz.",
  },
  {
    id: RedLineId.RULE_3_CLUSTER_CIRCUIT_BREAKER,
    order: 3,
    title: "Küme Devre Kesici",
    description: "Kümenin %50 veya üzeri hatalı görünüyorsa toplu karantina dondurulur (FREEZE).",
  },
  {
    id: RedLineId.RULE_4_PROTECTED_RESOURCE_LOCK,
    order: 4,
    title: "Korumalı Kaynak Kilidi",
    description: "protected: true etiketli kaynaklara insan onayı olmadan müdahale edilemez.",
  },
  {
    id: RedLineId.RULE_5_GRACE_PERIOD_180S,
    order: 5,
    title: "180 Saniye Grace Period",
    description: "Yeni dağıtım veya bakım sonrası ilk 180 saniye otomatik karantina devre dışıdır.",
  },
  {
    id: RedLineId.RULE_6_SOFT_DRAIN_REQUIRED,
    order: 6,
    title: "Soft-Drain Zorunluluğu",
    description: "Tam karantinadan önce kademeli trafik azaltma (soft-drain) tamamlanmalıdır.",
  },
];

const SENSITIVE_KEY_PATTERN =
  /(pass(word|code)?|secret|token|api[-_]?key|auth(orization)?|cookie|credential|private[-_]?key|session)/i;
const SENSITIVE_VALUE_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._\-+/=]{8,}/gi,
  /\bAIza[0-9A-Za-z\-_]{20,}\b/g,
  /\bsk-[0-9A-Za-z\-_]{16,}\b/g,
  /\bgh[pousr]_[0-9A-Za-z]{20,}\b/g,
];

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[MAX_DEPTH]";
  if (typeof value === "string") {
    let out = value;
    for (const pat of SENSITIVE_VALUE_PATTERNS) {
      out = out.replace(pat, "[REDACTED]");
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
      out[k] = SENSITIVE_KEY_PATTERN.test(k) ? "[REDACTED]" : redactSensitiveData(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function isRetryableError(err: unknown): boolean {
  const status = Number((err as { status?: number; statusCode?: number })?.status ?? (err as { statusCode?: number })?.statusCode ?? 0);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
  if (status >= 500 || status === 408 || status === 429) return true;
  const code = String((err as { code?: string })?.code ?? "");
  return ["ETIMEDOUT", "ECONNRESET", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"].includes(code);
}

export async function withProtocolRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {},
): Promise<T> {
  const maxAttempts = Math.min(3, Math.max(1, options.maxAttempts ?? 3));
  const baseDelayMs = Math.min(2000, Math.max(10, options.baseDelayMs ?? 150));
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isRetryableError(err)) throw err;
      const jitter = Math.floor(Math.random() * baseDelayMs);
      const delay = baseDelayMs * 2 ** (attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

function emptyRedLineCounts(): PersistedProtocolState["redLineCounts"] {
  return {
    [RedLineId.RULE_1_NO_SINGLE_ERROR_QUARANTINE]: { count: 0, lastTriggeredAt: null },
    [RedLineId.RULE_2_ACTIVE_TRAFFIC_PROTECTION]: { count: 0, lastTriggeredAt: null },
    [RedLineId.RULE_3_CLUSTER_CIRCUIT_BREAKER]: { count: 0, lastTriggeredAt: null },
    [RedLineId.RULE_4_PROTECTED_RESOURCE_LOCK]: { count: 0, lastTriggeredAt: null },
    [RedLineId.RULE_5_GRACE_PERIOD_180S]: { count: 0, lastTriggeredAt: null },
    [RedLineId.RULE_6_SOFT_DRAIN_REQUIRED]: { count: 0, lastTriggeredAt: null },
  };
}

function getStateFilePath(): string {
  const custom = process.env.MASTER_PROTOCOL_STATE_PATH?.trim();
  if (custom) {
    return path.isAbsolute(custom) ? custom : path.resolve(process.cwd(), custom);
  }
  return path.join(path.resolve(process.cwd(), "data"), "master-protocol-state.json");
}

function createInitialState(now = Date.now()): PersistedProtocolState {
  const iso = new Date(now).toISOString();
  const graceUntil = new Date(now + GRACE_PERIOD_SECONDS * 1000).toISOString();
  return {
    schemaVersion: MASTER_PROTOCOL_VERSION,
    deployStartedAt: iso,
    gracePeriodUntil: graceUntil,
    freezeActive: false,
    freezeReason: null,
    canaryStage: 100,
    deployStrategy: "CANARY",
    zeroDowntimeGate: ZeroDowntimeGate.PASSED,
    lastRollbackAt: null,
    lastDeployCheckAt: iso,
    totalEnvelopesValid: 0,
    totalEnvelopesRejected: 0,
    seenIdempotencyKeys: [],
    redLineCounts: emptyRedLineCounts(),
    lastGateSnapshot: {
      quorum: { ok: true, ratio: "3/3", detail: "3 bağımsız gözlem noktası sağlıklı." },
      crossSignal: { ok: true, detail: "Readiness, trafik ve başarı oranı tutarlı." },
      debounce: { ok: true, detail: "60 sn içinde 3 ardışık başarısızlık yok." },
      observer: { ok: true, detail: "Ağ, DNS, NTP ve kontrol düzlemi erişilebilir." },
      evaluatedAt: iso,
    },
    dlq: [],
    auditLogs: [],
  };
}

let cachedState: PersistedProtocolState | null = null;

function loadProtocolState(): PersistedProtocolState {
  if (cachedState) return cachedState;
  const filePath = getStateFilePath();
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<PersistedProtocolState>;
      const base = createInitialState();
      cachedState = {
        ...base,
        ...parsed,
        redLineCounts: { ...emptyRedLineCounts(), ...(parsed.redLineCounts || {}) },
        seenIdempotencyKeys: Array.isArray(parsed.seenIdempotencyKeys) ? parsed.seenIdempotencyKeys.slice(-500) : [],
        dlq: Array.isArray(parsed.dlq) ? parsed.dlq.slice(0, 100) : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs.slice(0, 200) : [],
        lastGateSnapshot: parsed.lastGateSnapshot || base.lastGateSnapshot,
      };
      // Reset grace period automatically on fresh server start so Rule 5 is genuinely live after deploy
      const nowIso = new Date().toISOString();
      if (process.env.NODE_ENV === "production") {
        cachedState.deployStartedAt = nowIso;
        cachedState.gracePeriodUntil = new Date(Date.now() + GRACE_PERIOD_SECONDS * 1000).toISOString();
      }
      return cachedState;
    } catch {
      // Corrupt state falls back cleanly
    }
  }
  cachedState = createInitialState();
  saveProtocolState(cachedState);
  return cachedState;
}

function saveProtocolState(state: PersistedProtocolState): void {
  const filePath = getStateFilePath();
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Do not crash serving requests if disk is read-only
  }
}

export function resetProtocolStateForTests(): void {
  cachedState = createInitialState();
}

export function getGraceRemainingSeconds(state = loadProtocolState(), now = Date.now()): number {
  const untilMs = Date.parse(state.gracePeriodUntil);
  if (!Number.isFinite(untilMs)) return 0;
  return Math.max(0, Math.ceil((untilMs - now) / 1000));
}

function recordRedLine(state: PersistedProtocolState, ruleId: RedLineId, nowIso: string): void {
  const entry = state.redLineCounts[ruleId] || { count: 0, lastTriggeredAt: null };
  state.redLineCounts[ruleId] = {
    count: entry.count + 1,
    lastTriggeredAt: nowIso,
  };
}

function pushAuditLog(state: PersistedProtocolState, log: ProtocolAuditLogEntry): void {
  const sanitized: ProtocolAuditLogEntry = {
    ...log,
    evidence_summary: String(redactSensitiveData(log.evidence_summary)),
  };
  state.auditLogs.unshift(sanitized);
  if (state.auditLogs.length > 200) state.auditLogs.length = 200;
}

export function evaluateQuarantineDecision(rawInput: GateEvaluationInput): ProtocolAuditLogEntry {
  const input = GateEvaluationInputSchema.parse(rawInput);
  const state = loadProtocolState();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const correlationId = input.correlation_id || crypto.randomUUID();

  const quorumPassedRatio = `${input.quorum_healthy}/${input.quorum_total}`;
  const quorumHealthy = input.quorum_healthy / input.quorum_total >= 2 / 3;
  const activeTrafficDetected = input.throughput_pct > ACTIVE_TRAFFIC_THRESHOLD_PCT;
  const graceRemaining = getGraceRemainingSeconds(state, now);
  const graceActive = graceRemaining > 0;
  const observerHealthy =
    input.observer_network_ok &&
    input.observer_dns_ok &&
    input.observer_ntp_ok &&
    input.observer_control_plane_ok;
  const debouncePassed =
    input.consecutive_failures >= DEBOUNCE_FAIL_THRESHOLD &&
    input.failure_window_seconds >= DEBOUNCE_WINDOW_SECONDS;
  const crossSignalFailed =
    !input.readiness_ok && !activeTrafficDetected && input.client_success_rate_pct < 50;

  let action: ProtocolAction = ProtocolAction.NONE;
  let verdict: ProtocolVerdict = ProtocolVerdict.HEALTHY;
  let ruleTriggered: RedLineId | "NONE" = "NONE";
  let evidence = "Tüm doğrulama kapıları sağlıklı; müdahale gerekmiyor.";
  let zeroDowntimeGate: ZeroDowntimeGate = state.zeroDowntimeGate;

  // Stage D: Observer Self-Check (FREEZE if observer is unhealthy)
  if (!observerHealthy) {
    action = ProtocolAction.FREEZE;
    verdict = ProtocolVerdict.OBSERVER_FAULT;
    state.freezeActive = true;
    state.freezeReason = "Gözlemci self-check başarısız (ağ/DNS/NTP/kontrol düzlemi).";
    zeroDowntimeGate = ZeroDowntimeGate.HOLD;
    evidence = "Gözlemci kendi ağ/DNS/NTP/kontrol düzlemi erişimini doğrulayamadı; karantina donduruldu.";
  } else if (input.cluster_failing_pct >= CLUSTER_FREEZE_THRESHOLD_PCT) {
    // Red Line 3: Cluster Circuit Breaker (>=50%)
    action = ProtocolAction.FREEZE;
    verdict = ProtocolVerdict.SUSPECT;
    ruleTriggered = RedLineId.RULE_3_CLUSTER_CIRCUIT_BREAKER;
    state.freezeActive = true;
    state.freezeReason = `Kümenin %${input.cluster_failing_pct.toFixed(0)}'i hatalı görünüyor.`;
    zeroDowntimeGate = ZeroDowntimeGate.HOLD;
    recordRedLine(state, RedLineId.RULE_3_CLUSTER_CIRCUIT_BREAKER, nowIso);
    evidence = `Küme hata oranı %${input.cluster_failing_pct.toFixed(0)} (>= %50 eşiği); toplu karantina donduruldu.`;
  } else if (input.protected && !input.human_approved) {
    // Red Line 4: Protected Resource Lock
    action = ProtocolAction.NONE;
    verdict = ProtocolVerdict.SUSPECT;
    ruleTriggered = RedLineId.RULE_4_PROTECTED_RESOURCE_LOCK;
    recordRedLine(state, RedLineId.RULE_4_PROTECTED_RESOURCE_LOCK, nowIso);
    evidence = "Kaynak protected: true olarak kilitli; insan onayı olmadan müdahale yasak.";
  } else if (graceActive && (input.consecutive_failures > 0 || !input.readiness_ok || input.quorum_healthy < input.quorum_total)) {
    // Red Line 5: Grace Period (180s)
    action = ProtocolAction.MONITOR;
    verdict = ProtocolVerdict.SUSPECT;
    ruleTriggered = RedLineId.RULE_5_GRACE_PERIOD_180S;
    recordRedLine(state, RedLineId.RULE_5_GRACE_PERIOD_180S, nowIso);
    evidence = `Yeni dağıtım/bakım Grace Period aktif (${graceRemaining} sn kaldı); karantina yasak.`;
  } else if (activeTrafficDetected && (input.consecutive_failures > 0 || !input.readiness_ok || input.quorum_healthy < input.quorum_total)) {
    // Red Line 2: Active Traffic Protection (>15% baseline)
    action = ProtocolAction.NONE;
    verdict = quorumHealthy ? ProtocolVerdict.HEALTHY : ProtocolVerdict.SUSPECT;
    ruleTriggered = RedLineId.RULE_2_ACTIVE_TRAFFIC_PROTECTION;
    recordRedLine(state, RedLineId.RULE_2_ACTIVE_TRAFFIC_PROTECTION, nowIso);
    evidence = `Aktif trafik tespit edildi (%${input.throughput_pct.toFixed(0)} > %15 taban çizgi); yayın korunuyor.`;
  } else if (quorumHealthy && (input.consecutive_failures > 0 || !input.readiness_ok)) {
    // Stage A: Quorum >= 2/3 -> Fail-Open for Healthy Streams
    action = ProtocolAction.NONE;
    verdict = ProtocolVerdict.HEALTHY;
    ruleTriggered = RedLineId.RULE_1_NO_SINGLE_ERROR_QUARANTINE;
    recordRedLine(state, RedLineId.RULE_1_NO_SINGLE_ERROR_QUARANTINE, nowIso);
    evidence = `Quorum ${quorumPassedRatio} sağlıklı (>=2/3); tekil hata ile karantina yasak.`;
  } else if (!quorumHealthy && !debouncePassed) {
    // Stage C + Red Line 1: Debounce & Hysteresis (3 fails within >=60s)
    action = ProtocolAction.MONITOR;
    verdict = ProtocolVerdict.SUSPECT;
    ruleTriggered = RedLineId.RULE_1_NO_SINGLE_ERROR_QUARANTINE;
    recordRedLine(state, RedLineId.RULE_1_NO_SINGLE_ERROR_QUARANTINE, nowIso);
    evidence = `Debounce tamamlanmadı (${input.consecutive_failures}/${DEBOUNCE_FAIL_THRESHOLD} hata, ${input.failure_window_seconds}/${DEBOUNCE_WINDOW_SECONDS} sn); izlemede tutuluyor.`;
  } else if (!quorumHealthy && debouncePassed && crossSignalFailed && !input.soft_drain_completed) {
    // Red Line 6: Soft-Drain before full quarantine
    action = ProtocolAction.SOFT_HEAL;
    verdict = ProtocolVerdict.CONFIRMED_FAILED;
    ruleTriggered = RedLineId.RULE_6_SOFT_DRAIN_REQUIRED;
    recordRedLine(state, RedLineId.RULE_6_SOFT_DRAIN_REQUIRED, nowIso);
    evidence = "Tam çöküş doğrulandı; tam karantinadan önce Soft-Drain ve yumuşak onarım uygulanıyor.";
  } else if (!quorumHealthy && debouncePassed && crossSignalFailed && input.soft_drain_completed) {
    // Confirmed failure after all 4 gates + soft-drain completed -> reversible quarantine (TTL 600s)
    action = ProtocolAction.QUARANTINE;
    verdict = ProtocolVerdict.CONFIRMED_FAILED;
    zeroDowntimeGate = ZeroDowntimeGate.HOLD;
    evidence = "4 aşamalı kapı ve Soft-Drain tamamlandı; 10 dk (600 sn) geri alınabilir karantina uygulandı.";
  }

  state.lastGateSnapshot = {
    quorum: {
      ok: quorumHealthy,
      ratio: quorumPassedRatio,
      detail: quorumHealthy
        ? `Quorum ${quorumPassedRatio} sağlıklı (>= 2/3).`
        : `Quorum düşük (${quorumPassedRatio}).`,
    },
    crossSignal: {
      ok: !crossSignalFailed,
      detail: crossSignalFailed
        ? "Readiness kapalı, trafik yok ve başarı oranı %50 altında."
        : `Trafik %${input.throughput_pct.toFixed(0)} · İstemci başarısı %${input.client_success_rate_pct.toFixed(0)}.`,
    },
    debounce: {
      ok: !debouncePassed,
      detail: `${input.consecutive_failures}/${DEBOUNCE_FAIL_THRESHOLD} ardışık hata · ${input.failure_window_seconds} sn pencere.`,
    },
    observer: {
      ok: observerHealthy,
      detail: observerHealthy
        ? "Ağ, DNS, NTP ve kontrol düzlemi doğrulandı."
        : "Gözlemci bağlantı denetiminde sorun tespit edildi (FREEZE).",
    },
    evaluatedAt: nowIso,
  };

  const entry: ProtocolAuditLogEntry = {
    timestamp: nowIso,
    correlation_id: correlationId,
    target_id: input.target_id,
    action,
    verdict,
    quorum_passed: quorumPassedRatio,
    active_traffic_detected: activeTrafficDetected,
    grace_period_active: graceActive,
    rule_triggered: ruleTriggered,
    reversible_ttl_seconds: action === ProtocolAction.QUARANTINE ? QUARANTINE_TTL_SECONDS : 0,
    zero_downtime_gate: zeroDowntimeGate,
    evidence_summary: evidence,
  };

  pushAuditLog(state, entry);
  saveProtocolState(state);
  return entry;
}

export function validateAndRecordEnvelope(rawPayload: unknown): {
  ok: boolean;
  statusCode: number;
  envelope?: DataExchangeEnvelope;
  duplicate?: boolean;
  dlqEntry?: DlqEntry;
  errorCode?: string;
  issues?: string[];
} {
  const state = loadProtocolState();
  const nowIso = new Date().toISOString();
  const parsed = DataExchangeEnvelopeSchema.safeParse(rawPayload);

  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "root"}: ${i.message}`);
    const obj = rawPayload && typeof rawPayload === "object" ? (rawPayload as Record<string, unknown>) : {};
    const correlationId = typeof obj.correlation_id === "string" ? obj.correlation_id : crypto.randomUUID();
    const dlqEntry: DlqEntry = {
      id: crypto.randomUUID(),
      timestamp: nowIso,
      correlation_id: correlationId,
      source_module: typeof obj.source_module === "string" ? obj.source_module : "unknown",
      payload_type: typeof obj.payload_type === "string" ? obj.payload_type : "unknown",
      error_code: "SCHEMA_VALIDATION_FAILED",
      issues,
      redacted_preview: redactSensitiveData(rawPayload),
    };
    state.totalEnvelopesRejected += 1;
    state.dlq.unshift(dlqEntry);
    if (state.dlq.length > 100) state.dlq.length = 100;
    pushAuditLog(state, {
      timestamp: nowIso,
      correlation_id: correlationId,
      target_id: typeof obj.target_module === "string" ? obj.target_module : "envelope_validator",
      action: ProtocolAction.MONITOR,
      verdict: ProtocolVerdict.SUSPECT,
      quorum_passed: state.lastGateSnapshot.quorum.ratio,
      active_traffic_detected: false,
      grace_period_active: getGraceRemainingSeconds(state) > 0,
      rule_triggered: "NONE",
      reversible_ttl_seconds: 0,
      zero_downtime_gate: state.zeroDowntimeGate,
      evidence_summary: `Şema dışı veri zarfı DLQ kuyruğuna alındı (${issues.length} hata).`,
    });
    saveProtocolState(state);
    return {
      ok: false,
      statusCode: 422,
      errorCode: "SCHEMA_VALIDATION_FAILED",
      issues,
      dlqEntry,
    };
  }

  const env: DataExchangeEnvelope = {
    ...parsed.data,
    payload: redactSensitiveData(parsed.data.payload) as Record<string, unknown>,
    validation_status: "VALID",
  };

  if (state.seenIdempotencyKeys.includes(env.idempotency_key)) {
    return { ok: true, statusCode: 200, duplicate: true, envelope: env };
  }

  state.seenIdempotencyKeys.push(env.idempotency_key);
  if (state.seenIdempotencyKeys.length > 500) {
    state.seenIdempotencyKeys = state.seenIdempotencyKeys.slice(-500);
  }
  state.totalEnvelopesValid += 1;

  pushAuditLog(state, {
    timestamp: nowIso,
    correlation_id: env.correlation_id,
    target_id: env.target_module,
    action: ProtocolAction.NONE,
    verdict: ProtocolVerdict.HEALTHY,
    quorum_passed: state.lastGateSnapshot.quorum.ratio,
    active_traffic_detected: false,
    grace_period_active: getGraceRemainingSeconds(state) > 0,
    rule_triggered: "NONE",
    reversible_ttl_seconds: 0,
    zero_downtime_gate: state.zeroDowntimeGate,
    evidence_summary: `${env.source_module} -> ${env.target_module} [${env.payload_type}] şema doğrulaması geçti.`,
  });
  saveProtocolState(state);
  return { ok: true, statusCode: 200, duplicate: false, envelope: env };
}

export function startGracePeriod(reason = "Manuel bakım / dağıtım penceresi", durationSeconds = GRACE_PERIOD_SECONDS) {
  const state = loadProtocolState();
  const safeSeconds = Math.min(1800, Math.max(30, Math.floor(durationSeconds)));
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  state.deployStartedAt = nowIso;
  state.gracePeriodUntil = new Date(now + safeSeconds * 1000).toISOString();
  state.freezeActive = false;
  state.freezeReason = null;
  recordRedLine(state, RedLineId.RULE_5_GRACE_PERIOD_180S, nowIso);
  pushAuditLog(state, {
    timestamp: nowIso,
    correlation_id: crypto.randomUUID(),
    target_id: "cluster-deployment",
    action: ProtocolAction.MONITOR,
    verdict: ProtocolVerdict.HEALTHY,
    quorum_passed: state.lastGateSnapshot.quorum.ratio,
    active_traffic_detected: true,
    grace_period_active: true,
    rule_triggered: RedLineId.RULE_5_GRACE_PERIOD_180S,
    reversible_ttl_seconds: 0,
    zero_downtime_gate: state.zeroDowntimeGate,
    evidence_summary: `${safeSeconds} sn Grace Period başlatıldı: ${String(redactSensitiveData(reason)).slice(0, 120)}`,
  });
  saveProtocolState(state);
  return getProtocolStatus();
}

export function updateDeployGate(input: {
  action: "ADVANCE" | "ROLLBACK" | "SET_STRATEGY" | "UNFREEZE";
  strategy?: "CANARY" | "BLUE_GREEN";
  healthCheckOk?: boolean;
}) {
  const state = loadProtocolState();
  const nowIso = new Date().toISOString();
  state.lastDeployCheckAt = nowIso;

  if (input.action === "SET_STRATEGY" && input.strategy) {
    state.deployStrategy = input.strategy;
  } else if (input.action === "UNFREEZE") {
    state.freezeActive = false;
    state.freezeReason = null;
    state.zeroDowntimeGate = ZeroDowntimeGate.PASSED;
    pushAuditLog(state, {
      timestamp: nowIso,
      correlation_id: crypto.randomUUID(),
      target_id: "cluster-circuit-breaker",
      action: ProtocolAction.NONE,
      verdict: ProtocolVerdict.HEALTHY,
      quorum_passed: state.lastGateSnapshot.quorum.ratio,
      active_traffic_detected: true,
      grace_period_active: getGraceRemainingSeconds(state) > 0,
      rule_triggered: "NONE",
      reversible_ttl_seconds: 0,
      zero_downtime_gate: state.zeroDowntimeGate,
      evidence_summary: "Devre kesici (FREEZE) yönetici onayıyla kaldırıldı.",
    });
  } else if (input.action === "ROLLBACK") {
    state.canaryStage = 5;
    state.zeroDowntimeGate = ZeroDowntimeGate.ROLLBACK;
    state.lastRollbackAt = nowIso;
    pushAuditLog(state, {
      timestamp: nowIso,
      correlation_id: crypto.randomUUID(),
      target_id: "zero-downtime-deploy",
      action: ProtocolAction.ROLLBACK,
      verdict: ProtocolVerdict.CONFIRMED_FAILED,
      quorum_passed: state.lastGateSnapshot.quorum.ratio,
      active_traffic_detected: true,
      grace_period_active: getGraceRemainingSeconds(state) > 0,
      rule_triggered: "NONE",
      reversible_ttl_seconds: 0,
      zero_downtime_gate: ZeroDowntimeGate.ROLLBACK,
      evidence_summary: "Hata/gecikme eşiği veya yönetici kararıyla önceki kararlı sürüme kesintisiz rollback yapıldı.",
    });
  } else if (input.action === "ADVANCE") {
    if (input.healthCheckOk === false) {
      state.zeroDowntimeGate = ZeroDowntimeGate.HOLD;
      pushAuditLog(state, {
        timestamp: nowIso,
        correlation_id: crypto.randomUUID(),
        target_id: "zero-downtime-deploy",
        action: ProtocolAction.MONITOR,
        verdict: ProtocolVerdict.SUSPECT,
        quorum_passed: state.lastGateSnapshot.quorum.ratio,
        active_traffic_detected: true,
        grace_period_active: getGraceRemainingSeconds(state) > 0,
        rule_triggered: "NONE",
        reversible_ttl_seconds: 0,
        zero_downtime_gate: ZeroDowntimeGate.HOLD,
        evidence_summary: "Health-Check Gate geçilemedi; Canary trafik artışı bekletildi (HOLD).",
      });
    } else {
      const idx = CANARY_STAGES.indexOf(state.canaryStage);
      state.canaryStage = idx === -1 || idx >= CANARY_STAGES.length - 1 ? 100 : CANARY_STAGES[idx + 1];
      state.zeroDowntimeGate = ZeroDowntimeGate.PASSED;
      state.deployStartedAt = nowIso;
      state.gracePeriodUntil = new Date(Date.now() + GRACE_PERIOD_SECONDS * 1000).toISOString();
      pushAuditLog(state, {
        timestamp: nowIso,
        correlation_id: crypto.randomUUID(),
        target_id: "zero-downtime-deploy",
        action: ProtocolAction.NONE,
        verdict: ProtocolVerdict.HEALTHY,
        quorum_passed: state.lastGateSnapshot.quorum.ratio,
        active_traffic_detected: true,
        grace_period_active: true,
        rule_triggered: RedLineId.RULE_5_GRACE_PERIOD_180S,
        reversible_ttl_seconds: 0,
        zero_downtime_gate: ZeroDowntimeGate.PASSED,
        evidence_summary: `${state.deployStrategy} trafik %${state.canaryStage} seviyesine geçirildi ve 180 sn Grace Period başlatıldı.`,
      });
    }
  }

  saveProtocolState(state);
  return getProtocolStatus();
}

export function clearDlq(): { cleared: number } {
  const state = loadProtocolState();
  const cleared = state.dlq.length;
  state.dlq = [];
  pushAuditLog(state, {
    timestamp: new Date().toISOString(),
    correlation_id: crypto.randomUUID(),
    target_id: "dlq-queue",
    action: ProtocolAction.NONE,
    verdict: ProtocolVerdict.HEALTHY,
    quorum_passed: state.lastGateSnapshot.quorum.ratio,
    active_traffic_detected: false,
    grace_period_active: getGraceRemainingSeconds(state) > 0,
    rule_triggered: "NONE",
    reversible_ttl_seconds: 0,
    zero_downtime_gate: state.zeroDowntimeGate,
    evidence_summary: `DLQ kuyruğundaki ${cleared} kayıt yönetici tarafından temizlendi.`,
  });
  saveProtocolState(state);
  return { cleared };
}

export function recordQuarantineGuardBlock(targetId: string, ruleId: RedLineId, evidence: string): ProtocolAuditLogEntry {
  const state = loadProtocolState();
  const nowIso = new Date().toISOString();
  recordRedLine(state, ruleId, nowIso);
  const entry: ProtocolAuditLogEntry = {
    timestamp: nowIso,
    correlation_id: crypto.randomUUID(),
    target_id: targetId,
    action: ProtocolAction.NONE,
    verdict: ProtocolVerdict.SUSPECT,
    quorum_passed: state.lastGateSnapshot.quorum.ratio,
    active_traffic_detected: false,
    grace_period_active: getGraceRemainingSeconds(state) > 0,
    rule_triggered: ruleId,
    reversible_ttl_seconds: 0,
    zero_downtime_gate: state.zeroDowntimeGate,
    evidence_summary: evidence,
  };
  pushAuditLog(state, entry);
  saveProtocolState(state);
  return entry;
}

export function getProtocolStatus(protectedResources: Array<{ id: string; title: string; category: string; updatedAt?: string }> = []) {
  const state = loadProtocolState();
  const now = Date.now();
  const graceRemainingSeconds = getGraceRemainingSeconds(state, now);
  const redLines: RedLineStatus[] = RED_LINE_CATALOG.map((item) => ({
    ...item,
    triggerCount: state.redLineCounts[item.id]?.count ?? 0,
    lastTriggeredAt: state.redLineCounts[item.id]?.lastTriggeredAt ?? null,
  }));

  return {
    ok: true,
    protocolVersion: MASTER_PROTOCOL_VERSION,
    priority: "critical",
    enforcement: "strict",
    gracePeriod: {
      active: graceRemainingSeconds > 0,
      durationSeconds: GRACE_PERIOD_SECONDS,
      remainingSeconds: graceRemainingSeconds,
      deployStartedAt: state.deployStartedAt,
      gracePeriodUntil: state.gracePeriodUntil,
    },
    circuitBreaker: {
      freezeActive: state.freezeActive,
      freezeReason: state.freezeReason,
      clusterThresholdPct: CLUSTER_FREEZE_THRESHOLD_PCT,
    },
    redLines,
    gates: state.lastGateSnapshot,
    protectedResources,
    dataExchange: {
      schemaVersion: MASTER_PROTOCOL_VERSION,
      validCount: state.totalEnvelopesValid,
      rejectedDlqCount: state.totalEnvelopesRejected,
      activeDlqCount: state.dlq.length,
      maxRetries: 3,
      backoffStrategy: "Exponential Backoff + Jitter",
      redactionEnabled: true,
      dlq: state.dlq.slice(0, 30),
    },
    zeroDowntime: {
      strategy: state.deployStrategy,
      canaryStages: [...CANARY_STAGES],
      currentStagePct: state.canaryStage,
      gate: state.zeroDowntimeGate,
      lastRollbackAt: state.lastRollbackAt,
      lastDeployCheckAt: state.lastDeployCheckAt,
      gracefulShutdown: true,
      connectionDraining: true,
    },
    auditLogs: state.auditLogs.slice(0, 50),
  };
}
