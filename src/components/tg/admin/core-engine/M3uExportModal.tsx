import { useState } from "react";
import { Download, X } from "lucide-react";
import { adminFetch } from "@/lib/admin-session.client";

export function M3uExportModal({
  open,
  onClose,
  hideUnknownDefault,
}: {
  open: boolean;
  onClose: () => void;
  hideUnknownDefault: boolean;
}) {
  const [category, setCategory] = useState("all");
  const [hideUnknown, setHideUnknown] = useState(hideUnknownDefault);
  const [downloading, setDownloading] = useState(false);

  if (!open) return null;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const qs = new URLSearchParams({
        category,
        hideUnknown: hideUnknown ? "1" : "0",
      });
      const res = await adminFetch(`/api/core-engine/export.m3u?${qs.toString()}`);
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tg-nexora-tv-${category}.m3u`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onClose();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#121629] p-5 text-white shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold">M3U Playlist Dışa Aktar</h3>
          <button type="button" onClick={onClose} className="rounded p-1 text-[#8c94b1] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <label className="block">
            <span className="mb-1 block text-[#8c94b1]">Kategori</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-white outline-none"
            >
              <option value="all">Tümü</option>
              <option value="Live TV">Canlı TV</option>
              <option value="Movies">Filmler</option>
              <option value="Series">Diziler</option>
              <option value="TV Programs">TV Programları</option>
              <option value="Radio">Radyo</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-[#c8cde0]">
            <input
              type="checkbox"
              checked={hideUnknown}
              onChange={(e) => setHideUnknown(e.target.checked)}
              className="accent-purple-500"
            />
            <span>"Bilinmeyen" başlıklı kayıtları dışarıda bırak</span>
          </label>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#c8cde0] hover:bg-white/5">
            Vazgeç
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {downloading ? "Hazırlanıyor..." : "İndir (.m3u)"}
          </button>
        </div>
      </div>
    </div>
  );
}
