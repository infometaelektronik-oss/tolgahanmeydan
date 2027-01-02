import { useState } from "react";
import { Bot, ShieldCheck, X } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

export function TriAgentModal({
  open,
  onClose,
  onReport,
}: {
  open: boolean;
  onClose: () => void;
  onReport: (report: any) => void;
}) {
  const [repair, setRepair] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminJson<any>("/api/core-engine/consortium-audit", {
        method: "POST",
        body: JSON.stringify({ repair }),
      });
      if (res?.ok && res?.report) {
        onReport(res.report);
        onClose();
      } else {
        setError(res?.error || "Konsorsiyum denetimi çalıştırılamadı.");
      }
    } catch (e: any) {
      setError(e?.message || "Hata oluştu");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#121629] p-5 text-white shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-purple-400" />
            <h3 className="text-sm font-semibold">Tri-AI Konsorsiyum Denetimi</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-[#8c94b1] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-[#8c94b1]">
          3 ana ajan ve 9 alt ajan (NVIDIA NIM → Gemini AI yedek → Yerel Kural Motoru) tüm katalog sağlığını, tekrarları ve bozuk yayınları denetler. Sıfır silme kuralı aktiftir.
        </p>

        <label className="mt-4 flex items-center gap-2 rounded-lg border border-white/10 bg-black/25 p-3 text-xs text-[#d0d5e6]">
          <input
            type="checkbox"
            checked={repair}
            onChange={(e) => setRepair(e.target.checked)}
            className="accent-purple-500"
          />
          <span>Tespit edilen eski sorgu, tekrar ve metadata eksiklerini güvenle onar</span>
        </label>

        {error ? <div className="mt-3 text-xs text-red-300">{error}</div> : null}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#c8cde0]">
            İptal
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {busy ? "Denetleniyor..." : "Rapor Oluştur"}
          </button>
        </div>
      </div>
    </div>
  );
}
