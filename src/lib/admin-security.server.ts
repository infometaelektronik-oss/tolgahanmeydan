// SERVER-ONLY: Hardened Admin Authentication, RFC 6238 TOTP 2FA, Captcha, Rate Limiter & Upload Security Scanner.
// Zero Vite path aliases — compatible with Node.js native ESM type-stripping (`node server.ts`).

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import QRCode from "qrcode";
import { loadStore, saveStore } from "../db/native-db.ts";
import { logAudit } from "./audit.server.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";

const CREDENTIALS_KEY = "admin_credentials";
const SIGNING_KEY_SETTING = "session_signing_key";
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const CAPTCHA_TTL_MS = 5 * 60 * 1000; // 5 minutes
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

export type StoredAdminCredentials = {
  username: string;
  passwordHash: string;
  totpSecret?: string;
  recoveryCodeHashes: string[];
  createdAt: string;
  updatedAt: string;
};

export type AdminTokenPayload = {
  sub: string;
  username: string;
  role: "admin";
  iat: number;
  exp: number;
  jti: string;
};

// In-memory security state (per server instance)
const captchaStore = new Map<string, { answer: string; expiresAt: number }>();
const revokedTokens = new Map<string, number>(); // jti -> exp timestamp
const loginAttempts = new Map<string, { count: number; firstAt: number; lockedUntil: number }>();

function cleanupExpiredSecurityMaps() {
  const now = Date.now();
  for (const [nonce, entry] of captchaStore) {
    if (entry.expiresAt <= now) captchaStore.delete(nonce);
  }
  for (const [jti, exp] of revokedTokens) {
    if (exp <= now) revokedTokens.delete(jti);
  }
  for (const [ip, rec] of loginAttempts) {
    if (rec.lockedUntil <= now && now - rec.firstAt > LOGIN_WINDOW_MS) {
      loginAttempts.delete(ip);
    }
  }
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) return cfIp.trim();
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function getSigningSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const store = loadStore(true);
  const settings = Array.isArray(store.app_settings) ? store.app_settings : [];
  const existing = settings.find((s: any) => s.key === SIGNING_KEY_SETTING)?.value;
  if (typeof existing === "string" && existing.length >= 32) {
    return existing;
  }
  const fresh = crypto.randomBytes(32).toString("hex");
  const nextSettings = settings.filter((s: any) => s.key !== SIGNING_KEY_SETTING);
  nextSettings.push({
    key: SIGNING_KEY_SETTING,
    value: fresh,
    updated_at: new Date().toISOString(),
  });
  store.app_settings = nextSettings;
  saveStore(store);
  return fresh;
}

function upsertAppSetting(key: string, value: unknown) {
  const store = loadStore(true);
  if (!Array.isArray(store.app_settings)) store.app_settings = [];
  const idx = store.app_settings.findIndex((s: any) => s.key === key);
  const record = { key, value, updated_at: new Date().toISOString() };
  if (idx >= 0) store.app_settings[idx] = record;
  else store.app_settings.push(record);
  saveStore(store);

  import("./cloudsql-sync.server.ts")
    .then(({ setKvSetting }) => setKvSetting(key, value))
    .catch(() => {});
}

export function getStoredAdminCredentials(): StoredAdminCredentials | null {
  const store = loadStore(true);
  const settings = Array.isArray(store.app_settings) ? store.app_settings : [];
  const raw = settings.find((s: any) => s.key === CREDENTIALS_KEY)?.value;
  if (!raw || typeof raw !== "object") return null;
  if (!raw.username || !raw.passwordHash) return null;
  return raw as StoredAdminCredentials;
}

export function isEnvAdminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length >= 6);
}

export function getAdminAuthStatus() {
  const creds = getStoredAdminCredentials();
  const envConfigured = isEnvAdminConfigured();
  return {
    configured: Boolean(creds || envConfigured),
    setupRequired: !creds && !envConfigured,
    totpRequired: Boolean(creds?.totpSecret),
    usernameHint: creds?.username || (envConfigured ? process.env.ADMIN_USERNAME || "admin" : undefined),
  };
}

