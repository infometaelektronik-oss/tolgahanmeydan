// SERVER-ONLY: Automated GitHub Repository Sync & Multi-Platform Build Trigger
// Uses GitHub REST & Git Data APIs with server-side GITHUB_TOKEN (env or masked KV setting).
// NEVER leaks raw tokens to clients and NEVER uploads data/database.json, .env, or screenshots.
// Paces blob uploads serially with Retry-After / exponential backoff to avoid GitHub 403 secondary rate limits.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadStore, saveStore } from "../db/native-db.ts";
import { setKvSetting } from "./cloudsql-sync.server.ts";
import { logAudit } from "./audit.server.ts";
import { getReleaseDistributionConfig, normalizeGithubRepoSlug } from "./releases.server.ts";

const GITHUB_SYNC_CONFIG_KEY = "github_sync_config";
const GITHUB_SYNC_TOKEN_KEY = "github_sync_token";

export type GithubSyncConfig = {
  repo: string;
  branch: string;
  autoSync: boolean;
  lastSyncAt: string | null;
  lastCommitSha: string | null;
  lastCommitUrl: string | null;
  lastSyncSummary: string | null;
  lastError: string | null;
  workflowWarning?: string | null;
  updatedAt: string;
};

export type GithubWorkflowJobSummary = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  failedStep?: string | null;
  htmlUrl: string;
};

export type GithubWorkflowRunSummary = {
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
  jobs?: GithubWorkflowJobSummary[];
};

