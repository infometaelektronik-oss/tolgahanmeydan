import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Globe,
  KeyRound,
  Laptop,
  Play,
  RefreshCw,
  Rocket,
  Save,
  Smartphone,
  Tv,
} from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

type PlatformId = "windows" | "macos" | "linux" | "android" | "android-tv" | "tizen" | "webos" | "web";

type ReleaseConfig = {
  githubRepo: string;
  appVersion: string;
  releaseNotes: string;
  overrides: Partial<Record<PlatformId, string>>;
};

type ResolvedPlat = {
  id: PlatformId;
  name: string;
  packageFormat: string;
  downloadUrl: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  sourceKind: "github" | "override" | "builtin" | "pwa" | "guide";
};

type WorkflowJob = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  failedStep?: string | null;
  htmlUrl: string;
};

type WorkflowRun = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  headBranch: string;
  headSha: string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  event: string;
  jobs?: WorkflowJob[];
};

type GithubAutoStatus = {
  repo: string;
  branch: string;
  autoSync: boolean;
  hasToken: boolean;
  tokenSource: "env" | "panel" | "none";
  tokenMasked: string;
  lastSyncAt: string | null;
  lastCommitSha: string | null;
  lastCommitUrl: string | null;
  lastSyncSummary: string | null;
  lastError: string | null;
  workflowWarning?: string | null;
  workflowRuns: WorkflowRun[];
  runsError: string | null;
  syncInProgress?: boolean;
};

const OVERRIDE_FIELDS: Array<{ id: Exclude<PlatformId, "web">; label: string; hint: string }> = [
  { id: "windows", label: "Windows (.exe / .zip)", hint: "https://github.com/.../TG-NexoRA-TV-Windows.exe" },
  { id: "macos", label: "macOS (.dmg)", hint: "https://github.com/.../TG-NexoRA-TV-macOS.dmg" },
  { id: "linux", label: "Linux (.AppImage / .deb)", hint: "https://github.com/.../TG-NexoRA-TV-Linux.AppImage" },
  { id: "android-tv", label: "Android TV / OTT Box (.apk)", hint: "https://github.com/.../TG-NexoRA-TV-AndroidTV.apk" },
  { id: "android", label: "Android Mobil (.apk)", hint: "https://github.com/.../TG-NexoRA-TV-Android.apk" },
  { id: "tizen", label: "Samsung TizenOS (.wgt)", hint: "https://github.com/.../TG-NexoRA-TV-Samsung-TizenOS.wgt" },
  { id: "webos", label: "LG webOS (.ipk)", hint: "https://github.com/.../TG-NexoRA-TV-LG-webOS.ipk" },
];

