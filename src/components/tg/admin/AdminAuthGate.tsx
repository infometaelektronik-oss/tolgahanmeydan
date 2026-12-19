import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Wand2,
} from "lucide-react";
import { setAdminSession } from "@/lib/admin-session.client";

type AuthStatus = {
  configured: boolean;
  setupRequired: boolean;
  totpRequired: boolean;
  usernameHint?: string;
};

type SetupPreview = {
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
};

type CaptchaData = {
  token: string;
  imageDataUrl: string;
  expiresInSec: number;
};

type Props = {
  focusedKey: string | null;
  registerRef: (key: string, el: HTMLElement | null) => void;
  onAuthenticated: () => void;
};

function generateStrongPassword(len = 16): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*";
  const buf = new Uint32Array(len);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < len; i++) buf[i] = Math.floor(Math.random() * 10000);
  }
  return Array.from(buf, (v) => chars[v % chars.length]).join("");
}

export function AdminAuthGate({ onAuthenticated }: Props) {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Setup wizard state
  const [setupStep, setSetupStep] = useState<1 | 2 | 3>(1);
  const [setupUsername, setSetupUsername] = useState("admin");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupPasswordConfirm, setSetupPasswordConfirm] = useState("");
  const [setupShowPw, setSetupShowPw] = useState(false);
  const [setupPreview, setSetupPreview] = useState<SetupPreview | null>(null);
  const [setupTotp, setSetupTotp] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [copiedGenPw, setCopiedGenPw] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupErr, setSetupErr] = useState<string | null>(null);

  // Login state
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [captcha, setCaptcha] = useState<CaptchaData | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [lockSeconds, setLockSeconds] = useState(0);

  // Recovery password reset modal state
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recCode, setRecCode] = useState("");
  const [recNewPw, setRecNewPw] = useState("");
  const [recConfirmPw, setRecConfirmPw] = useState("");
  const [recBusy, setRecBusy] = useState(false);
  const [recMsg, setRecMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/auth/status");
      const data = (await res.json()) as AuthStatus;
      setStatus(data);
      if (data.usernameHint) {
        setUsername((prev) => prev || data.usernameHint || "");
      }
      setStatusError(null);
    } catch {
      setStatusError("Sunucu güvenlik durumu doğrulanamadı.");
    }
  }, []);

  const refreshCaptcha = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/auth/captcha");
      if (res.ok) {
        const data = (await res.json()) as CaptchaData;
        setCaptcha(data);
        setCaptchaAnswer("");
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    if (status && !status.setupRequired) {
      refreshCaptcha();
    }
  }, [status, refreshCaptcha]);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const id = setInterval(() => {
      setLockSeconds((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [lockSeconds]);

  const handleGenerateRandomPassword = async () => {
    const pw = generateStrongPassword(16);
    setSetupPassword(pw);
    setSetupPasswordConfirm(pw);
    setSetupShowPw(true);
    try {
      await navigator.clipboard.writeText(pw);
      setCopiedGenPw(true);
      setTimeout(() => setCopiedGenPw(false), 2500);
    } catch {}
  };

  const handleGenerateQr = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupErr(null);
    const cleanUser = setupUsername.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(cleanUser)) {
      setSetupErr("Kullanıcı adı 3-40 karakter arasında yalnızca küçük harf, rakam veya . _ - içerebilir.");
      return;
    }
    if (setupPassword.length < 8) {
      setSetupErr("Yönetici şifresi en az 8 karakter olmalıdır.");
      return;
    }
    if (setupPassword !== setupPasswordConfirm) {
      setSetupErr("Şifreler eşleşmiyor.");
      return;
    }

    setSetupBusy(true);
    try {
      const res = await fetch("/api/admin/auth/setup/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cleanUser }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setSetupErr(json.error || "2FA QR kodu oluşturulamadı.");
        return;
      }
      setSetupPreview({
        secret: json.secret,
        otpauthUri: json.otpauthUri,
        qrDataUrl: json.qrDataUrl,
      });
      setSetupStep(2);
    } catch (err: any) {
      setSetupErr(err?.message || "Bağlantı hatası.");
    } finally {
      setSetupBusy(false);
    }
  };

  const handleCompleteSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupPreview) return;
    setSetupErr(null);
    setSetupBusy(true);
    try {
      const res = await fetch("/api/admin/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: setupUsername.trim().toLowerCase(),
          password: setupPassword,
          totpSecret: setupPreview.secret,
          totpCode: setupTotp.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setSetupErr(json.error || "2FA kodu doğrulanamadı.");
        return;
      }
      setRecoveryCodes(Array.isArray(json.recoveryCodes) ? json.recoveryCodes : []);
      setUsername(json.username || setupUsername.trim().toLowerCase());
      setSetupPassword("");
      setSetupPasswordConfirm("");
      setSetupStep(3);
    } catch (err: any) {
      setSetupErr(err?.message || "Kurulum tamamlanamadı.");
    } finally {
      setSetupBusy(false);
    }
  };

  const handleProceedToLogin = async () => {
    await loadAuthStatus();
    await refreshCaptcha();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockSeconds > 0) return;
    if (!captcha?.token) {
      await refreshCaptcha();
      setLoginErr("Güvenlik sorusu yenilendi, lütfen sonucu tekrar girin.");
      return;
    }

    setLoginErr(null);
    setLoginBusy(true);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          password,
          totpCode: totpCode.trim(),
          captchaToken: captcha.token,
          captchaAnswer: captchaAnswer.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        if (json.retryAfterSec) {
          setLockSeconds(Number(json.retryAfterSec));
        }
        setLoginErr(json.error || "Giriş doğrulanamadı.");
        await refreshCaptcha();
        return;
      }

      setPassword("");
      setTotpCode("");
      setCaptchaAnswer("");
      setAdminSession(json.token, json.username);
      onAuthenticated();
    } catch (err: any) {
      setLoginErr(err?.message || "Sunucuya bağlanılamadı.");
      await refreshCaptcha();
    } finally {
      setLoginBusy(false);
    }
  };

  const handleRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecMsg(null);
    if (recNewPw.length < 8) {
      setRecMsg({ type: "err", text: "Yeni şifre en az 8 karakter olmalıdır." });
      return;
    }
    if (recNewPw !== recConfirmPw) {
      setRecMsg({ type: "err", text: "Şifreler eşleşmiyor." });
      return;
    }
    setRecBusy(true);
    try {
      const res = await fetch("/api/admin/auth/recovery-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim() || status?.usernameHint || "admin",
          recoveryCode: recCode.trim(),
          newPassword: recNewPw,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setRecMsg({ type: "err", text: json.error || "Kurtarma kodu doğrulanamadı." });
        return;
      }
      setRecMsg({ type: "ok", text: "Şifreniz güncellendi. Şimdi yeni şifrenizle giriş yapabilirsiniz." });
      setPassword("");
      setRecCode("");
      setRecNewPw("");
      setRecConfirmPw("");
      setTimeout(() => {
        setRecoveryMode(false);
        setRecMsg(null);
        refreshCaptcha();
      }, 1500);
    } catch (err: any) {
      setRecMsg({ type: "err", text: err?.message || "Sunucu hatası." });
    } finally {
      setRecBusy(false);
    }
  };

  const copyText = async (text: string, onDone: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone(true);
      setTimeout(() => onDone(false), 2000);
    } catch {}
  };

  if (!status) {
    return (
      <div className="nexora-admin-shell relative flex min-h-screen items-center justify-center overflow-hidden p-6">
        <div className="pointer-events-none absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-[#7b4be51c] blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 right-1/4 h-96 w-96 rounded-full bg-[#1ec2d31a] blur-3xl" />
        <div className="nexora-card relative z-10 w-full max-w-md rounded-2xl p-8 shadow-[0_24px_80px_rgba(4,6,14,0.75)]">
          <div className="h-5 w-40 animate-pulse rounded bg-[#1d2440]" />
          <div className="mt-4 h-10 w-full animate-pulse rounded-lg bg-[#171c32]" />
          <div className="mt-3 h-10 w-full animate-pulse rounded-lg bg-[#171c32]" />
          {statusError && (
            <div className="mt-4 rounded-lg border border-red-800/60 bg-red-950/50 px-3 py-2 text-xs text-red-200">
              {statusError}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="nexora-admin-shell relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10"
      onKeyDown={(e) => e.stopPropagation()}
    >
      {/* Ambient orbital accents matching TG NEXORA CONTROL CENTER */}
      <div className="pointer-events-none absolute -left-32 -top-32 h-[420px] w-[420px] rounded-full bg-[#7b4be51f] blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-32 h-[420px] w-[420px] rounded-full bg-[#1ec2d31c] blur-3xl" />
      <div className="pointer-events-none absolute right-[8%] top-[12%] hidden h-72 w-72 place-items-center opacity-30 lg:grid">
        <div className="nexora-ring-a absolute h-44 w-64" />
        <div className="nexora-ring-b absolute h-64 w-44" />
      </div>

      <div className="nexora-card relative z-10 w-full max-w-md rounded-[14px] p-7 shadow-[0_24px_80px_rgba(4,6,14,0.75)] backdrop-blur-xl">
        <div className="flex items-center justify-between border-b border-[rgba(161,174,220,0.11)] pb-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] bg-[linear-gradient(135deg,#a06bff,#5634bc)] font-space text-[24px] font-bold text-white shadow-[0_8px_25px_#7447d94d]">
              N
            </div>
            <div>
              <div className="font-space text-[9px] font-bold uppercase tracking-[2.4px] text-[#9a78ed]">
                TG NEXORA · CONTROL CENTER
              </div>
              <h1 className="mt-0.5 font-space text-[17px] font-semibold tracking-[-0.3px] text-white">
                {status.setupRequired
                  ? "İlk Yönetici Kurulumu"
                  : recoveryMode
                    ? "Kurtarma Kodu ile Şifre Sıfırla"
                    : "TG NexoRA TV Yönetim Studio"}
              </h1>
              <p className="text-[11px] text-[#8c94b1]">
                {status.setupRequired
                  ? "Yönetici şifresi ve 2FA doğrulaması tanımlayın"
                  : "Yetkili masaüstü kontrol konsolu"}
              </p>
            </div>
          </div>
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#9565ff]/35 bg-[#171c32] text-[#b89aff]">
            <ShieldCheck className="h-4 w-4" />
          </span>
        </div>

        {status.setupRequired ? (
          <div className="mt-5">
            <div className="mb-5 grid grid-cols-3 gap-2 text-center text-[11px] font-medium">
              {[
                { step: 1, label: "1. Hesap" },
                { step: 2, label: "2. 2FA QR" },
                { step: 3, label: "3. Kurtarma" },
              ].map((item) => (
                <div
                  key={item.step}
                  className={`rounded-md border px-2 py-1.5 ${
                    setupStep === item.step
                      ? "border-[#9565ff]/60 bg-[#7049d7]/15 text-[#c8b2ff]"
                      : setupStep > item.step
                        ? "border-emerald-700/50 bg-emerald-950/40 text-emerald-300"
                        : "border-white/10 bg-[#151a2e]/65 text-slate-500"
                  }`}
                >
                  {item.label}
                </div>
              ))}
            </div>

            {setupStep === 1 && (
              <form onSubmit={handleGenerateQr} className="space-y-4">
                <div>
                  <label htmlFor="setup-username" className="mb-1.5 block text-xs font-medium text-slate-300">
                    Kullanıcı Adı
                  </label>
                  <input
                    id="setup-username"
                    name="setup_username"
                    value={setupUsername}
                    onChange={(e) => setSetupUsername(e.target.value)}
                    autoComplete="username"
                    placeholder="admin"
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#9565ff]"
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="setup-password" className="text-xs font-medium text-slate-300">
                      Güçlü Şifre (en az 8 karakter)
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateRandomPassword}
                      className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#171c32] px-2 py-0.5 text-[11px] text-[#c8b2ff] hover:bg-[#1f2642]"
                    >
                      <Wand2 className="h-3 w-3" />
                      {copiedGenPw ? "Üretildi & Kopyalandı" : "Güçlü Şifre Üret"}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="setup-password"
                      name="setup_password"
                      type={setupShowPw ? "text" : "password"}
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="••••••••••••"
                      className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 pr-10 text-sm text-white outline-none focus:border-[#9565ff]"
                    />
                    <button
                      type="button"
                      onClick={() => setSetupShowPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      {setupShowPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="setup-password-confirm" className="mb-1.5 block text-xs font-medium text-slate-300">
                    Şifre Tekrar
                  </label>
                  <input
                    id="setup-password-confirm"
                    name="setup_password_confirm"
                    type={setupShowPw ? "text" : "password"}
                    value={setupPasswordConfirm}
                    onChange={(e) => setSetupPasswordConfirm(e.target.value)}
                    autoComplete="new-password"
                    placeholder="••••••••••••"
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#9565ff]"
                  />
                </div>
                {setupErr && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-800/70 bg-red-950/50 px-3 py-2 text-xs text-red-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{setupErr}</span>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={setupBusy}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" />
                  {setupBusy ? "QR Oluşturuluyor…" : "2FA QR Kodu Oluştur"}
                </button>
              </form>
            )}

            {setupStep === 2 && setupPreview && (
              <form onSubmit={handleCompleteSetup} className="space-y-4">
                <p className="text-xs leading-relaxed text-slate-300">
                  Google Authenticator veya Authy uygulamanızla aşağıdaki QR kodu tarayın, ardından üretilen 6 haneli kodu girin.
                </p>
                <div className="flex flex-col items-center rounded-lg border border-white/10 bg-[#171c32] p-4">
                  <img
                    src={setupPreview.qrDataUrl}
                    alt="2FA Authenticator QR"
                    className="h-44 w-44 rounded-md bg-white p-1"
                  />
                  <div className="mt-3 flex w-full items-center justify-between gap-2 rounded-md border border-white/10 bg-[#121629] px-2.5 py-1.5">
                    <code className="truncate font-mono text-[11px] text-slate-300">
                      {setupPreview.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(setupPreview.secret, setCopiedSecret)}
                      className="shrink-0 rounded px-2 py-1 text-[11px] font-medium text-[#b89aff] hover:bg-[#1f2642]"
                    >
                      {copiedSecret ? (
                        <span className="flex items-center gap-1 text-emerald-400">
                          <Check className="h-3 w-3" /> Kopyalandı
                        </span>
                      ) : (
                        <span className="flex items-center gap-1">
                          <Copy className="h-3 w-3" /> Kopyala
                        </span>
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="setup-totp" className="mb-1.5 block text-xs font-medium text-slate-300">
                    6 Haneli Doğrulama Kodu
                  </label>
                  <input
                    id="setup-totp"
                    value={setupTotp}
                    onChange={(e) => setSetupTotp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="000000"
                    className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.35em] text-white tabular-nums outline-none focus:border-[#9565ff]"
                  />
                </div>
                {setupErr && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-800/70 bg-red-950/50 px-3 py-2 text-xs text-red-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{setupErr}</span>
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSetupStep(1)}
                    className="rounded-lg border border-white/15 bg-[#1a2038]/75 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:bg-[#1f2642]"
                  >
                    Geri
                  </button>
                  <button
                    type="submit"
                    disabled={setupBusy || setupTotp.length !== 6}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {setupBusy ? "Doğrulanıyor…" : "Kurulumu Tamamla"}
                  </button>
                </div>
              </form>
            )}

            {setupStep === 3 && (
              <div className="space-y-4">
                <div className="rounded-lg border border-amber-700/50 bg-amber-950/30 p-3 text-xs text-amber-200">
                  Şifrenizi unuttuğunuzda veya 2FA cihazınıza erişemediğinizde kullanabileceğiniz tek seferlik kurtarma kodları aşağıdadır. Güvenli bir yere kaydedin; giriş yaptıktan sonra "Şifre & 2FA Ayarları" sekmesinden istediğiniz zaman şifrenizi değiştirebilirsiniz.
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-[#171c32] p-3">
                  {recoveryCodes.map((code) => (
                    <div
                      key={code}
                      className="rounded border border-white/10 bg-[#121629] px-2.5 py-1.5 text-center font-mono text-xs text-slate-200 tabular-nums"
                    >
                      {code}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => copyText(recoveryCodes.join("\n"), setCopiedRecovery)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#1a2038]/75 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-[#1f2642]"
                >
                  {copiedRecovery ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedRecovery ? "Tüm Kodlar Kopyalandı" : "Kurtarma Kodlarını Kopyala"}
                </button>
                <button
                  type="button"
                  onClick={handleProceedToLogin}
                  className="w-full rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110"
                >
                  Giriş Ekranına Geç
                </button>
              </div>
            )}
          </div>
        ) : recoveryMode ? (
          <form onSubmit={handleRecoveryReset} className="mt-5 space-y-4">
            <div>
              <label htmlFor="rec-username" className="mb-1.5 block text-xs font-medium text-slate-300">
                Yönetici Kullanıcı Adı
              </label>
              <input
                id="rec-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#9565ff]"
              />
            </div>
            <div>
              <label htmlFor="rec-code" className="mb-1.5 block text-xs font-medium text-slate-300">
                Tek Seferlik Kurtarma Kodu
              </label>
              <input
                id="rec-code"
                value={recCode}
                onChange={(e) => setRecCode(e.target.value.trim().toUpperCase())}
                placeholder="XXXXX-XXXXX"
                className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 font-mono text-sm tracking-wider text-white outline-none focus:border-[#9565ff]"
              />
            </div>
            <div>
              <label htmlFor="rec-new-pw" className="mb-1.5 block text-xs font-medium text-slate-300">
                Yeni Şifre (en az 8 karakter)
              </label>
              <input
                id="rec-new-pw"
                type="password"
                value={recNewPw}
                onChange={(e) => setRecNewPw(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#9565ff]"
              />
            </div>
            <div>
              <label htmlFor="rec-confirm-pw" className="mb-1.5 block text-xs font-medium text-slate-300">
                Yeni Şifre Tekrar
              </label>
              <input
                id="rec-confirm-pw"
                type="password"
                value={recConfirmPw}
                onChange={(e) => setRecConfirmPw(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#9565ff]"
              />
            </div>
            {recMsg && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                  recMsg.type === "ok"
                    ? "border-emerald-800/70 bg-emerald-950/50 text-emerald-200"
                    : "border-red-800/70 bg-red-950/50 text-red-200"
                }`}
              >
                {recMsg.type === "ok" ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                <span>{recMsg.text}</span>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setRecoveryMode(false);
                  setRecMsg(null);
                }}
                className="rounded-lg border border-white/15 bg-[#1a2038]/75 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:bg-[#1f2642]"
              >
                Girişe Dön
              </button>
              <button
                type="submit"
                disabled={recBusy}
                className="flex-1 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
              >
                {recBusy ? "Güncelleniyor…" : "Şifreyi Sıfırla"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="admin-login-username" className="mb-1.5 block text-xs font-medium text-slate-300">
                Kullanıcı Adı
              </label>
              <input
                id="admin-login-username"
                name="admin_username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="admin"
                className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#9565ff]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="admin-login-password" className="text-xs font-medium text-slate-300">
                  Şifre
                </label>
                <button
                  type="button"
                  onClick={() => setRecoveryMode(true)}
                  className="text-[11px] text-[#b89aff] hover:text-[#d8c8ff]"
                >
                  Kurtarma kodu ile sıfırla
                </button>
              </div>
              <div className="relative">
                <input
                  id="admin-login-password"
                  name="admin_password"
                  type={showPw ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 pr-10 text-sm text-white outline-none focus:border-[#9565ff]"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {status.totpRequired && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="admin-login-totp" className="text-xs font-medium text-slate-300">
                    2FA Authenticator Kodu
                  </label>
                  <span className="text-[11px] text-slate-500">veya kurtarma kodu</span>
                </div>
                <input
                  id="admin-login-totp"
                  name="admin_totp"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.trim().slice(0, 11))}
                  placeholder="6 haneli kod"
                  className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3.5 py-2.5 font-mono text-sm tracking-widest text-white tabular-nums outline-none focus:border-[#9565ff]"
                />
              </div>
            )}

            <div>
              <label htmlFor="admin-login-captcha" className="mb-1.5 block text-xs font-medium text-slate-300">
                Güvenlik Doğrulaması
              </label>
              <div className="flex items-center gap-2.5">
                <div className="flex h-12 w-44 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/15 bg-[#171c32]">
                  {captcha?.imageDataUrl ? (
                    <img
                      src={captcha.imageDataUrl}
                      alt="Güvenlik sorusu"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">Yükleniyor</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={refreshCaptcha}
                  title="Soruyu yenile"
                  className="flex h-12 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-[#1a2038]/75 text-slate-300 hover:bg-[#1f2642]"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
                <input
                  id="admin-login-captcha"
                  name="admin_captcha"
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value)}
                  inputMode="numeric"
                  placeholder="Sonuç"
                  className="h-12 min-w-0 flex-1 rounded-lg border border-white/15 bg-[#171c32] px-3 text-center font-mono text-sm text-white tabular-nums outline-none focus:border-[#9565ff]"
                />
              </div>
            </div>

            {loginErr && (
              <div className="flex items-start gap-2 rounded-lg border border-red-800/70 bg-red-950/50 px-3 py-2 text-xs text-red-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{loginErr}</span>
              </div>
            )}

            {lockSeconds > 0 && (
              <div className="rounded-lg border border-amber-700/60 bg-amber-950/40 px-3 py-2 font-mono text-xs text-amber-200 tabular-nums">
                Brute-force koruması aktif · Kalan bekleme: {lockSeconds} sn
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy || lockSeconds > 0}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              <Lock className="h-4 w-4" />
              {loginBusy ? "Doğrulanıyor…" : "Güvenli Giriş Yap"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