const DEFAULT_GITHUB_SYNC_CONFIG: GithubSyncConfig = {
  repo: "infometaelektronik-oss/tolgahan-meydan",
  branch: "main",
  autoSync: true,
  lastSyncAt: null,
  lastCommitSha: null,
  lastCommitUrl: null,
  lastSyncSummary: null,
  lastError: null,
  updatedAt: new Date(0).toISOString(),
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function getSetting<T>(key: string, fallback: T): T {
  const store = loadStore();
  const row = (store.app_settings || []).find((s: any) => s && s.key === key);
  if (!row || row.value === undefined || row.value === null) return fallback;
  return row.value as T;
}

async function putSetting(key: string, value: unknown): Promise<void> {
  const store = loadStore(true);
  if (!Array.isArray(store.app_settings)) store.app_settings = [];
  const idx = store.app_settings.findIndex((s: any) => s && s.key === key);
  const entry = { key, value, updated_at: new Date().toISOString() };
  if (idx >= 0) store.app_settings[idx] = entry;
  else store.app_settings.push(entry);
  saveStore(store);
  await setKvSetting(key, value).catch(() => {});
}

export function maskToken(token: string): string {
  const t = String(token || "").trim();
  if (!t) return "";
  if (t.length <= 10) return "ghp_••••";
  return `${t.slice(0, 6)}••••••${t.slice(-4)}`;
}

export function resolveGithubToken(): { token: string; source: "env" | "panel" | "none" } {
  const panelTok = String(getSetting<string>(GITHUB_SYNC_TOKEN_KEY, "") || "").trim();
  if (panelTok) return { token: panelTok, source: "panel" };
  const envTok = String(process.env.GITHUB_TOKEN || "").trim();
  if (envTok) return { token: envTok, source: "env" };
  return { token: "", source: "none" };
}

export async function getGithubSyncConfig(): Promise<GithubSyncConfig> {
  const saved = getSetting<Partial<GithubSyncConfig>>(GITHUB_SYNC_CONFIG_KEY, {});
  const releaseCfg = await getReleaseDistributionConfig();
  const repo = saved.repo || releaseCfg.githubRepo || DEFAULT_GITHUB_SYNC_CONFIG.repo;
  return {
    repo,
    branch: saved.branch || DEFAULT_GITHUB_SYNC_CONFIG.branch,
    autoSync: saved.autoSync !== undefined ? Boolean(saved.autoSync) : DEFAULT_GITHUB_SYNC_CONFIG.autoSync,
    lastSyncAt: saved.lastSyncAt || null,
    lastCommitSha: saved.lastCommitSha || null,
    lastCommitUrl: saved.lastCommitUrl || null,
    lastSyncSummary: saved.lastSyncSummary || null,
    lastError: saved.lastError || null,
    workflowWarning: saved.workflowWarning || null,
    updatedAt: saved.updatedAt || DEFAULT_GITHUB_SYNC_CONFIG.updatedAt,
  };
}

export async function saveGithubAutomationSettings(input: {
  repo?: string;
  branch?: string;
  autoSync?: boolean;
  githubToken?: string;
  clearToken?: boolean;
}) {
  const cur = await getGithubSyncConfig();
  const nextRepo = input.repo !== undefined ? normalizeGithubRepoSlug(input.repo) : cur.repo;
  const cleanBranch =
    typeof input.branch === "string" && input.branch.trim()
      ? input.branch.trim().replace(/[^A-Za-z0-9_.\-/]/g, "").slice(0, 64)
      : cur.branch;

  if (input.clearToken) {
    await putSetting(GITHUB_SYNC_TOKEN_KEY, "");
  } else if (typeof input.githubToken === "string" && input.githubToken.trim()) {
    const cleanTok = input.githubToken.trim();
    if (cleanTok.length < 16) {
      throw new Error("Geçersiz GitHub Token formatı (en az 16 karakter olmalıdır).");
    }
    await putSetting(GITHUB_SYNC_TOKEN_KEY, cleanTok);
  }

  const next: GithubSyncConfig = {
    ...cur,
    repo: nextRepo || DEFAULT_GITHUB_SYNC_CONFIG.repo,
    branch: cleanBranch || "main",
    autoSync: input.autoSync !== undefined ? Boolean(input.autoSync) : cur.autoSync,
    updatedAt: new Date().toISOString(),
  };
  await putSetting(GITHUB_SYNC_CONFIG_KEY, next);
  return getGithubAutomationStatus();
}

function githubHeaders(token?: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    "User-Agent": "TG-NexoRA-TV-AutoSync/2.0",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function fetchGithubWorkflowRuns(
  repoInput?: string,
  limit = 6,
): Promise<{ runs: GithubWorkflowRunSummary[]; error?: string }> {
  const cfg = await getGithubSyncConfig();
  const repo = normalizeGithubRepoSlug(repoInput || cfg.repo);
  if (!repo) return { runs: [], error: "GitHub depo adı tanımlı değil." };

  const { token } = resolveGithubToken();
  const hdrs = githubHeaders(token || undefined);
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/runs?per_page=${Math.min(15, Math.max(1, limit))}`,
      {
        headers: hdrs,
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!res.ok) {
      return { runs: [], error: `GitHub Actions HTTP ${res.status}` };
    }
    const data: any = await res.json();
    const runs: GithubWorkflowRunSummary[] = Array.isArray(data?.workflow_runs)
      ? data.workflow_runs.map((r: any) => ({
          id: Number(r.id),
          name: String(r.name || r.display_title || "Workflow"),
          status: String(r.status || "unknown"),
          conclusion: r.conclusion ? String(r.conclusion) : null,
          headBranch: String(r.head_branch || ""),
          headSha: String(r.head_sha || "").slice(0, 7),
          htmlUrl: String(r.html_url || `https://github.com/${repo}/actions`),
          createdAt: String(r.created_at || ""),
          updatedAt: String(r.updated_at || ""),
          event: String(r.event || ""),
        }))
      : [];

    // Fetch per-platform job breakdown for the latest 2 runs so admin sees exact failing OS/step
    await Promise.allSettled(
      runs.slice(0, 2).map(async (run) => {
        const jRes = await fetch(`https://api.github.com/repos/${repo}/actions/runs/${run.id}/jobs?per_page=20`, {
          headers: hdrs,
          signal: AbortSignal.timeout(5500),
        });
        if (!jRes.ok) return;
        const jData: any = await jRes.json().catch(() => null);
        if (!Array.isArray(jData?.jobs)) return;
        run.jobs = jData.jobs.map((j: any) => {
          const failedStepObj = Array.isArray(j.steps)
            ? j.steps.find((st: any) => st?.conclusion === "failure" || st?.conclusion === "timed_out")
            : null;
          return {
            id: Number(j.id),
            name: String(j.name || "Job"),
            status: String(j.status || "unknown"),
            conclusion: j.conclusion ? String(j.conclusion) : null,
            failedStep: failedStepObj?.name ? String(failedStepObj.name) : null,
            htmlUrl: String(j.html_url || run.htmlUrl),
          };
        });
      }),
    );

    return { runs };
  } catch (err: any) {
    return { runs: [], error: err?.message || "GitHub Actions sorgusu zaman aşımı." };
  }
}