export function ReleaseDistributionPanel() {
  const [config, setConfig] = useState<ReleaseConfig>({
    githubRepo: "infometaelektronik-oss/tolgahan-meydan",
    appVersion: "2.0.0",
    releaseNotes: "",
    overrides: {},
  });
  const [platforms, setPlatforms] = useState<ResolvedPlat[]>([]);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [githubStatus, setGithubStatus] = useState<GithubAutoStatus | null>(null);
  const [ghBranch, setGhBranch] = useState("main");
  const [ghAutoSync, setGhAutoSync] = useState(true);
  const [ghTokenInput, setGhTokenInput] = useState("");
  const [commitMsg, setCommitMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [savingGh, setSavingGh] = useState(false);
  const [pushingGh, setPushingGh] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [json, gh] = await Promise.all([
        adminJson("/api/admin/releases/config"),
        adminJson("/api/admin/github/status").catch(() => null),
      ]);
      if (json.config) {
        setConfig({
          githubRepo: json.config.githubRepo || "infometaelektronik-oss/tolgahan-meydan",
          appVersion: json.config.appVersion || "2.0.0",
          releaseNotes: json.config.releaseNotes || "",
          overrides: json.config.overrides || {},
        });
        setPlatforms(json.showcase?.platforms || []);
        setSyncWarning(json.showcase?.syncWarning || null);
      }
      if (gh?.ok) {
        setGithubStatus(gh);
        setGhBranch(gh.branch || "main");
        setGhAutoSync(gh.autoSync !== false);
      }
    } catch (err: any) {
      setMsg({ type: "err", text: err?.message || "Dağıtım ayarları okunamadı." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!githubStatus?.syncInProgress) return;
    const timer = setInterval(async () => {
      try {
        const gh = await adminJson("/api/admin/github/status");
        if (gh?.ok) {
          setGithubStatus(gh);
          if (!gh.syncInProgress) {
            if (gh.lastError) {
              setMsg({ type: "err", text: gh.lastError });
            } else if (gh.lastSyncSummary) {
              setMsg({ type: "ok", text: gh.lastSyncSummary });
            }
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [githubStatus?.syncInProgress]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const json = await adminJson("/api/admin/releases/config", {
        method: "POST",
        body: JSON.stringify(config),
      });
      setPlatforms(json.showcase?.platforms || []);
      setSyncWarning(json.showcase?.syncWarning || null);
      setMsg({ type: "ok", text: "Çoklu platform indirme ve GitHub sürüm ayarları kaydedildi." });
    } catch (err: any) {
      setMsg({ type: "err", text: err?.message || "Ayarlar kaydedilemedi." });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncGithub = async () => {
    setSyncing(true);
    setMsg(null);
    try {
      const [json, gh] = await Promise.all([
        adminJson("/api/admin/releases/sync", { method: "POST" }),
        adminJson("/api/admin/github/status").catch(() => null),
      ]);
      setPlatforms(json.platforms || []);
      setSyncWarning(json.syncWarning || null);
      if (gh?.ok) setGithubStatus(gh);
      const linked = (json.platforms || []).filter((p: ResolvedPlat) => Boolean(p.downloadUrl)).length;
      setMsg({
        type: "ok",
        text: `GitHub Releases & Actions önbelleği yenilendi (${linked} platform doğrudan indirilebilir).`,
      });
    } catch (err: any) {
      setMsg({ type: "err", text: err?.message || "GitHub senkronizasyonu başarısız." });
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveGithubSync = async () => {
    setSavingGh(true);
    setMsg(null);
    try {
      const gh = await adminJson("/api/admin/github/config", {
        method: "POST",
        body: JSON.stringify({
          repo: config.githubRepo,
          branch: ghBranch,
          autoSync: ghAutoSync,
          ...(ghTokenInput.trim() ? { githubToken: ghTokenInput.trim() } : {}),
        }),
      });
      setGithubStatus(gh);
      setGhTokenInput("");
      setMsg({ type: "ok", text: "GitHub otomatik senkronizasyon ayarları güncellendi." });
    } catch (err: any) {
      setMsg({ type: "err", text: err?.message || "GitHub ayarları kaydedilemedi." });
    } finally {
      setSavingGh(false);
    }
  };

  const handlePushAndBuild = async () => {
    setPushingGh(true);
    setMsg(null);
    try {
      const res = await adminJson("/api/admin/github/push", {
        method: "POST",
        body: JSON.stringify({
          repo: config.githubRepo,
          branch: ghBranch,
          commitMessage: commitMsg.trim() || undefined,
          dispatchWorkflow: true,
        }),
      });
      if (res.githubStatus) setGithubStatus(res.githubStatus);
      setCommitMsg("");
      if (res.ok) {
        setMsg({ type: "ok", text: res.summary || "Değişiklikler GitHub'a gönderildi ve derleme başlatıldı." });
      } else {
        setMsg({ type: "err", text: res.error || res.summary || "GitHub yüklemesi tamamlanamadı." });
      }
    } catch (err: any) {
      setMsg({ type: "err", text: err?.message || "GitHub push sırasında hata oluştu." });
    } finally {
      setPushingGh(false);
    }
  };

  const handleCopyWorkflowYaml = async () => {
    try {
      const res = await adminJson("/api/admin/github/workflow-yaml");
      if (res?.yaml && navigator.clipboard) {
        await navigator.clipboard.writeText(res.yaml);
        setMsg({
          type: "ok",
          text: ".github/workflows/build-all-platforms.yml panoya kopyalandı.",
        });
      }
    } catch (err: any) {
      setMsg({ type: "err", text: err?.message || "Workflow dosyası kopyalanamadı." });
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#121629] p-8 text-center text-xs text-slate-400">
        Çoklu platform dağıtım ayarları yükleniyor…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">GitHub Otomasyonu, Derleme & Tanıtım Sayfası (/indir)</h2>
          <p className="text-xs text-slate-400">
            Kod değişikliklerini GitHub&apos;a otomatik gönderin; GitHub Actions tüm platform paketlerini (Windows, macOS,
            Linux, Android TV, TizenOS, webOS) derleyip /indir vitrinine yayınlasın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncGithub}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-[#1f2642] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            GitHub ile Senkronize Et
          </button>

          <Link
            to="/indir"
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Tanıtım & İndir Sayfasını Aç
          </Link>
        </div>
      </div>

      {msg && (
        <div
          className={`rounded-lg border px-3.5 py-2.5 text-xs ${
            msg.type === "ok"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-red-800/70 bg-red-950/40 text-red-200"
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Automated GitHub Sync & Build Trigger Card */}
      <div className="space-y-4 rounded-xl border border-sky-900/60 bg-[#0B1325] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Rocket className="h-4 w-4 text-[#b89aff]" />
            <h3 className="text-sm font-semibold text-white">
              Otomatik GitHub Senkronizasyonu & Paket Derleme Pipeline&apos;ı
            </h3>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] ${
              githubStatus?.hasToken
                ? "bg-emerald-950/70 text-emerald-300"
                : "bg-amber-950/70 text-amber-300"
            }`}
          >
            {githubStatus?.hasToken ? (
              <>
                <CheckCircle2 className="h-3 w-3" />
                {githubStatus.tokenSource === "env"
                  ? `Sırlar Aktif (${githubStatus.tokenMasked})`
                  : `Token Bağlı (${githubStatus.tokenMasked})`}
              </>
            ) : (
              <>
                <AlertTriangle className="h-3 w-3" />
                GITHUB_TOKEN Gerekli
              </>
            )}
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <label className="block">
            <span className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
              <GitBranch className="h-3 w-3 text-[#b89aff]" />
              Hedef Dal (Branch)
            </span>
            <input
              value={ghBranch}
              onChange={(e) => setGhBranch(e.target.value)}
              placeholder="main"
              className="w-full rounded-lg border border-white/15 bg-[#060B16] px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>

          <label className="block md:col-span-2">
            <span className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
              <KeyRound className="h-3 w-3 text-amber-400" />
              GitHub Personal Access Token (contents + workflow izni)
            </span>
            <input
              type="password"
              value={ghTokenInput}
              onChange={(e) => setGhTokenInput(e.target.value)}
              placeholder={
                githubStatus?.hasToken
                  ? `Kayıtlı (${githubStatus.tokenMasked}) — değiştirmek için yeni token yapıştırın`
                  : "ghp_... veya github_pat_..."
              }
              className="w-full rounded-lg border border-white/15 bg-[#060B16] px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={ghAutoSync}
              onChange={(e) => setGhAutoSync(e.target.checked)}
              className="h-3.5 w-3.5 accent-sky-500"
            />
            Değişiklik yapıldığında otomatik GitHub&apos;a gönder ve paket derlemeyi başlat
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveGithubSync}
              disabled={savingGh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#121629] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-[#1f2642] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingGh ? "Kaydediliyor…" : "GitHub Token & Dalı Kaydet"}
            </button>

            <button
              type="button"
              onClick={handlePushAndBuild}
              disabled={pushingGh}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {pushingGh ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {pushingGh ? "Gönderiliyor…" : "Değişiklikleri GitHub'a Gönder & Derle"}
            </button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <input
            value={commitMsg}
            onChange={(e) => setCommitMsg(e.target.value)}
            placeholder="İsteğe bağlı commit mesajı (ör: v2.0.1 GPU ve karantina güncellemesi)"
            className="w-full rounded-lg border border-white/10 bg-[#060B16] px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-[#9565ff]"
          />
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#060B16] px-3 py-1.5 text-[11px] text-slate-400">
            <span className="truncate">
              {githubStatus?.lastSyncSummary || "Henüz otomatik senkronizasyon yapılmadı."}
            </span>
            {githubStatus?.lastCommitUrl && (
              <a
                href={githubStatus.lastCommitUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 font-mono text-[#b89aff] hover:underline"
              >
                {githubStatus.lastCommitSha?.slice(0, 7)}
              </a>
            )}
          </div>
        </div>

        {githubStatus?.lastError && (
          <div className="rounded-lg border border-red-800/60 bg-red-950/30 px-3 py-2 text-[11px] text-red-200">
            Son Senkron Uyarısı: {githubStatus.lastError}
          </div>
        )}

        {githubStatus?.workflowWarning && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200">
            <span>{githubStatus.workflowWarning}</span>
            <button
              type="button"
              onClick={handleCopyWorkflowYaml}
              className="shrink-0 rounded border border-amber-500/50 bg-amber-900/40 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-800/60"
            >
              Workflow YAML Kopyala
            </button>
          </div>
        )}

        {githubStatus?.workflowRuns && githubStatus.workflowRuns.length > 0 && (
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Son GitHub Actions Çoklu Platform Derlemeleri
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {githubStatus.workflowRuns.slice(0, 6).map((run) => {
                const isOk = run.conclusion === "success";
                const isFail = run.conclusion === "failure" || run.conclusion === "timed_out";
                return (
                  <a
                    key={run.id}
                    href={run.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex flex-col justify-between gap-2 rounded-lg border border-white/10 bg-[#060B16] px-3 py-2 text-xs hover:border-slate-600"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-200">{run.name}</div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {run.headBranch || "main"} · {run.headSha} · {run.event}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          isOk
                            ? "bg-emerald-950/70 text-emerald-300"
                            : isFail
                              ? "bg-red-950/70 text-red-300"
                              : "bg-sky-950/70 text-[#c8b2ff]"
                        }`}
                      >
                        {run.conclusion || run.status}
                      </span>
                    </div>
                    {Array.isArray(run.jobs) && run.jobs.length > 0 && (
                      <div className="flex flex-wrap gap-1 border-t border-white/10 pt-1.5">
                        {run.jobs.map((job) => {
                          const jOk = job.conclusion === "success";
                          const jFail = job.conclusion === "failure" || job.conclusion === "timed_out";
                          return (
                            <span
                              key={job.id}
                              title={job.failedStep ? `Hata Adımı: ${job.failedStep}` : job.conclusion || job.status}
                              className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
                                jOk
                                  ? "bg-emerald-950/60 text-emerald-300"
                                  : jFail
                                    ? "bg-red-950/60 text-red-300"
                                    : "bg-[#171c32] text-slate-300"
                              }`}
                            >
                              {job.name.replace(/Desktop \(|\)/g, "")}
                              {jFail && job.failedStep ? ` (${job.failedStep})` : ""}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </a>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {syncWarning && (
        <div className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
          GitHub Notu: {syncWarning}. Yukarıdan değişiklikleri gönderdiğinizde Actions tüm paketleri derleyip Release oluşturur.
        </div>
      )}

      {/* Platform readiness grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {platforms.map((p) => {
          const Icon =
            p.id === "windows" || p.id === "macos" || p.id === "linux"
              ? Laptop
              : p.id === "android"
                ? Smartphone
                : p.id === "web"
                  ? Globe
                  : Tv;
          return (
            <div key={p.id} className="rounded-xl border border-white/10 bg-[#121629] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Icon className="h-3.5 w-3.5 text-[#b89aff]" />
                  {p.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                    p.downloadUrl || p.sourceKind === "pwa"
                      ? "bg-emerald-950/60 text-emerald-300"
                      : "bg-[#171c32] text-slate-400"
                  }`}
                >
                  {p.sourceKind === "github"
                    ? "GitHub"
                    : p.sourceKind === "override"
                      ? "Özel URL"
                      : p.sourceKind === "builtin"
                        ? "Hazır Paket"
                        : p.sourceKind === "pwa"
                          ? "PWA"
                          : "Rehber"}
                </span>
              </div>
              <div className="mt-1.5 truncate font-mono text-[11px] text-slate-400">
                {p.fileName || p.packageFormat}
              </div>
            </div>
          );
        })}
      </div>

      {/* Config Form */}
      <form onSubmit={handleSave} className="space-y-4 rounded-xl border border-white/10 bg-[#121629] p-5">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-300">
              GitHub Depo Adı (kullanici/depo-adi)
            </span>
            <input
              value={config.githubRepo}
              onChange={(e) => setConfig((prev) => ({ ...prev, githubRepo: e.target.value }))}
              placeholder="ör: infometaelektronik-oss/tolgahan-meydan"
              className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-300">Sürüm Numarası</span>
            <input
              value={config.appVersion}
              onChange={(e) => setConfig((prev) => ({ ...prev, appVersion: e.target.value }))}
              placeholder="2.0.0"
              className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
            />
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-300">Tanıtım & Sürüm Notu</span>
          <textarea
            rows={2}
            value={config.releaseNotes}
            onChange={(e) => setConfig((prev) => ({ ...prev, releaseNotes: e.target.value }))}
            className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 text-xs text-white outline-none focus:border-[#9565ff]"
          />
        </label>

        <div className="border-t border-white/10 pt-4">
          <div className="mb-3 text-xs font-semibold text-slate-200">
            İsteğe Bağlı Platform Bazlı Özel HTTPS İndirme Bağlantıları
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {OVERRIDE_FIELDS.map((field) => (
              <label key={field.id} className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-400">{field.label}</span>
                <input
                  value={config.overrides[field.id] || ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      overrides: { ...prev.overrides, [field.id]: e.target.value },
                    }))
                  }
                  placeholder={field.hint}
                  className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-1.5 font-mono text-[11px] text-white outline-none focus:border-[#9565ff]"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? "Kaydediliyor…" : "Dağıtım Ayarlarını Kaydet"}
          </button>
        </div>
      </form>
    </div>
  );
}
