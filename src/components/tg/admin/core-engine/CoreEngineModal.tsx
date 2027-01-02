import { useEffect, useState } from "react";
import { Cpu, X } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";

export function CoreEngineModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [inventory, setInventory] = useState<any>(null);

  useEffect(() => {
    if (!open) return;
    void adminJson<any>("/api/core-engine/modules").then((res) => {
      if (res?.ok) setInventory(res);
    });
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#121629] p-5 text-white shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-purple-400" />
            <h3 className="text-sm font-semibold">Gömülü Core Engine Modül Envanteri</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-[#8c94b1] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg bg-black/25 p-3">
            <div className="text-[#8c94b1]">Scraper Modülleri</div>
            <div className="mt-1 text-xl font-bold text-white">{inventory?.scraperModulesCount ?? 0}</div>
          </div>
          <div className="rounded-lg bg-black/25 p-3">
            <div className="text-[#8c94b1]">AI Skill Kontratları</div>
            <div className="mt-1 text-xl font-bold text-purple-300">{inventory?.aiSkillsCount ?? 0}</div>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-2 text-xs font-semibold text-white">Yüklü Çekirdek Modüller</div>
          <div className="flex flex-wrap gap-1.5">
            {(inventory?.scraperModules || []).map((mod: string) => (
              <span key={mod} className="rounded border border-white/10 bg-black/30 px-2 py-0.5 text-[11px] text-[#c8cde0]">
                {mod}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-2 text-xs font-semibold text-white">AI Skill Dosyaları</div>
          <div className="flex flex-wrap gap-1.5">
            {(inventory?.aiSkills || []).map((s: string) => (
              <span key={s} className="rounded border border-purple-500/20 bg-purple-500/10 px-2 py-0.5 text-[11px] text-purple-200">
                {s}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