export async function getGithubAutomationStatus(includeRuns = true) {
  const cfg = await getGithubSyncConfig();
  const { token, source } = resolveGithubToken();
  const runsResult = includeRuns ? await fetchGithubWorkflowRuns(cfg.repo, 6) : { runs: [] };

  return {
    ok: true,
    repo: cfg.repo,
    branch: cfg.branch,
    autoSync: cfg.autoSync,
    hasToken: Boolean(token),
    tokenSource: source,
    tokenMasked: token ? maskToken(token) : "",
    lastSyncAt: cfg.lastSyncAt,
    lastCommitSha: cfg.lastCommitSha,
    lastCommitUrl: cfg.lastCommitUrl,
    lastSyncSummary: cfg.lastSyncSummary,
    lastError: cfg.lastError,
    workflowWarning: cfg.workflowWarning || null,
    workflowRuns: runsResult.runs,
    runsError: runsResult.error || null,
    syncInProgress: Boolean(pushInFlight),
  };
}

export function readBuildWorkflowYaml(): string {
  const wfPath = path.join(process.cwd(), ".github", "workflows", "build-all-platforms.yml");
  if (!fs.existsSync(wfPath)) return "";
  return fs.readFileSync(wfPath, "utf8");
}

const IGNORED_ANY_DEPTH_DIRS = new Set([
  "node_modules",
  ".cache",
  ".git",
  ".aistudio",
  ".vite",
]);

const IGNORED_ROOT_DIRS = new Set([
  "dist",
  "build",
  "coverage",
  "data",
  "release-artifacts",
  "android-build",
  "skills",
  "tmp",
  "logs",
]);

const IGNORED_BASENAMES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  ".DS_Store",
  "Thumbs.db",
  "firebase-applet-config.json",
]);

function shouldExcludeRelPath(rel: string): boolean {
  const clean = rel.replace(/\\/g, "/");
  if (!clean) return true;
  const base = path.posix.basename(clean).toLowerCase();
  if (base.startsWith(".env") && base !== ".env.example") return true;
  if (base.includes("firebase-adminsdk") || base.includes("service-account")) return true;
  if (clean.startsWith("public/assets/aistudio/Screenshot_")) return true;
  if (clean.startsWith("public/assets/channel-logos/captured/")) return true;
  if (/\.(?:log|pid|db|sqlite|pem|key|p12|pfx)$/i.test(clean)) return true;
  return false;
}

const SENSITIVE_REMOTE_BASENAMES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  "firebase-applet-config.json",
]);

export function findRemoteSensitivePathsToPrune(remotePaths: Iterable<string>): string[] {
  const out: string[] = [];
  for (const raw of remotePaths) {
    const clean = String(raw || "").replace(/\\/g, "/");
    if (!clean) continue;
    const base = path.posix.basename(clean).toLowerCase();
    if (
      clean.startsWith("data/") ||
      SENSITIVE_REMOTE_BASENAMES.has(base) ||
      (base.startsWith(".env") && base !== ".env.example") ||
      base.includes("firebase-adminsdk") ||
      base.includes("service-account") ||
      /\.(?:pem|key|p12|pfx)$/i.test(base)
    ) {
      out.push(clean);
    }
  }
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

export type SyncableWorkspaceFile = {
  relPath: string;
  absPath: string;
  sha1: string;
  size: number;
  mode: "100644" | "100755";
};

export function collectSyncableWorkspaceFiles(rootDir = process.cwd()): SyncableWorkspaceFile[] {
  const out: SyncableWorkspaceFile[] = [];

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (IGNORED_ANY_DEPTH_DIRS.has(entry.name)) continue;
        if (!rel.includes("/") && IGNORED_ROOT_DIRS.has(entry.name)) continue;
        walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      if (IGNORED_BASENAMES.has(entry.name)) continue;
      if (shouldExcludeRelPath(rel)) continue;

      const stat = fs.statSync(abs);
      if (stat.size > 2_500_000) continue; // skip >2.5MB binary artifacts
      const buf = fs.readFileSync(abs);
      const blobHeader = Buffer.from(`blob ${buf.length}\0`, "utf8");
      const sha1 = crypto.createHash("sha1").update(blobHeader).update(buf).digest("hex");
      const isExec = rel.endsWith(".sh") || Boolean(stat.mode & 0o111 && rel.startsWith("packaging/"));
      out.push({
        relPath: rel,
        absPath: abs,
        sha1,
        size: buf.length,
        mode: isExec ? "100755" : "100644",
      });
    }
  };

  walk(rootDir);
  out.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return out;
}

