import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Keep database.json untouched during unit tests
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "test-session-secret-0123456789abcdef";

import {
  checkLoginLockout,
  clearLoginFailures,
  computeTotpAt,
  createCaptchaChallenge,
  generateTotpSecret,
  hashPassword,
  issueAdminToken,
  normalizeAdminUsername,
  recordFailedLogin,
  revokeAdminToken,
  saveVerifiedChannelLogo,
  scanUploadedContent,
  verifyAdminToken,
  verifyCaptchaChallenge,
  verifyPassword,
  verifyTotpCode,
} from "./admin-security.server.ts";
import { parseM3UDetailed } from "./m3u-parser.ts";
import { validatePublicHttpUrl } from "./url-security.server.ts";

test("Password hashing & Turkish username normalization: scrypt hash verifies and Turkish İ normalizes cleanly", () => {
  const hash = hashPassword("SuperGucluSifre!2026");
  assert.ok(hash.startsWith("scrypt:"));
  assert.equal(verifyPassword("SuperGucluSifre!2026", hash), true);
  assert.equal(verifyPassword("yanlis-sifre", hash), false);
  assert.equal(normalizeAdminUsername("TGBİLİŞİM"), "tgbilişim");
  assert.equal(normalizeAdminUsername("tgbilişim"), "tgbilişim");
});

test("RFC 6238 TOTP: accepts current & ±30s steps, rejects out-of-window or malformed codes", () => {
  const secret = generateTotpSecret();
  const now = Date.now();
  const currentCode = computeTotpAt(secret, now);
  const prevStepCode = computeTotpAt(secret, now - 30_000);
  const farStepCode = computeTotpAt(secret, now - 120_000);

  assert.match(currentCode, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, currentCode, 1, now), true);
  assert.equal(verifyTotpCode(secret, prevStepCode, 1, now), true);
  assert.equal(verifyTotpCode(secret, farStepCode, 1, now), false);
  assert.equal(verifyTotpCode(secret, "abc123", 1, now), false);
});

test("Single-use Captcha: rejects wrong answer, tampering, and replay", () => {
  const c = createCaptchaChallenge();
  assert.ok(c.imageDataUrl.startsWith("data:image/svg+xml;base64,"));
  const svg = Buffer.from(c.imageDataUrl.replace("data:image/svg+xml;base64,", ""), "base64").toString("utf8");
  const match = svg.match(/(\d+)\s*([+-])\s*(\d+)\s*=\s*\?/);
  assert.ok(match, "Expected math expression inside SVG");
  const a = Number(match[1]);
  const op = match[2];
  const b = Number(match[3]);
  const expected = String(op === "+" ? a + b : a - b);

  // Tampered token fails
  assert.equal(verifyCaptchaChallenge(`${c.token}tamper`, expected), false);
  // Valid answer passes first time
  assert.equal(verifyCaptchaChallenge(c.token, expected), true);
  // Replay of exact same token fails
  assert.equal(verifyCaptchaChallenge(c.token, expected), false);

  // Wrong answer consumes token
  const c2 = createCaptchaChallenge();
  assert.equal(verifyCaptchaChallenge(c2.token, "99999"), false);
  assert.equal(verifyCaptchaChallenge(c2.token, "0"), false);
});

test("Brute-force rate limiting: locks IP after 5 failed attempts and clears cleanly", async () => {
  const testIp = "198.51.100.77";
  clearLoginFailures(testIp);
  assert.equal(checkLoginLockout(testIp).locked, false);

  for (let i = 1; i <= 4; i++) {
    const r = await recordFailedLogin(testIp, "attacker", "Bad password");
    assert.equal(r.locked, false);
  }
  const fifth = await recordFailedLogin(testIp, "attacker", "Bad password");
  assert.equal(fifth.locked, true);
  assert.ok(fifth.retryAfterSec >= 60);
  assert.equal(checkLoginLockout(testIp).locked, true);

  clearLoginFailures(testIp);
  assert.equal(checkLoginLockout(testIp).locked, false);
});

test("Admin bearer token: HMAC verification rejects tampered tokens and honors logout revocation", () => {
  const issued = issueAdminToken("patron");
  const verified = verifyAdminToken(issued.token);
  assert.ok(verified);
  assert.equal(verified.username, "patron");
  assert.equal(verified.role, "admin");

  assert.equal(verifyAdminToken(`${issued.token}x`), null);
  revokeAdminToken(issued.token);
  assert.equal(verifyAdminToken(issued.token), null);
});

test("Upload security & SSRF guard: blocks XSS/binaries/SVG/private IPs and validates PNG magic bytes", () => {
  assert.equal(scanUploadedContent("#EXTM3U\n#EXTINF:-1,TRT 1\nhttps://example.com/trt1.m3u8\n").safe, true);
  assert.equal(scanUploadedContent("<script>alert(1)</script>").safe, false);
  assert.equal(scanUploadedContent("MZ\x90\x00binarypayload").safe, false);
  assert.equal(scanUploadedContent("clean text", { filename: "payload.php" }).safe, false);

  assert.throws(() => validatePublicHttpUrl("http://127.0.0.1:8080/admin"));
  assert.throws(() => validatePublicHttpUrl("http://169.254.169.254/latest/meta-data"));
  assert.doesNotThrow(() => validatePublicHttpUrl("https://example.com/live/stream.m3u8"));

  // SVG logo upload must be rejected
  assert.throws(() =>
    saveVerifiedChannelLogo({
      filename: "evil.svg",
      dataBase64: Buffer.from("<svg><script>alert(1)</script></svg>").toString("base64"),
      slug: "evil",
    })
  );

  // Valid PNG magic bytes succeed and clean up disk file afterward
  const fakePng = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64, 1),
  ]);
  const saved = saveVerifiedChannelLogo({
    filename: "trt1.png",
    dataBase64: fakePng.toString("base64"),
    slug: "test-trt1",
  });
  assert.equal(saved.ext, "png");
  assert.ok(saved.publicPath.startsWith("/assets/channel-logos/uploads/test-trt1-"));
  const absSaved = path.resolve(process.cwd(), "public", saved.publicPath.replace(/^\//, ""));
  assert.equal(fs.existsSync(absSaved), true);
  fs.unlinkSync(absSaved);
});

test("parseM3UDetailed: handles #EXTGRP, single/double quotes, dangling #EXTINF, and bad lines", () => {
  const sample = [
    "#EXTM3U",
    "#EXTGRP:Ulusal",
    `#EXTINF:-1 tvg-id="trt1" tvg-logo='https://cdn.example.com/trt1.png',TRT 1 HD`,
    "https://stream.example.com/trt1/index.m3u8",
    `#EXTINF:-1 group-title='Sinema',Aksiyon Filmi S01E02`,
    "https://stream.example.com/film/master.m3u8",
    `#EXTINF:-1,Eksik Linkli Kanal`,
    "ftp://unsupported.example.com/video.mp4",
    `#EXTINF:-1,Sonunda Link Yok`,
  ].join("\n");

  const report = parseM3UDetailed(sample);
  assert.equal(report.entries.length, 2);
  assert.equal(report.entries[0].title, "TRT 1 HD");
  assert.equal(report.entries[0].groupTitle, "Ulusal");
  assert.equal(report.entries[0].tvgLogo, "https://cdn.example.com/trt1.png");
  assert.equal(report.entries[1].series?.season, 1);
  assert.equal(report.entries[1].series?.episode, 2);
  assert.ok(report.errors.length >= 2, `Expected parse errors for bad scheme/dangling EXTINF, got ${report.errors.length}`);
});