// ---------- Password Hashing (scrypt + constant-time) ----------
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function normalizeAdminUsername(raw: unknown): string {
  return String(raw || "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/\u0307/g, "");
}

// ---------- RFC 6238 TOTP (SHA-1, 6 digits, 30s period) ----------
export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(str: string): Buffer {
  const cleaned = str.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(username: string, secretBase32: string, issuer = "TG NexoRA TV"): string {
  const label = encodeURIComponent(`${issuer}:${username}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpAt(secretBase32: string, timeMs: number = Date.now(), stepSeconds = 30): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timeMs / 1000 / stepSeconds);
  const buf = Buffer.alloc(8);
  const hi = Math.floor(counter / 0x100000000);
  const lo = counter >>> 0;
  buf.writeUInt32BE(hi, 0);
  buf.writeUInt32BE(lo, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secretBase32: string, inputCode: string, windowSteps = 1, timeMs = Date.now()): boolean {
  const normalized = String(inputCode || "").replace(/\s+/g, "").trim();
  if (!/^\d{6}$/.test(normalized)) return false;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = computeTotpAt(secretBase32, timeMs + delta * 30_000);
    if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(normalized))) {
      return true;
    }
  }
  return false;
}

export async function generateSetupPreview(username = "admin") {
  const status = getAdminAuthStatus();
  if (!status.setupRequired) {
    throw new Error("Yönetici kurulumu zaten tamamlanmış.");
  }
  const cleanUser = normalizeAdminUsername(username || "admin").replace(/[^a-z0-9._-]/g, "") || "admin";
  const secret = generateTotpSecret();
  const otpauthUri = buildOtpAuthUri(cleanUser, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 1,
    color: { dark: "#0f172a", light: "#ffffff" },
  });
  return { secret, otpauthUri, qrDataUrl };
}

export function setupAdminCredentials(input: {
  username: string;
  password: string;
  totpSecret: string;
  totpCode: string;
}) {
  const existing = getStoredAdminCredentials();
  if (existing || isEnvAdminConfigured()) {
    const err = new Error("Yönetici hesabı zaten kurulu. Yeniden kurulum yetkisizdir.") as Error & { status?: number };
    err.status = 403;
    throw err;
  }

  const username = normalizeAdminUsername(input.username);
  const password = String(input.password || "");
  const totpSecret = String(input.totpSecret || "").trim().toUpperCase();
  const totpCode = String(input.totpCode || "").trim();

  if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
    throw new Error("Kullanıcı adı 3-40 karakter arasında yalnızca harf, rakam veya . _ - içerebilir.");
  }
  if (password.length < 8) {
    throw new Error("Şifre en az 8 karakter olmalıdır.");
  }
  if (!/^[A-Z2-7]{16,64}$/.test(totpSecret)) {
    throw new Error("Geçersiz 2FA anahtarı.");
  }
  if (!verifyTotpCode(totpSecret, totpCode)) {
    throw new Error("6 haneli Authenticator doğrulama kodu geçersiz. Lütfen saatinizi kontrol edip tekrar deneyin.");
  }

  const recoveryCodes = Array.from({ length: 8 }, () =>
    `${crypto.randomBytes(2).toString("hex").toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`
  );
  const recoveryCodeHashes = recoveryCodes.map((c) => hashPassword(c));

  const now = new Date().toISOString();
  const record: StoredAdminCredentials = {
    username,
    passwordHash: hashPassword(password),
    totpSecret,
    recoveryCodeHashes,
    createdAt: now,
    updatedAt: now,
  };
  upsertAppSetting(CREDENTIALS_KEY, record);

  return { ok: true, username, recoveryCodes };
}

export async function changeAdminCredentials(input: {
  currentPassword: string;
  newUsername?: string;
  newPassword: string;
  actorUsername: string;
}) {
  const curPass = String(input.currentPassword || "");
  const newPass = String(input.newPassword || "");
  if (newPass.length < 8) {
    throw new Error("Yeni şifre en az 8 karakter olmalıdır.");
  }

  const creds = getStoredAdminCredentials();
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  const envUser = (process.env.ADMIN_USERNAME || "admin").trim();

  let currentOk = false;
  if (creds && verifyPassword(curPass, creds.passwordHash)) {
    currentOk = true;
  } else if (envPass && timingSafeStringMatch(curPass, envPass)) {
    currentOk = true;
  }

  if (!currentOk) {
    throw new Error("Mevcut şifre doğrulanamadı.");
  }

  const desiredRaw = (input.newUsername || creds?.username || input.actorUsername || envUser).trim();
  const norm = normalizeAdminUsername(desiredRaw);
  if (norm.length < 3 || norm.length > 40) {
    throw new Error("Kullanıcı adı 3-40 karakter arasında olmalıdır.");
  }

  const now = new Date().toISOString();
  const nextRecord: StoredAdminCredentials = {
    username: desiredRaw,
    passwordHash: hashPassword(newPass),
    totpSecret: creds?.totpSecret,
    recoveryCodeHashes: creds?.recoveryCodeHashes || [],
    createdAt: creds?.createdAt || now,
    updatedAt: now,
  };
  upsertAppSetting(CREDENTIALS_KEY, nextRecord);

  await logAudit({
    action: "auth.credentials_updated",
    source: "security",
    level: "success",
    actorLabel: desiredRaw,
    message: `Yönetici giriş şifresi güncellendi (${desiredRaw}).`,
  });

  return { ok: true, username: desiredRaw };
}

export async function resetAdminPasswordWithRecovery(input: {
  username: string;
  recoveryCode: string;
  newPassword: string;
  ip?: string;
}) {
  const ip = input.ip || "recovery";
  const lock = checkLoginLockout(ip);
  if (lock.locked) {
    throw new Error(`Çok fazla başarısız deneme. ${Math.ceil(lock.retryAfterSec / 60)} dakika sonra tekrar deneyin.`);
  }
  const creds = getStoredAdminCredentials();
  if (!creds) {
    throw new Error("Kayıtlı yönetici hesabı bulunamadı. Lütfen ilk kurulum adımını tamamlayın.");
  }
  const normUser = normalizeAdminUsername(input.username);
  if (normUser !== normalizeAdminUsername(creds.username)) {
    await recordFailedLogin(ip, normUser, "Kurtarma sıfırlama: kullanıcı eşleşmedi");
    throw new Error("Kullanıcı adı eşleşmiyor.");
  }
  const newPass = String(input.newPassword || "");
  if (newPass.length < 8) {
    throw new Error("Yeni şifre en az 8 karakter olmalıdır.");
  }
  const codeUpper = String(input.recoveryCode || "").trim().toUpperCase();
  const idx = Array.isArray(creds.recoveryCodeHashes)
    ? creds.recoveryCodeHashes.findIndex((h) => verifyPassword(codeUpper, h))
    : -1;
  if (idx < 0) {
    await recordFailedLogin(ip, normUser, "Kurtarma sıfırlama: geçersiz kurtarma kodu");
    throw new Error("Kurtarma kodu geçersiz veya daha önce kullanılmış.");
  }

  clearLoginFailures(ip);
  creds.recoveryCodeHashes.splice(idx, 1);
  creds.passwordHash = hashPassword(newPass);
  creds.updatedAt = new Date().toISOString();
  upsertAppSetting(CREDENTIALS_KEY, creds);

  await logAudit({
    action: "auth.recovery_reset",
    source: "security",
    level: "warn",
    actorLabel: creds.username,
    message: `Yönetici şifresi tek seferlik kurtarma kodu ile yenilendi (${creds.username}).`,
  });

  return { ok: true, username: creds.username };
}

export async function generateAuthorized2FAPreview(username = "admin") {
  const cleanUser = normalizeAdminUsername(username || "admin") || "admin";
  const secret = generateTotpSecret();
  const otpauthUri = buildOtpAuthUri(cleanUser, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 1,
    color: { dark: "#0f172a", light: "#ffffff" },
  });
  return { secret, otpauthUri, qrDataUrl };
}

export async function enableAuthorized2FA(input: {
  username: string;
  totpSecret: string;
  totpCode: string;
}) {
  const secret = String(input.totpSecret || "").trim().toUpperCase();
  const code = String(input.totpCode || "").trim();
  if (!/^[A-Z2-7]{16,64}$/.test(secret)) {
    throw new Error("Geçersiz 2FA anahtarı.");
  }
  if (!verifyTotpCode(secret, code)) {
    throw new Error("6 haneli Authenticator kodu geçersiz.");
  }

  const creds = getStoredAdminCredentials();
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  const passwordHash = creds?.passwordHash || (envPass ? hashPassword(envPass) : "");
  if (!passwordHash) {
    throw new Error("Önce şifre tanımlanmalıdır.");
  }

  const recoveryCodes = Array.from({ length: 8 }, () =>
    `${crypto.randomBytes(2).toString("hex").toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`
  );
  const now = new Date().toISOString();
  const record: StoredAdminCredentials = {
    username: creds?.username || input.username,
    passwordHash,
    totpSecret: secret,
    recoveryCodeHashes: recoveryCodes.map((c) => hashPassword(c)),
    createdAt: creds?.createdAt || now,
    updatedAt: now,
  };
  upsertAppSetting(CREDENTIALS_KEY, record);

  await logAudit({
    action: "auth.2fa_enabled",
    source: "security",
    level: "success",
    actorLabel: record.username,
    message: `2FA Authenticator doğrulaması etkinleştirildi (${record.username}).`,
  });

  return { ok: true, recoveryCodes };
}

// ---------- Single-Use SVG Captcha ----------
export function createCaptchaChallenge() {
  cleanupExpiredSecurityMaps();
  const useAdd = crypto.randomInt(0, 2) === 0;
  const a = crypto.randomInt(5, 19);
  const b = useAdd ? crypto.randomInt(2, 12) : crypto.randomInt(1, a);
  const answer = String(useAdd ? a + b : a - b);
  const label = useAdd ? `${a} + ${b} = ?` : `${a} - ${b} = ?`;

  const nonce = crypto.randomBytes(16).toString("hex");
  const expiresAt = Date.now() + CAPTCHA_TTL_MS;
  captchaStore.set(nonce, { answer, expiresAt });

  const sig = crypto.createHmac("sha256", getSigningSecret()).update(`${nonce}.${expiresAt}`).digest("hex");
  const token = `${nonce}.${expiresAt}.${sig}`;

  const x1 = crypto.randomInt(8, 35);
  const y1 = crypto.randomInt(10, 40);
  const x2 = crypto.randomInt(125, 165);
  const y2 = crypto.randomInt(8, 42);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="176" height="48" viewBox="0 0 176 48">
    <rect width="176" height="48" rx="8" fill="#0f172a"/>
    <path d="M ${x1} ${y1} Q 88 ${crypto.randomInt(4, 44)} ${x2} ${y2}" stroke="#334155" stroke-width="1.5" fill="none"/>
    <path d="M 12 ${crypto.randomInt(20, 42)} L 164 ${crypto.randomInt(6, 28)}" stroke="#1e293b" stroke-width="1.2"/>
    <text x="88" y="31" text-anchor="middle" font-family="monospace" font-size="20" font-weight="700" letter-spacing="2" fill="#e2e8f0">${label}</text>
  </svg>`;

  return {
    token,
    imageDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`,
    expiresInSec: Math.floor(CAPTCHA_TTL_MS / 1000),
  };
}

export function verifyCaptchaChallenge(token: string, userAnswer: string): boolean {
  cleanupExpiredSecurityMaps();
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return false;
  const [nonce, expStr, sig] = parts;
  const expiresAt = Number(expStr);
  if (!nonce || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    captchaStore.delete(nonce);
    return false;
  }

  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(`${nonce}.${expStr}`).digest("hex");
  if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return false;
  }

  const stored = captchaStore.get(nonce);
  // Single-use: consume immediately regardless of pass/fail
  captchaStore.delete(nonce);
  if (!stored || stored.expiresAt <= Date.now()) return false;

  const cleanAnswer = String(userAnswer || "").trim();
  return timingSafeStringMatch(cleanAnswer, stored.answer);
}

// ---------- Brute-Force Rate Limiting ----------
export function checkLoginLockout(ip: string): { locked: boolean; retryAfterSec: number } {
  cleanupExpiredSecurityMaps();
  const rec = loginAttempts.get(ip);
  if (!rec) return { locked: false, retryAfterSec: 0 };
  if (rec.lockedUntil > Date.now()) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntil - Date.now()) / 1000)) };
  }
  return { locked: false, retryAfterSec: 0 };
}

export async function recordFailedLogin(ip: string, username: string, reason: string) {
  const now = Date.now();
  const existing = loginAttempts.get(ip);
  let nextCount = 1;
  let firstAt = now;
  if (existing && now - existing.firstAt <= LOGIN_WINDOW_MS) {
    nextCount = existing.count + 1;
    firstAt = existing.firstAt;
  }
  const lockedUntil = nextCount >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : 0;
  loginAttempts.set(ip, { count: nextCount, firstAt, lockedUntil });

  if (lockedUntil > 0) {
    await logAudit({
      action: "auth.lockout",
      source: "security",
      level: "error",
      actorLabel: username || ip,
      message: `Brute-force koruması tetiklendi: ${ip} adresi 15 dakika kilitlendi (${MAX_FAILED_ATTEMPTS} başarısız deneme).`,
      meta: { ip, username, reason },
    });
  } else {
    await logAudit({
      action: "auth.failed",
      source: "security",
      level: "warn",
      actorLabel: username || ip,
      message: `Başarısız admin giriş denemesi (${nextCount}/${MAX_FAILED_ATTEMPTS}) · ${reason}`,
      meta: { ip, username, attempt: nextCount },
    });
  }

  return { attempts: nextCount, locked: lockedUntil > 0, retryAfterSec: lockedUntil > 0 ? Math.ceil(LOCKOUT_MS / 1000) : 0 };
}

export function clearLoginFailures(ip: string) {
  loginAttempts.delete(ip);
}

// ---------- HMAC Bearer Tokens ----------
export function issueAdminToken(username: string): { token: string; expiresAt: string; username: string } {
  const iat = Date.now();
  const exp = iat + TOKEN_TTL_MS;
  const payload: AdminTokenPayload = {
    sub: "tg-admin-primary",
    username,
    role: "admin",
    iat,
    exp,
    jti: crypto.randomBytes(12).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
    username,
  };
}

export function verifyAdminToken(token: string | null | undefined): AdminTokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as AdminTokenPayload;
    if (!payload || payload.role !== "admin" || !payload.jti || typeof payload.exp !== "number") return null;
    if (payload.exp <= Date.now()) return null;
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revokeAdminToken(token: string | null | undefined): AdminTokenPayload | null {
  const payload = verifyAdminToken(token);
  if (payload) {
    revokedTokens.set(payload.jti, payload.exp);
  }
  return payload;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const alt = req.headers["x-admin-token"];
  if (typeof alt === "string" && alt.trim()) return alt.trim();
  return null;
}

export function requireAdminMiddleware(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const payload = verifyAdminToken(token);
  if (!payload) {
    return res.status(401).json({
      ok: false,
      error: "Yetkisiz erişim. Yönetici oturumu gerekli veya süresi doldu.",
    });
  }
  (req as any).adminUser = payload;
  next();
}

export async function authenticateAdminLogin(input: {
  ip: string;
  username: string;
  password: string;
  totpCode?: string;
  captchaToken: string;
  captchaAnswer: string;
}) {
  const lock = checkLoginLockout(input.ip);
  if (lock.locked) {
    return {
      ok: false as const,
      status: 429,
      error: `Çok fazla başarısız deneme. Güvenlik nedeniyle ${Math.ceil(lock.retryAfterSec / 60)} dakika kilitlendi.`,
      retryAfterSec: lock.retryAfterSec,
    };
  }

  const username = normalizeAdminUsername(input.username);
  const password = String(input.password || "");
  const totpCode = String(input.totpCode || "").trim();

  if (!verifyCaptchaChallenge(input.captchaToken, input.captchaAnswer)) {
    const fail = await recordFailedLogin(input.ip, username, "Captcha hatası");
    return {
      ok: false as const,
      status: fail.locked ? 429 : 400,
      error: fail.locked
        ? `Çok fazla başarısız deneme. ${Math.ceil(fail.retryAfterSec / 60)} dakika kilitlendi.`
        : "Güvenlik sorusu (Captcha) yanıtı hatalı veya süresi doldu.",
      retryAfterSec: fail.retryAfterSec,
    };
  }

  const creds = getStoredAdminCredentials();
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  const envUser = normalizeAdminUsername(process.env.ADMIN_USERNAME || "admin");
  const envDisplayUser = (process.env.ADMIN_USERNAME || "admin").trim();

  let passwordMatched = false;
  let resolvedUsername = username;

  if (creds) {
    if (username === normalizeAdminUsername(creds.username) && verifyPassword(password, creds.passwordHash)) {
      passwordMatched = true;
      resolvedUsername = creds.username;
    } else if (envPass && username === envUser && timingSafeStringMatch(password, envPass)) {
      passwordMatched = true;
      resolvedUsername = envDisplayUser;
    }
  } else if (envPass) {
    if (username === envUser && timingSafeStringMatch(password, envPass)) {
      passwordMatched = true;
      resolvedUsername = envDisplayUser;
    }
  } else {
    return {
      ok: false as const,
      status: 400,
      error: "Yönetici hesabı henüz kurulmamış. Lütfen ilk kurulum adımını tamamlayın.",
    };
  }

  if (!passwordMatched) {
    const fail = await recordFailedLogin(input.ip, username, "Kullanıcı adı veya şifre hatalı");
    return {
      ok: false as const,
      status: fail.locked ? 429 : 401,
      error: fail.locked
        ? `Çok fazla başarısız deneme. ${Math.ceil(fail.retryAfterSec / 60)} dakika kilitlendi.`
        : "Kullanıcı adı veya şifre hatalı.",
      retryAfterSec: fail.retryAfterSec,
    };
  }

  // Enforce TOTP if credentials store has a TOTP secret (and not using pure env emergency bypass)
  if (creds?.totpSecret) {
    let twoFactorOk = verifyTotpCode(creds.totpSecret, totpCode);
    if (!twoFactorOk && Array.isArray(creds.recoveryCodeHashes) && totpCode.includes("-")) {
      const idx = creds.recoveryCodeHashes.findIndex((h) => verifyPassword(totpCode.toUpperCase(), h));
      if (idx >= 0) {
        twoFactorOk = true;
        creds.recoveryCodeHashes.splice(idx, 1);
        creds.updatedAt = new Date().toISOString();
        upsertAppSetting(CREDENTIALS_KEY, creds);
      }
    }
    if (!twoFactorOk) {
      const fail = await recordFailedLogin(input.ip, resolvedUsername, "2FA TOTP kodu hatalı");
      return {
        ok: false as const,
        status: fail.locked ? 429 : 401,
        error: fail.locked
          ? `Çok fazla başarısız deneme. ${Math.ceil(fail.retryAfterSec / 60)} dakika kilitlendi.`
          : "6 haneli Authenticator (2FA) kodu geçersiz.",
        retryAfterSec: fail.retryAfterSec,
      };
    }
  }

  clearLoginFailures(input.ip);
  const issued = issueAdminToken(resolvedUsername);
  await logAudit({
    action: "auth.login",
    source: "security",
    level: "success",
    actorLabel: resolvedUsername,
    message: `Yönetici girişi doğrulandı (${resolvedUsername}, IP: ${input.ip})`,
    meta: { ip: input.ip, twoFactor: Boolean(creds?.totpSecret) },
  });

  return {
    ok: true as const,
    token: issued.token,
    expiresAt: issued.expiresAt,
    username: issued.username,
  };
}

// ---------- Upload & Malware / SSRF Security Scanner ----------
const BANNED_EXT_RE = /\.(?:exe|bat|cmd|ps1|sh|php\d*|jsp|asp|aspx|cgi|pl|py|rb|jar|dll|so|msi|vbs|js|mjs|cjs|ts|tsx|html?|svg)$/i;
const DANGEROUS_CONTENT_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\u0000/, reason: "İkili/null-byte içerik tespit edildi" },
  { re: /<script\b/i, reason: "Yasaklı <script> etiketi tespit edildi" },
  { re: /javascript\s*:/i, reason: "Yasaklı javascript: URI şeması tespit edildi" },
  { re: /\bon(?:error|load|click|mouseover)\s*=/i, reason: "Yasaklı XSS olay tetikleyicisi tespit edildi" },
  { re: /<\?php/i, reason: "Yasaklı PHP kod bloğu tespit edildi" },
  { re: /<iframe\b|<object\b|<embed\b/i, reason: "Yasaklı gömülü HTML nesnesi tespit edildi" },
];

export function scanUploadedContent(
  text: string,
  opts: { maxBytes?: number; filename?: string; checkUrls?: boolean } = {}
): { safe: boolean; reason?: string } {
  const maxBytes = opts.maxBytes ?? 12 * 1024 * 1024;
  if (typeof text !== "string" || !text.trim()) {
    return { safe: false, reason: "İçerik boş olamaz." };
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    return { safe: false, reason: `Dosya boyutu sınırı (${Math.round(maxBytes / (1024 * 1024))} MB) aşıldı.` };
  }
  if (opts.filename && BANNED_EXT_RE.test(opts.filename.trim())) {
    return { safe: false, reason: "Bu dosya uzantısı güvenlik nedeniyle engellendi." };
  }
  const head = text.slice(0, 64);
  if (head.startsWith("MZ") || head.startsWith("\x7fELF")) {
    return { safe: false, reason: "Çalıştırılabilir ikili dosya başlığı engellendi." };
  }
  for (const pat of DANGEROUS_CONTENT_PATTERNS) {
    if (pat.re.test(text)) {
      return { safe: false, reason: pat.reason };
    }
  }
  if (opts.checkUrls) {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t || t.startsWith("#")) continue;
      if (/^https?:\/\//i.test(t)) {
        try {
          validatePublicHttpUrl(t);
        } catch (err) {
          return { safe: false, reason: `Satır ${i + 1}: ${(err as Error).message}` };
        }
      }
    }
  }
  return { safe: true };
}

export function saveVerifiedChannelLogo(input: {
  filename: string;
  dataBase64: string;
  slug: string;
}): { publicPath: string; bytes: number; ext: string } {
  const cleanName = String(input.filename || "").trim().toLowerCase();
  if (BANNED_EXT_RE.test(cleanName)) {
    throw new Error("SVG, HTML veya script dosyaları logo olarak yüklenemez.");
  }

  let rawB64 = String(input.dataBase64 || "").trim();
  const dataPrefix = /^data:image\/(png|jpeg|jpg|webp);base64,/i.exec(rawB64);
  if (dataPrefix) {
    rawB64 = rawB64.slice(dataPrefix[0].length);
  }
  const buf = Buffer.from(rawB64, "base64");
  if (buf.length < 32 || buf.length > 2 * 1024 * 1024) {
    throw new Error("Logo dosyası 32 bayt ile 2 MB arasında olmalıdır.");
  }

  // Verify magic bytes strictly (PNG, JPEG, or WebP)
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  const isJpg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP";

  if (!isPng && !isJpg && !isWebp) {
    throw new Error("Geçersiz görsel dosyası. Yalnızca gerçek PNG, JPG veya WebP görselleri kabul edilir.");
  }

  const ext = isPng ? "png" : isJpg ? "jpg" : "webp";
  const safeSlug =
    String(input.slug || "channel")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "channel";

  const outDir = path.resolve(process.cwd(), "public/assets/channel-logos/uploads");
  fs.mkdirSync(outDir, { recursive: true });
  const outName = `${safeSlug}-${Date.now()}.${ext}`;
  const outPath = path.resolve(outDir, outName);
  if (!outPath.startsWith(outDir + path.sep)) {
    throw new Error("Geçersiz hedef dosya yolu.");
  }
  fs.writeFileSync(outPath, buf);

  return {
    publicPath: `/assets/channel-logos/uploads/${outName}`,
    bytes: buf.length,
    ext,
  };
}
