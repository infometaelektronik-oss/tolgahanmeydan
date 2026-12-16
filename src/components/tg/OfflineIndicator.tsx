import { WifiOff } from "lucide-react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[160] flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-600/95 px-3.5 py-2 text-xs font-bold text-white shadow-lg">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Çevrimdışı Mod — Önbellekteki içerikler gösteriliyor</span>
    </div>
  );
}
