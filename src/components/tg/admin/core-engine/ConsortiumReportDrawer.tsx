import { X } from "lucide-react";

export function ConsortiumReportDrawer({
  open,
  onClose,
  report,
}: {
  open: boolean;
  onClose: () => void;
  report: any;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-xl flex-col border-l border-white/10 bg-[#0e1222] text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold">Tri-AI Konsorsiyum Raporu</h3>
            <p className="text-xs text-[#8c94b1]">
              Sağlık Skoru: %{Number(report?.healthScore || 0)} · {report?.repairExecuted ? "Otomatik onarım çalıştırıldı" : "Salt okunur denetim"}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-[#8c94b1] hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {report?.summaryText ? (
            <pre className="whitespace-pre-wrap rounded-xl border border-white/10 bg-black/30 p-3 font-sans text-[12px] leading-relaxed text-[#d7dced]">
              {report.summaryText}
            </pre>
          ) : null}

          {Array.isArray(report?.masterAgents) && report.masterAgents.length > 0 ? (
            <div className="space-y-3">
              {report.masterAgents.map((agent: any) => (
                <div key={agent.id} className="rounded-xl border border-white/10 bg-[#121629] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{agent.name}</span>
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      %{agent.score}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#8c94b1]">{agent.summary}</p>
                  <div className="mt-2.5 grid gap-1.5 sm:grid-cols-3">
                    {(agent.subAgents || []).map((sub: any) => (
                      <div key={sub.id} className="rounded-lg bg-black/25 p-2">
                        <div className="truncate font-medium text-[#e0e4f5]">{sub.name}</div>
                        <div className="mt-0.5 text-[10px] text-purple-300">{sub.metric}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {Array.isArray(report?.findings) && report.findings.length > 0 ? (
            <div className="space-y-2">
              <div className="font-semibold text-white">Bulgular</div>
              {report.findings.map((f: any, idx: number) => (
                <div
                  key={idx}
                  className={`rounded-lg border p-2.5 ${
                    f.severity === "ok"
                      ? "border-emerald-500/25 bg-emerald-500/10"
                      : "border-amber-500/25 bg-amber-500/10"
                  }`}
                >
                  <div className="font-semibold text-white">{f.title}</div>
                  <div className="mt-0.5 text-[11px] text-[#d0d5e6]">{f.detail}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
