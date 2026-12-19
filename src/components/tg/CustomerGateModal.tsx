import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Crown, KeyRound, Lock, LogOut, Phone, ShieldAlert, UserCheck } from "lucide-react";
import { signInWithPopup } from "firebase/auth";
import { auth, googleAuthProvider } from "@/lib/firebase";
import { notifyCustomerSessionChanged, setCustomerToken, type CustomerGateState } from "@/lib/customer-session.client";
import { isAndroidApkRuntime } from "@/lib/platform.client";

type Props = {
  gateState: CustomerGateState;
  blocking: boolean;
  onSuccess: () => void;
  onClose?: () => void;
};

export function CustomerGateModal({ gateState, blocking, onSuccess, onClose }: Props) {
  const [mode, setMode] = useState<"code" | "password">("code");
  const [code, setCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(gateState.reason || null);
  const isAndroidApk = isAndroidApkRuntime();

  const isExpiredState = gateState.expired || gateState.customer?.status === "expired";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const payload =
        mode === "code"
          ? { code: code.trim().toUpperCase(), deviceLabel: navigator.userAgent.slice(0, 60) }
          : {
              username: username.trim().toLowerCase(),
              password,
              deviceLabel: navigator.userAgent.slice(0, 60),
            };
      const res = await fetch("/api/customer/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || "Üyelik doğrulanamadı.");
        return;
      }
      notifyCustomerSessionChanged();
      setCode("");
      setPassword("");
      onSuccess();
    } catch {
      setError("Sunucu ile bağlantı kurulamadı.");
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/customer/logout", {
        method: "POST",
        credentials: "include",
        headers: { "X-Requested-With": "XMLHttpRequest" },
      });
    } catch {}
    setCustomerToken(null);
    onSuccess();
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      const res = await fetch("/api/customer/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify({
          firebaseIdToken: idToken,
          deviceLabel: navigator.userAgent.slice(0, 60),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || "Bu Google hesabı ile tanımlı aktif müşteri üyeliği bulunamadı.");
        return;
      }
      notifyCustomerSessionChanged();
      onSuccess();
    } catch (err: any) {
      const codeStr = String(err?.code || "");
      if (codeStr.includes("popup-blocked") || codeStr.includes("unauthorized-domain")) {
        setError(
          "Önizleme penceresinde Google açılır penceresi tarayıcı tarafından engellendi. Lütfen Üyelik Kodu (NX-...) veya Kullanıcı Adı/Şifre ile giriş yapın ya da uygulamayı normal bağlantıda açın.",
        );
      } else {
        setError("Google ile giriş iptal edildi veya tamamlanamadı. Üyelik Kodu ile giriş yapabilirsiniz.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-[120] flex items-center justify-center px-4 py-6 ${
        blocking ? "bg-[#050508]" : "bg-black/90 backdrop-blur-md"
      }`}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0B1120] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F172A] px-6 py-4">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png"
              alt="TG NexoRA TV"
              className="h-10 w-10 rounded-xl border border-fuchsia-500/40 object-contain bg-black p-0.5"
            />
            <div>
              <h2 className="text-sm font-black tracking-wide text-white">TG NexoRA TV</h2>
              <p className="text-[11px] text-slate-400">
                {isExpiredState ? "Üyelik Süresi Doldu" : "Müşteri Erişim & Abonelik Doğrulama"}
              </p>
            </div>
          </div>
          {!blocking && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              Kapat
            </button>
          )}
        </div>

        <div className="p-6 space-y-5">
          {isExpiredState && (
            <div className="rounded-xl border border-red-500/50 bg-red-950/50 p-4 text-left">
              <div className="flex items-center gap-2 text-sm font-black text-red-200">
                <ShieldAlert className="h-5 w-5 shrink-0 text-red-400" />
                <span>Üyelik Süreniz Doldu — Yeni Üyelik Alın</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-red-100/90">
                {gateState.contactMessage ||
                  "Mevcut aboneliğinizin süresi sona erdiği için canlı yayın ve film/dizi akışları güvenlik gereği durduruldu."}
              </p>
              {(gateState.renewalPhone || gateState.renewalUrl) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {gateState.renewalPhone && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/40 bg-black/40 px-3 py-1.5 font-mono text-xs text-white">
                      <Phone className="h-3.5 w-3.5 text-emerald-400" />
                      {gateState.renewalPhone}
                    </span>
                  )}
                  {gateState.renewalUrl && (
                    <a
                      href={gateState.renewalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <Crown className="h-3.5 w-3.5" />
                      Yeni Üyelik Al
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {gateState.authenticated && gateState.customer && !isExpiredState && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4 text-xs text-emerald-100 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                  <UserCheck className="h-4 w-4" />
                  {gateState.customer.fullName}
                </span>
                <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-mono text-[11px] text-emerald-200">
                  {gateState.customer.packageName}
                </span>
              </div>
              <div className="text-slate-300">
                Kod: <span className="font-mono text-white">{gateState.customer.customerCode}</span> · Bitiş:{" "}
                <span className="font-mono text-white">
                  {gateState.customer.isUnlimited || new Date(gateState.customer.expiresAt).getFullYear() >= 2050
                    ? "∞ Sınırsız / Ömür Boyu"
                    : new Date(gateState.customer.expiresAt).toLocaleString("tr-TR")}
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" /> Farklı Üyelik ile Giriş Yap
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => setMode("code")}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                mode === "code" ? "bg-purple-600 text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              Üyelik Kodu (NX-...)
            </button>
            <button
              type="button"
              onClick={() => setMode("password")}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                mode === "password" ? "bg-purple-600 text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              Kullanıcı Adı & Şifre
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "code" ? (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  Müşteri Erişim Kodu
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="Örn: NX-A4B9-77C2"
                    className="w-full rounded-xl border border-slate-700 bg-[#070B14] py-2.5 pl-10 pr-3 font-mono text-sm tracking-wider text-white outline-none focus:border-purple-500"
                    required
                  />
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Kullanıcı Adı
                  </label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="musteri_adi"
                    className="w-full rounded-xl border border-slate-700 bg-[#070B14] px-3.5 py-2.5 text-sm text-white outline-none focus:border-purple-500"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Şifre
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-700 bg-[#070B14] px-3.5 py-2.5 text-sm text-white outline-none focus:border-purple-500"
                    required
                  />
                </div>
              </>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-600/50 bg-amber-950/40 px-3 py-2.5 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 px-4 py-3 text-sm font-bold text-white shadow-lg transition hover:brightness-110 disabled:opacity-50"
            >
              <Lock className="h-4 w-4" />
              {busy ? "Doğrulanıyor…" : "Üyeliği Aktif Et & İzlemeye Başla"}
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-800" />
              <span className="mx-3 text-[11px] font-semibold text-slate-500">VEYA</span>
              <div className="flex-grow border-t border-slate-800" />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-[#0F172A] px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
              >
                Ön Kayıtlı Google Hesabı ile Giriş Yap
              </button>
              <p className="text-center text-[11px] leading-relaxed text-slate-400">
                Yalnızca yönetici tarafından e-posta adresi sisteme önceden tanımlanmış aktif üyeler içindir; izinsiz Google hesapları giriş yapamaz.
              </p>
            </div>

            {!isAndroidApk && (
              <div className="flex flex-col items-center gap-1.5 pt-1 text-center text-[11px] text-slate-500">
                <div>
                  <Link to="/indir" className="font-semibold text-emerald-300 hover:text-emerald-200 underline underline-offset-2">
                    Platform İndirmeleri (Windows · Android · TV) &amp; Tanıtım Sayfası →
                  </Link>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