async function githubMutationWithRetry(
  url: string,
  init: RequestInit,
  label: string,
): Promise<Response> {
  const backoffSec = [6, 15, 32, 62];
  for (let attempt = 0; attempt <= backoffSec.length; attempt++) {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(25_000),
    });
    if (res.ok) return res;

    const retryAfterHdr = Number(res.headers.get("retry-after") || "0");
    const isRateLimit = res.status === 429 || (res.status === 403 && attempt < backoffSec.length);
    const bodyText = await res.text().catch(() => "");

    if (
      res.status === 403 &&
      /refusing to allow|without `workflow` scope/i.test(bodyText)
    ) {
      throw new Error(
        `${label}: HTTP 403 (.github/workflows güncellemesi için GitHub Token'da 'workflow' / 'Workflows: Read and write' yetkisi gerekir) ${bodyText.slice(0, 120)}`,
      );
    }

    if (res.status === 403 && /resource not accessible/i.test(bodyText)) {
      const isWf = /\.github\/workflows/i.test(label);
      throw new Error(
        isWf
          ? `${label}: HTTP 403 (.github/workflows güncellemesi için GitHub Token'da 'Workflows: Read and write' yetkisi gerekir)`
          : `${label}: HTTP 403 — Mevcut GitHub Token'da bu depo için 'Contents: Read and write' (veya Classic PAT'te 'repo') yazma izni yok; Admin panelinden yazma yetkili yeni bir Token kaydedin.`,
      );
    }

    if (isRateLimit && attempt < backoffSec.length) {
      const waitMs = Math.max(backoffSec[attempt], Number.isFinite(retryAfterHdr) ? retryAfterHdr : 0) * 1000;
      await sleep(waitMs);
      continue;
    }

    throw new Error(`${label}: HTTP ${res.status} ${bodyText.slice(0, 150)}`);
  }
  throw new Error(`${label}: GitHub hız sınırı aşıldı.`);
}

