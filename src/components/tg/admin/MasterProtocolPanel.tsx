import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldOff,
  Trash2,
} from "lucide-react";
import { adminFetch, adminJson, safeAdminJson } from "@/lib/admin-session.client";

interface RedLineItem {
  id: string;
  order: number;
  title: string;
  description: string;
  triggerCount: number;
  lastTriggeredAt: string | null;
}

interface ProtectedResource {
  id: string;
  title: string;
  category: string;
  updatedAt?: string;
}

interface DlqEntry {
  id: string;
  timestamp: string;
  correlation_id: string;
  source_module: string;
  payload_type: string;
  error_code: string;
  issues: string[];
  redacted_preview: unknown;
}

interface AuditLogEntry {
  timestamp: string;
  correlation_id: string;
  target_id: string;
  action: "NONE" | "MONITOR" | "SOFT_HEAL" | "QUARANTINE" | "ROLLBACK" | "FREEZE";
  verdict: "HEALTHY" | "SUSPECT" | "CONFIRMED_FAILED" | "OBSERVER_FAULT";
  quorum_passed: string;
  active_traffic_detected: boolean;
  grace_period_active: boolean;
  rule_triggered: string;
  reversible_ttl_seconds: number;
  zero_downtime_gate: "PASSED" | "HOLD" | "ROLLBACK";
  evidence_summary: string;
}

interface ProtocolStatusResponse {
  ok: boolean;
  protocolVersion: string;
  priority: string;
  enforcement: string;
  gracePeriod: {
    active: boolean;
    durationSeconds: number;
    remainingSeconds: number;
    deployStartedAt: string;
    gracePeriodUntil: string;
  };
  circuitBreaker: {
    freezeActive: boolean;
    freezeReason: string | null;
    clusterThresholdPct: number;
  };
  redLines: RedLineItem[];
  gates: {
    quorum: { ok: boolean; ratio: string; detail: string };
    crossSignal: { ok: boolean; detail: string };
    debounce: { ok: boolean; detail: string };
    observer: { ok: boolean; detail: string };
    evaluatedAt: string;
  };
  protectedResources: ProtectedResource[];
  dataExchange: {
    schemaVersion: string;
    validCount: number;
    rejectedDlqCount: number;
    activeDlqCount: number;
    maxRetries: number;
    backoffStrategy: string;
    redactionEnabled: boolean;
    dlq: DlqEntry[];
  };
  zeroDowntime: {
    strategy: "CANARY" | "BLUE_GREEN";
    canaryStages: number[];
    currentStagePct: number;
    gate: "PASSED" | "HOLD" | "ROLLBACK";
    lastRollbackAt: string | null;
    lastDeployCheckAt: string | null;
    gracefulShutdown: boolean;
    connectionDraining: boolean;
  };
  auditLogs: AuditLogEntry[];
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function verdictLabel(verdict: AuditLogEntry["verdict"]): string {
  switch (verdict) {
    case "HEALTHY":
      return "Sağlıklı";
    case "SUSPECT":
      return "Şüpheli";
    case "CONFIRMED_FAILED":
      return "Doğrulanan Arıza";
    case "OBSERVER_FAULT":
      return "Gözlemci Hatası";
  }
}

function gateTone(ok: boolean): string {
  return ok ? "text-emerald-400" : "text-amber-400";
}

function statusTone(state: "PASSED" | "HOLD" | "ROLLBACK"): string {
  if (state === "PASSED") return "text-emerald-400";
  if (state === "HOLD") return "text-amber-400";
  return "text-red-400";
}

export function MasterProtocolPanel() {
  const [status, setStatus] = useState<ProtocolStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [protectedFilter, setProtectedFilter] = useState("");
  const [auditFilter, setAuditFilter] = useState<"ALL" | AuditLogEntry["action"]>("ALL");
  const [showRawJson, setShowRawJson] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const [evalTarget, setEvalTarget] = useState("trt-1-hd");
  const [evalQuorum, setEvalQuorum] = useState(2);
  const [evalThroughput, setEvalThroughput] = useState(42);
  const [evalFailures, setEvalFailures] = useState(1);
  const [evalWindowSec, setEvalWindowSec] = useState(30);
  const [evalClusterPct, setEvalClusterPct] = useState(5);
  const [evalProtected, setEvalProtected] = useState(false);
  const [evalObserverOk, setEvalObserverOk] = useState(true);
  const [evalSoftDrain, setEvalSoftDrain] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminJson<ProtocolStatusResponse>("/api/protocol/status");
      setStatus(data);
      setRemainingSec(data.gracePeriod.remainingSeconds);
    } catch (e) {
      setFeedback({
        kind: "error",
        text: e instanceof Error ? e.message : "Kurallar verisi alınamadı.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (remainingSec <= 0) return;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [remainingSec]);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setFeedback(null);
    try {
      await fn();
    } catch (e) {
      setFeedback({
        kind: "error",
        text: e instanceof Error ? e.message : "İşlem tamamlanamadı.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStartGrace = () =>
    runAction(async () => {
      const data = await adminJson<ProtocolStatusResponse>("/api/protocol/grace-period/start", {
        method: "POST",
        body: JSON.stringify({ durationSeconds: 180, reason: "Yönetici bakım penceresi" }),
      });
      setStatus(data);
      setRemainingSec(data.gracePeriod.remainingSeconds);
      setFeedback({ kind: "ok", text: "180 saniyelik Grace Period başlatıldı." });
    });

  const handleDeployGate = (
    action: "ADVANCE" | "ROLLBACK" | "SET_STRATEGY" | "UNFREEZE",
    extra: { strategy?: "CANARY" | "BLUE_GREEN"; healthCheckOk?: boolean } = {},
  ) =>
    runAction(async () => {
      const data = await adminJson<ProtocolStatusResponse>("/api/protocol/deploy-gate", {
        method: "POST",
        body: JSON.stringify({ action, ...extra }),
      });
      setStatus(data);
      setRemainingSec(data.gracePeriod.remainingSeconds);
      setFeedback({
        kind: "ok",
        text:
          action === "ROLLBACK"
            ? "Önceki kararlı sürüme kesintisiz rollback tetiklendi."
            : action === "UNFREEZE"
              ? "Küme devre kesici kilidi kaldırıldı."
              : action === "SET_STRATEGY"
                ? `Dağıtım stratejisi ${extra.strategy} olarak güncellendi.`
                : `Canary trafik %${data.zeroDowntime.currentStagePct} seviyesine taşındı.`,
      });
    });

  const handleEvaluateGate = () =>
    runAction(async () => {
      const data = await adminJson<{
        ok: boolean;
        auditLog: AuditLogEntry;
        status: ProtocolStatusResponse;
      }>("/api/protocol/evaluate", {
        method: "POST",
        body: JSON.stringify({
          target_id: evalTarget.trim() || "stream-check",
          quorum_healthy: evalQuorum,
          quorum_total: 3,
          readiness_ok: evalQuorum >= 2,
          throughput_pct: evalThroughput,
          client_success_rate_pct: evalQuorum >= 2 ? 96 : evalThroughput > 15 ? 78 : 12,
          consecutive_failures: evalFailures,
          failure_window_seconds: evalWindowSec,
          cluster_failing_pct: evalClusterPct,
          protected: evalProtected,
          human_approved: false,
          soft_drain_completed: evalSoftDrain,
          observer_network_ok: evalObserverOk,
          observer_dns_ok: evalObserverOk,
          observer_ntp_ok: evalObserverOk,
          observer_control_plane_ok: evalObserverOk,
        }),
      });
      setStatus(data.status);
      setRemainingSec(data.status.gracePeriod.remainingSeconds);
      setFeedback({
        kind: "ok",
        text: `Karar: ${data.auditLog.action} · ${verdictLabel(data.auditLog.verdict)} — ${data.auditLog.evidence_summary}`,
      });
    });

  const handleEnvelopeTest = (valid: boolean) =>
    runAction(async () => {
      const payload = valid
        ? {
            schema_version: "2.0.0",
            correlation_id: crypto.randomUUID(),
            idempotency_key: `ui-check-${Date.now()}`,
            timestamp: new Date().toISOString(),
            source_module: "ui",
            target_module: "stream_engine",
            payload_type: "HEALTH_EVENT",
            payload: { check: "manual_verification", ok: true, apiKey: "AIzaSecretTestSample1234567890" },
          }
        : {
            schema_version: "1.0.0",
            source_module: "ui",
            payload: { broken: true, token: "sk-invalid-sample-1234567890abcdef" },
          };

      const res = await adminFetch("/api/protocol/envelope", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setFeedback({
          kind: "ok",
          text: `Şema dışı zarf DLQ kuyruğuna kaydedildi (${errBody.errorCode || "SCHEMA_VALIDATION_FAILED"}).`,
        });
      } else {
        await safeAdminJson(res);
        setFeedback({
          kind: "ok",
          text: "Geçerli v2.0.0 zarf doğrulandı; gizli anahtar alanları maskelendi.",
        });
      }
      await loadStatus();
    });

  const handleToggleProtected = (id: string, nextProtected: boolean) =>
    runAction(async () => {
      const data = await adminJson<{ protectedResources: ProtectedResource[] }>(
        "/api/protocol/protected/toggle",
        {
          method: "POST",
          body: JSON.stringify({ id, protected: nextProtected }),
        },
      );
      setStatus((prev) => (prev ? { ...prev, protectedResources: data.protectedResources } : prev));
      setFeedback({
        kind: "ok",
        text: nextProtected ? "Kaynak koruma listesine eklendi." : "Kaynak koruma kilidi kaldırıldı.",
      });
      await loadStatus();
    });

  const handleClearDlq = () =>
    runAction(async () => {
      const data = await adminJson<{ cleared: number; status: ProtocolStatusResponse }>(
        "/api/protocol/dlq/clear",
        { method: "POST" },
      );
      setStatus(data.status);
      setFeedback({ kind: "ok", text: `DLQ kuyruğu temizlendi (${data.cleared} kayıt).` });
    });

  const handleCopyAudit = async () => {
    if (!status) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(status.auditLogs, null, 2));
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      setFeedback({ kind: "error", text: "Panoya kopyalama tarayıcı tarafından engellendi." });
    }
  };

  const filteredProtected = useMemo(() => {
    if (!status) return [];
    const q = protectedFilter.trim().toLocaleLowerCase("tr-TR");
    if (!q) return status.protectedResources;
    return status.protectedResources.filter(
      (item) =>
        item.title.toLocaleLowerCase("tr-TR").includes(q) ||
        item.category.toLocaleLowerCase("tr-TR").includes(q) ||
        item.id.toLocaleLowerCase("tr-TR").includes(q),
    );
  }, [status, protectedFilter]);

  const filteredLogs = useMemo(() => {
    if (!status) return [];
    if (auditFilter === "ALL") return status.auditLogs;
    return status.auditLogs.filter((l) => l.action === auditFilter);
  }, [status, auditFilter]);

  if (loading && !status) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl border border-white/10 bg-[#121629]" />
        <div className="h-64 animate-pulse rounded-xl border border-white/10 bg-[#121629]" />
      </div>
    );
  }

  if (!status) {
    return (
      <div className="rounded-xl border border-red-800/60 bg-red-950/30 p-6 text-sm text-red-200">
        <p>{feedback?.text || "Protokol durumu yüklenemedi."}</p>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="mt-3 rounded-lg bg-[#7049d7] px-4 py-2 text-xs font-semibold text-white hover:brightness-110"
        >
          Tekrar Dene
        </button>
      </div>
    );
  }

  const totalRedLineHits = status.redLines.reduce((acc, r) => acc + r.triggerCount, 0);
  const graceActive = remainingSec > 0;

  return (
    <div className="space-y-6 text-slate-200">
      {/* Summary Header Row */}
      <section className="rounded-xl border border-white/10 bg-[#121629] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-white">
              Ana Mimari ve Kurallar
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              <span>Protokol {status.protocolVersion}</span>
              <span aria-hidden="true"> · </span>
              <span>Katı zorlama</span>
              <span aria-hidden="true"> · </span>
              <span>Fail-Open koruma aktif</span>
              {status.circuitBreaker.freezeActive && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-semibold text-amber-400">Devre kesici (FREEZE) açık</span>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {status.circuitBreaker.freezeActive && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeployGate("UNFREEZE")}
                className="whitespace-nowrap rounded-lg border border-amber-500/50 bg-amber-950/40 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-900/40 disabled:opacity-50"
              >
                Kilidi Kaldır
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStartGrace()}
              className="whitespace-nowrap rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1f2642] disabled:opacity-50"
            >
              180 sn Grace Period Başlat
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadStatus()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#7049d7] px-3.5 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Yenile
            </button>
          </div>
        </div>

        {/* Clean single-row metrics separated by vertical hairlines (no nested cards) */}
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/10 pt-4 md:grid-cols-4">
          <div>
            <div className="text-[11px] text-slate-400">Kırmızı çizgi tetiklenmesi</div>
            <div className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
              {totalRedLineHits.toLocaleString("tr-TR")}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Aktif Grace Period</div>
            <div
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                graceActive ? "text-amber-400" : "text-emerald-400"
              }`}
            >
              {graceActive ? `${remainingSec} sn` : "Tamamlandı"}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Korumalı kaynak (protected)</div>
            <div className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
              {status.protectedResources.length.toLocaleString("tr-TR")}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">DLQ bekleyen zarf</div>
            <div
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                status.dataExchange.activeDlqCount > 0 ? "text-amber-400" : "text-emerald-400"
              }`}
            >
              {status.dataExchange.activeDlqCount.toLocaleString("tr-TR")}
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-4 border-t border-white/10 pt-3 text-xs ${
              feedback.kind === "error" ? "text-red-400" : "text-emerald-400"
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      {/* 1. Red Lines (Kural 1-6) */}
      <section className="rounded-xl border border-white/10 bg-[#121629]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-white">01. Aktif Kırmızı Çizgiler (Kural 1–6)</h3>
          <span className="text-xs text-slate-400">Değiştirilemez güvenlik sınırları</span>
        </div>
        <div className="divide-y divide-white/10">
          {status.redLines.map((rule) => (
            <div
              key={rule.id}
              className="grid grid-cols-1 items-center gap-2 px-5 py-3 text-xs md:grid-cols-[1fr_auto]"
            >
              <div className="min-w-0">
                <div className="font-medium text-white">
                  Kural {rule.order}: {rule.title}
                </div>
                <p className="mt-0.5 text-slate-400">{rule.description}</p>
              </div>
              <div className="flex items-center gap-4 text-right font-mono tabular-nums">
                <span className="text-slate-500">
                  {rule.lastTriggeredAt ? `Son: ${formatTime(rule.lastTriggeredAt)}` : "Tetiklenmedi"}
                </span>
                <span className="min-w-[68px] font-semibold text-white">
                  {rule.triggerCount.toLocaleString("tr-TR")} kez
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. 4-Stage Gate + Interactive Rule Evaluator */}
      <section className="rounded-xl border border-white/10 bg-[#121629] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <h3 className="text-sm font-semibold text-white">02. 4 Aşamalı Doğrulama Kapısı</h3>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            Son kontrol: {formatTime(status.gates.evaluatedAt)}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-x-8 gap-y-4 py-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="border-b border-white/5 pb-3 lg:border-b-0 lg:pb-0">
            <div className="text-[11px] text-slate-400">Quorum (en az 3 prob)</div>
            <div className={`mt-1 font-mono text-sm font-semibold tabular-nums ${gateTone(status.gates.quorum.ok)}`}>
              {status.gates.quorum.ratio} · {status.gates.quorum.ok ? "Geçti" : "Düşük"}
            </div>
            <div className="mt-1 text-xs text-slate-400">{status.gates.quorum.detail}</div>
          </div>

          <div className="border-b border-white/5 pb-3 lg:border-b-0 lg:pb-0">
            <div className="text-[11px] text-slate-400">Çapraz Sinyal</div>
            <div className={`mt-1 text-sm font-semibold ${gateTone(status.gates.crossSignal.ok)}`}>
              {status.gates.crossSignal.ok ? "Tutarlı" : "Arıza Onayı"}
            </div>
            <div className="mt-1 text-xs text-slate-400">{status.gates.crossSignal.detail}</div>
          </div>

          <div className="border-b border-white/5 pb-3 lg:border-b-0 lg:pb-0">
            <div className="text-[11px] text-slate-400">Debounce &amp; Hysteresis</div>
            <div className={`mt-1 text-sm font-semibold ${gateTone(status.gates.debounce.ok)}`}>
              {status.gates.debounce.ok ? "Beklemede" : "Eşik Aşıldı"}
            </div>
            <div className="mt-1 text-xs text-slate-400">{status.gates.debounce.detail}</div>
          </div>

          <div>
            <div className="text-[11px] text-slate-400">Gözlemci Sağlığı</div>
            <div className={`mt-1 text-sm font-semibold ${gateTone(status.gates.observer.ok)}`}>
              {status.gates.observer.ok ? "Doğrulandı" : "FREEZE"}
            </div>
            <div className="mt-1 text-xs text-slate-400">{status.gates.observer.detail}</div>
          </div>
        </div>

        {/* Live Decision Matrix Evaluator */}
        <div className="mt-2 border-t border-white/10 pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-white">Kapı Karar Matrisi Testi</span>
            <span className="text-[11px] text-slate-400">
              Sonucu Audit Log akışına gerçek karar olarak kaydeder
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <label className="block text-[11px] text-slate-400">
              Hedef ID
              <input
                value={evalTarget}
                onChange={(e) => setEvalTarget(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#9565ff]"
              />
            </label>
            <label className="block text-[11px] text-slate-400">
              Sağlıklı Prob (/3)
              <input
                type="number"
                min={0}
                max={3}
                value={evalQuorum}
                onChange={(e) => setEvalQuorum(Math.min(3, Math.max(0, Number(e.target.value) || 0)))}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 font-mono text-xs text-white tabular-nums outline-none focus:border-[#9565ff]"
              />
            </label>
            <label className="block text-[11px] text-slate-400">
              Trafik (%)
              <input
                type="number"
                min={0}
                max={200}
                value={evalThroughput}
                onChange={(e) => setEvalThroughput(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 font-mono text-xs text-white tabular-nums outline-none focus:border-[#9565ff]"
              />
            </label>
            <label className="block text-[11px] text-slate-400">
              Ardışık Hata
              <input
                type="number"
                min={0}
                max={20}
                value={evalFailures}
                onChange={(e) => setEvalFailures(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 font-mono text-xs text-white tabular-nums outline-none focus:border-[#9565ff]"
              />
            </label>
            <label className="block text-[11px] text-slate-400">
              Pencere (sn)
              <input
                type="number"
                min={0}
                max={600}
                value={evalWindowSec}
                onChange={(e) => setEvalWindowSec(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 font-mono text-xs text-white tabular-nums outline-none focus:border-[#9565ff]"
              />
            </label>
            <label className="block text-[11px] text-slate-400">
              Küme Hatası (%)
              <input
                type="number"
                min={0}
                max={100}
                value={evalClusterPct}
                onChange={(e) => setEvalClusterPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 font-mono text-xs text-white tabular-nums outline-none focus:border-[#9565ff]"
              />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={evalProtected}
                  onChange={(e) => setEvalProtected(e.target.checked)}
                />
                protected: true
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={evalObserverOk}
                  onChange={(e) => setEvalObserverOk(e.target.checked)}
                />
                Gözlemci sağlıklı
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={evalSoftDrain}
                  onChange={(e) => setEvalSoftDrain(e.target.checked)}
                />
                Soft-Drain tamamlandı
              </label>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEvaluateGate()}
              className="whitespace-nowrap rounded-lg bg-[#7049d7] px-4 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              Kararı Değerlendir
            </button>
          </div>
        </div>
      </section>

      {/* 3. Protected Resources & Grace Period */}
      <section className="rounded-xl border border-white/10 bg-[#121629]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-white">
              03. Koruma Listesi (protected: true) ve Grace Period
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              <span>Dağıtım başlangıcı: {formatTime(status.gracePeriod.deployStartedAt)}</span>
              <span aria-hidden="true"> · </span>
              <span>
                Grace Period: {graceActive ? `${remainingSec} sn kaldı` : "Pasif (180 sn doldu)"}
              </span>
            </p>
          </div>
          <input
            value={protectedFilter}
            onChange={(e) => setProtectedFilter(e.target.value)}
            placeholder="Korumalı kaynak ara…"
            className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs text-white outline-none focus:border-[#9565ff] sm:w-64"
          />
        </div>
        {filteredProtected.length === 0 ? (
          <div className="px-5 py-6 text-xs text-slate-400">
            Şu anda koruma listesinde eşleşen kaynak yok. Karantina ekranında onaylanan yayınlar otomatik olarak koruma kilidi alır.
          </div>
        ) : (
          <div className="max-h-72 divide-y divide-white/10 overflow-y-auto">
            {filteredProtected.slice(0, 60).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-white">{item.title}</div>
                  <div className="truncate font-mono text-[11px] text-slate-400">
                    <span>{item.category}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{item.id}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleProtected(item.id, false)}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-[#222947] disabled:opacity-50"
                >
                  <ShieldOff className="h-3.5 w-3.5" /> Kilidi Kaldır
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Data Exchange Envelope & Zero-Downtime Gate */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-[#121629] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <h3 className="text-sm font-semibold text-white">
              04. Veri Alışverişi Şema Doğrulama (v{status.dataExchange.schemaVersion})
            </h3>
            <span className="text-xs text-slate-400">{status.dataExchange.backoffStrategy}</span>
          </div>
          <div className="grid grid-cols-3 gap-4 py-4 font-mono tabular-nums">
            <div>
              <div className="font-sans text-[11px] text-slate-400">Geçerli zarf</div>
              <div className="mt-1 text-lg font-semibold text-emerald-400">
                {status.dataExchange.validCount}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-400">DLQ reddedilen</div>
              <div className="mt-1 text-lg font-semibold text-amber-400">
                {status.dataExchange.rejectedDlqCount}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-400">Maks. deneme</div>
              <div className="mt-1 text-lg font-semibold text-white">
                {status.dataExchange.maxRetries}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnvelopeTest(true)}
              className="whitespace-nowrap rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs text-white hover:bg-[#1f2642] disabled:opacity-50"
            >
              Geçerli Zarf Testi
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnvelopeTest(false)}
              className="whitespace-nowrap rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs text-amber-200 hover:bg-[#1f2642] disabled:opacity-50"
            >
              Bozuk Zarf (DLQ Testi)
            </button>
            {status.dataExchange.activeDlqCount > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClearDlq()}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> DLQ Temizle
              </button>
            )}
          </div>
          {status.dataExchange.dlq.length > 0 && (
            <div className="mt-4 max-h-40 divide-y divide-white/10 overflow-y-auto border-t border-white/10 pt-2 text-[11px]">
              {status.dataExchange.dlq.slice(0, 6).map((item) => (
                <div key={item.id} className="py-2">
                  <div className="flex items-center justify-between gap-2 font-mono text-amber-300 tabular-nums">
                    <span>{item.error_code}</span>
                    <span className="text-slate-500">{formatTime(item.timestamp)}</span>
                  </div>
                  <div className="mt-0.5 truncate text-slate-400">
                    {item.issues.join(" · ")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#121629] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <h3 className="text-sm font-semibold text-white">05. Sıfır Kesinti Dağıtım Kapısı</h3>
            <span className={`font-mono text-xs font-semibold ${statusTone(status.zeroDowntime.gate)}`}>
              {status.zeroDowntime.gate}
            </span>
          </div>
          <div className="py-4">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
              <span>Strateji: {status.zeroDowntime.strategy === "CANARY" ? "Canary" : "Blue-Green"}</span>
              <span className="font-mono text-white tabular-nums">
                %{status.zeroDowntime.currentStagePct} trafik
              </span>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {status.zeroDowntime.canaryStages.map((stage) => {
                const reached = status.zeroDowntime.currentStagePct >= stage;
                return (
                  <div
                    key={stage}
                    className={`border-t-2 pt-2 font-mono text-xs tabular-nums ${
                      reached ? "border-[#8053e8] text-white" : "border-white/15 text-slate-500"
                    }`}
                  >
                    %{stage}
                  </div>
                );
              })}
            </div>
            <div className="mt-4 text-xs text-slate-400">
              <span>Graceful shutdown aktif</span>
              <span aria-hidden="true"> · </span>
              <span>Connection draining aktif</span>
              {status.zeroDowntime.lastRollbackAt && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>Son rollback: {formatTime(status.zeroDowntime.lastRollbackAt)}</span>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDeployGate("ADVANCE", { healthCheckOk: true })}
              className="whitespace-nowrap rounded-lg bg-[#7049d7] px-3 py-1.5 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              Sonraki Aşamaya Geç
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDeployGate("ROLLBACK")}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-red-700/60 bg-red-950/30 px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-900/40 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Rollback
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleDeployGate("SET_STRATEGY", {
                  strategy: status.zeroDowntime.strategy === "CANARY" ? "BLUE_GREEN" : "CANARY",
                })
              }
              className="whitespace-nowrap rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#1f2642] disabled:opacity-50"
            >
              {status.zeroDowntime.strategy === "CANARY" ? "Blue-Green Moduna Al" : "Canary Moduna Al"}
            </button>
          </div>
        </div>
      </section>

      {/* 5. Audit Log JSON Stream */}
      <section className="rounded-xl border border-white/10 bg-[#121629]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#a78bfa]" />
            <h3 className="text-sm font-semibold text-white">
              Son Denetim Kayıtları (Audit Log JSON)
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value as "ALL" | AuditLogEntry["action"])}
              className="rounded-lg border border-white/15 bg-[#171c32] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#9565ff]"
            >
              <option value="ALL">Tüm eylemler</option>
              <option value="NONE">NONE</option>
              <option value="MONITOR">MONITOR</option>
              <option value="SOFT_HEAL">SOFT_HEAL</option>
              <option value="QUARANTINE">QUARANTINE</option>
              <option value="ROLLBACK">ROLLBACK</option>
              <option value="FREEZE">FREEZE</option>
            </select>
            <button
              type="button"
              onClick={() => setShowRawJson((v) => !v)}
              className="whitespace-nowrap rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#1f2642]"
            >
              {showRawJson ? "Tablo Görünümü" : "Ham JSON"}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyAudit()}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#1f2642]"
            >
              {copiedId ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedId ? "Kopyalandı" : "Kopyala"}
            </button>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="px-5 py-8 text-xs text-slate-400">
            Henüz eşleşen denetim kaydı yok. Yukarıdaki doğrulama kapısı veya zarf testini çalıştırarak ilk JSON kaydını üretebilirsiniz.
          </div>
        ) : showRawJson ? (
          <pre className="max-h-96 overflow-auto px-5 py-4 font-mono text-[11px] leading-relaxed text-slate-300">
            {JSON.stringify(filteredLogs, null, 2)}
          </pre>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-white/10 text-[11px] font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-2.5">Zaman</th>
                  <th className="px-3 py-2.5">Hedef</th>
                  <th className="px-3 py-2.5">Eylem</th>
                  <th className="px-3 py-2.5">Karar</th>
                  <th className="px-3 py-2.5">Quorum</th>
                  <th className="px-3 py-2.5">Kural</th>
                  <th className="px-5 py-2.5">Kanıt Özeti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredLogs.map((log, idx) => (
                  <tr key={`${log.correlation_id}-${idx}`} className="hover:bg-white/[0.02]">
                    <td className="whitespace-nowrap px-5 py-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
                      {formatTime(log.timestamp)}
                    </td>
                    <td className="max-w-[160px] truncate px-3 py-2.5 font-mono text-[11px] text-white">
                      {log.target_id}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-semibold text-white">
                      {log.action}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-slate-300">
                      {verdictLabel(log.verdict)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-slate-300 tabular-nums">
                      {log.quorum_passed}
                    </td>
                    <td className="max-w-[180px] truncate px-3 py-2.5 font-mono text-[11px] text-[#c8b2ff]">
                      {log.rule_triggered}
                    </td>
                    <td className="max-w-[280px] truncate px-5 py-2.5 text-[11px] text-slate-400">
                      {log.evidence_summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