async function commitChunkToBranch(params: {
  repo: string;
  branch: string;
  headers: Record<string, string>;
  headCommitSha: string;
  baseTreeSha: string;
  files: SyncableWorkspaceFile[];
  deletePaths?: string[];
  commitMessage: string;
}): Promise<{ commitSha: string; treeSha: string }> {
  const { repo, branch, headers, headCommitSha, baseTreeSha, files, deletePaths, commitMessage } = params;
  const treeEntries: Array<{ path: string; mode: string; type: "blob"; sha: string | null }> = [];

  for (const delPath of deletePaths || []) {
    treeEntries.push({
      path: delPath,
      mode: "100644",
      type: "blob",
      sha: null,
    });
  }

  // Serial upload with pacing prevents GitHub secondary rate limit (HTTP 403)
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const contentB64 = fs.readFileSync(f.absPath).toString("base64");
    const blobRes = await githubMutationWithRetry(
      `https://api.github.com/repos/${repo}/git/blobs`,
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ content: contentB64, encoding: "base64" }),
      },
      `Blob yüklenemedi (${f.relPath})`,
    );
    const blobJson: any = await blobRes.json();
    treeEntries.push({
      path: f.relPath,
      mode: f.mode,
      type: "blob",
      sha: String(blobJson.sha),
    });
    if (i < files.length - 1) {
      await sleep(220);
    }
  }

  const newTreeRes = await githubMutationWithRetry(
    `https://api.github.com/repos/${repo}/git/trees`,
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeEntries,
      }),
    },
    "GitHub yeni ağaç oluşturulamadı",
  );
  const newTreeJson: any = await newTreeRes.json();

  const newCommitRes = await githubMutationWithRetry(
    `https://api.github.com/repos/${repo}/git/commits`,
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: commitMessage,
        tree: newTreeJson.sha,
        parents: [headCommitSha],
      }),
    },
    "GitHub commit oluşturulamadı",
  );
  const newCommitJson: any = await newCommitRes.json();
  const newCommitSha = String(newCommitJson.sha);

  await githubMutationWithRetry(
    `https://api.github.com/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
    {
      method: "PATCH",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ sha: newCommitSha, force: false }),
    },
    `GitHub dalı (${branch}) güncellenemedi`,
  );

  return {
    commitSha: newCommitSha,
    treeSha: String(newTreeJson.sha),
  };
}

let pushInFlight: Promise<any> | null = null;

export function isGithubPushInFlight(): boolean {
  return Boolean(pushInFlight);
}

export async function pushWorkspaceToGithub(opts: {
  commitMessage?: string;
  repo?: string;
  branch?: string;
  dispatchWorkflow?: boolean;
} = {}): Promise<{
  ok: boolean;
  changedFiles: number;
  commitSha?: string;
  commitUrl?: string;
  workflowTriggered?: boolean;
  summary: string;
  error?: string;
}> {
  if (pushInFlight) {
    return pushInFlight;
  }

  const run = async () => {
    const cfg = await getGithubSyncConfig();
    const repo = normalizeGithubRepoSlug(opts.repo || cfg.repo);
    const branch = (opts.branch || cfg.branch || "main").trim();
    const { token } = resolveGithubToken();

    if (!token) {
      const errMsg =
        "Otomatik GitHub yüklemesi için GITHUB_TOKEN gereklidir. Sırlar bölümüne veya GitHub Senkronizasyon kartına bir Personal Access Token (contents + workflow yazma izni) ekleyin.";
      await putSetting(GITHUB_SYNC_CONFIG_KEY, { ...cfg, lastError: errMsg, updatedAt: new Date().toISOString() });
      return { ok: false, changedFiles: 0, summary: errMsg, error: errMsg };
    }

    const headers = githubHeaders(token);
    try {
      // 1. Resolve branch head commit & tree
      const refRes = await fetch(`https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (!refRes.ok) {
        throw new Error(`GitHub dalı (${branch}) okunamadı: HTTP ${refRes.status}`);
      }
      const refJson: any = await refRes.json();
      let headCommitSha = String(refJson?.object?.sha || "");
      if (!headCommitSha) throw new Error("GitHub HEAD commit SHA alınamadı.");

      const commitRes = await fetch(`https://api.github.com/repos/${repo}/git/commits/${headCommitSha}`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (!commitRes.ok) {
        throw new Error(`GitHub commit ağacı okunamadı: HTTP ${commitRes.status}`);
      }
      const commitJson: any = await commitRes.json();
      let baseTreeSha = String(commitJson?.tree?.sha || "");

      const treeRes = await fetch(
        `https://api.github.com/repos/${repo}/git/trees/${baseTreeSha}?recursive=1`,
        { headers, signal: AbortSignal.timeout(15_000) },
      );
      if (!treeRes.ok) {
        throw new Error(`GitHub dosya ağacı okunamadı: HTTP ${treeRes.status}`);
      }
      const treeJson: any = await treeRes.json();
      const remoteShas = new Map<string, string>();
      if (Array.isArray(treeJson?.tree)) {
        for (const node of treeJson.tree) {
          if (node?.type === "blob" && node?.path && node?.sha) {
            remoteShas.set(String(node.path), String(node.sha));
          }
        }
      }

      // 2. Compare workspace files via exact Git SHA-1 and detect sensitive remote files to prune
      const localFiles = collectSyncableWorkspaceFiles();
      const changed = localFiles.filter((f) => remoteShas.get(f.relPath) !== f.sha1);
      const prunePaths = findRemoteSensitivePathsToPrune(remoteShas.keys());

      if (changed.length === 0 && prunePaths.length === 0) {
        let workflowTriggered = false;
        if (opts.dispatchWorkflow) {
          const dispRes = await fetch(
            `https://api.github.com/repos/${repo}/actions/workflows/build-all-platforms.yml/dispatches`,
            {
              method: "POST",
              headers: { ...headers, "Content-Type": "application/json" },
              body: JSON.stringify({ ref: branch }),
              signal: AbortSignal.timeout(10_000),
            },
          );
          workflowTriggered = dispRes.ok;
        }
        const summary = workflowTriggered
          ? "Tüm dosyalar GitHub ile güncel; çoklu platform derleme iş akışı manuel tetiklendi."
          : "Tüm kaynak dosyalar zaten GitHub ile birebir güncel (değişiklik yok).";
        await putSetting(GITHUB_SYNC_CONFIG_KEY, {
          ...cfg,
          lastSyncAt: new Date().toISOString(),
          lastCommitSha: headCommitSha,
          lastCommitUrl: `https://github.com/${repo}/commit/${headCommitSha}`,
          lastSyncSummary: summary,
          lastError: null,
          updatedAt: new Date().toISOString(),
        });
        return {
          ok: true,
          changedFiles: 0,
          commitSha: headCommitSha,
          commitUrl: `https://github.com/${repo}/commit/${headCommitSha}`,
          workflowTriggered,
          summary,
        };
      }

      // 3. Split changed files into non-workflow code, assets, and .github/workflows/*.
      // Pushing code & assets FIRST ensures missing `workflow` scope on a PAT never blocks app commits or CI builds.
      const workflowFiles = changed.filter((f) => f.relPath.startsWith(".github/workflows/"));
      const assetFiles = changed.filter((f) => f.relPath.startsWith("public/assets/"));
      const codeFiles = changed.filter(
        (f) => !f.relPath.startsWith("public/assets/") && !f.relPath.startsWith(".github/workflows/"),
      );

      const CODE_CHUNK_SIZE = 40;
      const ASSET_CHUNK_SIZE = 35;
      const mainChunks: Array<{ files: SyncableWorkspaceFile[]; deletePaths?: string[]; label: string; skipCi: boolean }> = [];

      for (let i = 0; i < codeFiles.length; i += CODE_CHUNK_SIZE) {
        const slice = codeFiles.slice(i, i + CODE_CHUNK_SIZE);
        const isLastCodeChunk = i + CODE_CHUNK_SIZE >= codeFiles.length;
        mainChunks.push({
          files: slice,
          deletePaths: i === 0 && prunePaths.length > 0 ? prunePaths : undefined,
          label: `kod/derleme (${slice.length} dosya)`,
          skipCi: !isLastCodeChunk,
        });
      }

      for (let i = 0; i < assetFiles.length; i += ASSET_CHUNK_SIZE) {
        const slice = assetFiles.slice(i, i + ASSET_CHUNK_SIZE);
        mainChunks.push({
          files: slice,
          deletePaths: mainChunks.length === 0 && i === 0 && prunePaths.length > 0 ? prunePaths : undefined,
          label: `medya varlıkları (${slice.length} dosya)`,
          skipCi: codeFiles.length > 0, // skip duplicate CI run if code commit already triggered CI
        });
      }

      if (mainChunks.length === 0 && prunePaths.length > 0) {
        mainChunks.push({
          files: [],
          deletePaths: prunePaths,
          label: `gizli/hassas dosya temizliği (${prunePaths.length} dosya)`,
          skipCi: true,
        });
      }

      let uploadedTotal = 0;
      for (let idx = 0; idx < mainChunks.length; idx++) {
        const chunk = mainChunks[idx];
        const baseMsg =
          (opts.commitMessage || "").trim() ||
          `chore: TG NexoRA TV otomatik senkronizasyon — ${chunk.label}`;
        const commitMsg = chunk.skipCi ? `${baseMsg} [skip ci]` : baseMsg;

        await putSetting(GITHUB_SYNC_CONFIG_KEY, {
          ...cfg,
          repo,
          branch,
          lastSyncSummary: `GitHub'a yükleniyor: parça ${idx + 1}/${mainChunks.length} (${uploadedTotal}/${changed.length} dosya)...`,
          lastError: null,
          updatedAt: new Date().toISOString(),
        });

        const resCommit = await commitChunkToBranch({
          repo,
          branch,
          headers,
          headCommitSha,
          baseTreeSha,
          files: chunk.files,
          deletePaths: chunk.deletePaths,
          commitMessage: commitMsg,
        });

        headCommitSha = resCommit.commitSha;
        baseTreeSha = resCommit.treeSha;
        uploadedTotal += chunk.files.length + (chunk.deletePaths?.length || 0);

        // Checkpoint progress immediately onto DB after every chunk
        await putSetting(GITHUB_SYNC_CONFIG_KEY, {
          ...cfg,
          repo,
          branch,
          lastSyncAt: new Date().toISOString(),
          lastCommitSha: headCommitSha,
          lastCommitUrl: `https://github.com/${repo}/commit/${headCommitSha}`,
          lastSyncSummary: `GitHub parça ${idx + 1}/${mainChunks.length} tamamlandı (${uploadedTotal}/${changed.length} dosya).`,
          lastError: null,
          updatedAt: new Date().toISOString(),
        });

        if (idx < mainChunks.length - 1) {
          await sleep(1500);
        }
      }

      let workflowWarning: string | null = null;
      let workflowTriggered = codeFiles.length > 0;

      if (workflowFiles.length > 0) {
        try {
          const wfRes = await commitChunkToBranch({
            repo,
            branch,
            headers,
            headCommitSha,
            baseTreeSha,
            files: workflowFiles,
            commitMessage: `${(opts.commitMessage || "").trim() || "ci: çoklu platform derleme iş akışını güncelle"}`,
          });
          headCommitSha = wfRes.commitSha;
          baseTreeSha = wfRes.treeSha;
          uploadedTotal += workflowFiles.length;
          workflowTriggered = true;
          workflowWarning = null;
        } catch (wfErr: any) {
          const wfMsg = wfErr?.message || String(wfErr);
          if (/403|workflow|Resource not accessible/i.test(wfMsg)) {
            workflowWarning =
              "Kod değişiklikleri GitHub'a gönderildi; ancak mevcut GitHub Token'da 'workflow' (Workflows: Read & Write) yetkisi bulunmadığı için .github/workflows/build-all-platforms.yml güncellenemedi. Token'a 'workflow' izni verip tekrar deneyebilir veya aşağıdaki YAML'ı GitHub'a yapıştırabilirsiniz.";
          } else {
            throw wfErr;
          }
        }
      }

      if (opts.dispatchWorkflow && !workflowTriggered) {
        const dispRes = await fetch(
          `https://api.github.com/repos/${repo}/actions/workflows/build-all-platforms.yml/dispatches`,
          {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({ ref: branch }),
            signal: AbortSignal.timeout(10_000),
          },
        ).catch(() => null);
        workflowTriggered = Boolean(dispRes?.ok);
      }

      const commitUrl = `https://github.com/${repo}/commit/${headCommitSha}`;
      const summary =
        uploadedTotal > 0
          ? `${uploadedTotal} dosya GitHub (${repo}@${branch}) üzerine gönderildi ve çoklu platform derlemesi başlatıldı.`
          : "Kod dosyaları GitHub ile güncel; yalnızca workflow dosyası için PAT 'workflow' izni bekleniyor.";

      await putSetting(GITHUB_SYNC_CONFIG_KEY, {
        ...cfg,
        repo,
        branch,
        lastSyncAt: new Date().toISOString(),
        lastCommitSha: headCommitSha,
        lastCommitUrl: commitUrl,
        lastSyncSummary: summary,
        lastError: null,
        workflowWarning,
        updatedAt: new Date().toISOString(),
      });

      await logAudit({
        action: "github.auto_push",
        source: "admin",
        level: workflowWarning ? "warn" : "success",
        message: `${summary} (${headCommitSha.slice(0, 7)})`,
      });

      return {
        ok: true,
        changedFiles: uploadedTotal,
        commitSha: headCommitSha,
        commitUrl,
        workflowTriggered,
        workflowWarning: workflowWarning || undefined,
        summary,
      };
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      await putSetting(GITHUB_SYNC_CONFIG_KEY, {
        ...cfg,
        lastError: errMsg,
        updatedAt: new Date().toISOString(),
      });
      await logAudit({
        action: "github.auto_push_error",
        source: "admin",
        level: "warn",
        message: `GitHub otomatik senkronizasyon uyarısı: ${errMsg}`,
      });
      return { ok: false, changedFiles: 0, summary: errMsg, error: errMsg };
    }
  };

  pushInFlight = run().finally(() => {
    pushInFlight = null;
  });
  return pushInFlight;
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

export function queueAutoGithubSync(reason: string): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(async () => {
    debounceTimer = null;
    try {
      const cfg = await getGithubSyncConfig();
      const { token } = resolveGithubToken();
      if (!cfg.autoSync || !token) return;
      await pushWorkspaceToGithub({ commitMessage: `auto-sync: ${reason}` });
    } catch {
      // non-fatal background sync
    }
  }, 4_000);
  debounceTimer.unref?.();
}
