import { useEffect, useState } from "react";
import { Plus, Trash2, RefreshCcw } from "lucide-react";
import { adminJson } from "@/lib/admin-session.client";
import { clearBootstrapCache } from "@/lib/stream-client";
import type { UserStream } from "@/lib/streams.functions";

type Episode = {
  id: string;
  series_id: string;
  series_title?: string;
  season: number;
  episode_num: number;
  title?: string;
  source_url: string;
  created_at: string;
};

export function EpisodeManager({ streams }: { streams: UserStream[] }) {
  const series = streams.filter((s) => s.category === "Series");
  const [contentId, setContentId] = useState<string>("");
  const [allEpisodes, setAllEpisodes] = useState<Episode[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ season: 1, episodeNumber: 1, title: "", streamUrl: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const reload = async () => {
    setLoading(true);
    try {
      const json = await adminJson("/api/admin/episodes");
      setAllEpisodes(Array.isArray(json.items) ? json.items : []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Bölümler yüklenemedi");
      setAllEpisodes([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
  }, []);

  const selectedSeries = series.find((s) => s.id === contentId);
  const episodes = allEpisodes.filter((e) => e.series_id === contentId);

  const submit = async () => {
    if (!contentId || !selectedSeries) {
      setErr("Önce bir dizi seç.");
      return;
    }
    if (!form.streamUrl.trim()) {
      setErr("Stream URL zorunlu.");
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      await adminJson("/api/admin/episodes/add", {
        method: "POST",
        body: JSON.stringify({
          seriesId: contentId,
          seriesTitle: selectedSeries.title,
          season: form.season,
          episodeNum: form.episodeNumber,
          title: form.title.trim() || `${selectedSeries.title} · S${form.season}B${form.episodeNumber}`,
          sourceUrl: form.streamUrl.trim(),
        }),
      });
      await clearBootstrapCache().catch(() => {});
      window.dispatchEvent(new Event("tg-db-synced"));
      setForm({ season: form.season, episodeNumber: form.episodeNumber + 1, title: "", streamUrl: "" });
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Eklenemedi");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
      <section className="rounded-xl border border-white/10 bg-[#121629] p-4">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Diziler ({series.length})
        </h3>
        {series.length === 0 && (
          <p className="text-xs text-slate-500">
            Henüz dizi yok. "Yeni İçerik Ekle" sekmesinden Dizi ekleyebilirsiniz.
          </p>
        )}
        <ul className="max-h-[65vh] space-y-1 overflow-y-auto">
          {series.map((s) => (
            <li key={s.id}>
              <button
                onClick={() => setContentId(s.id)}
                className={`w-full truncate rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  contentId === s.id
                    ? "bg-gradient-to-r from-[#8053e8] to-[#6241c5] text-white"
                    : "text-slate-300 hover:bg-[#1f2642]"
                }`}
              >
                {s.title}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-white/10 bg-[#121629] p-5">
        {!contentId ? (
          <p className="text-xs text-slate-400">Bölümlerini yönetmek için soldan bir dizi seçin.</p>
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-400">Sezon</span>
                <input
                  type="number"
                  min={0}
                  value={form.season}
                  onChange={(e) => setForm((f) => ({ ...f, season: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-400">Bölüm No</span>
                <input
                  type="number"
                  min={0}
                  value={form.episodeNumber}
                  onChange={(e) => setForm((f) => ({ ...f, episodeNumber: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
                />
              </label>
              <label className="block md:col-span-2">
                <span className="mb-1 block text-[11px] font-medium text-slate-400">Stream URL</span>
                <input
                  value={form.streamUrl}
                  onChange={(e) => setForm((f) => ({ ...f, streamUrl: e.target.value }))}
                  placeholder="https://.../bolum.m3u8"
                  className="w-full rounded-lg border border-white/15 bg-[#171c32] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#9565ff]"
                />
              </label>
            </div>

            {err && (
              <div className="mb-3 rounded-lg border border-red-800/70 bg-red-950/50 px-3 py-2 text-xs text-red-200">
                {err}
              </div>
            )}

            <div className="mb-4 flex gap-2">
              <button
                onClick={submit}
                disabled={busy}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#8053e8] to-[#6241c5] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> {busy ? "Ekleniyor…" : "Bölüm Ekle"}
              </button>
              <button
                onClick={reload}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171c32] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-[#1f2642]"
              >
                <RefreshCcw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Yenile
              </button>
            </div>

            <div className="space-y-2">
              {episodes.length === 0 && !loading && (
                <p className="text-xs text-slate-500">Bu dizide henüz bölüm yok.</p>
              )}
              {episodes
                .slice()
                .sort((a, b) => a.season - b.season || a.episode_num - b.episode_num)
                .map((ep) => (
                  <div
                    key={ep.id}
                    className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#171c32] px-3 py-2"
                  >
                    <div className="w-16 font-mono text-xs font-semibold text-[#c8b2ff] tabular-nums">
                      S{ep.season}E{ep.episode_num}
                    </div>
                    <div className="min-w-0 flex-1 truncate font-mono text-xs text-slate-300">
                      {ep.source_url}
                    </div>
                    {confirmDeleteId === ep.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminJson("/api/admin/episodes/delete", {
                                method: "POST",
                                body: JSON.stringify({ id: ep.id }),
                              });
                              await clearBootstrapCache().catch(() => {});
                              window.dispatchEvent(new Event("tg-db-synced"));
                              setConfirmDeleteId(null);
                              await reload();
                            } catch (e) {
                              setErr(e instanceof Error ? e.message : "Bölüm silinemedi");
                            }
                          }}
                          className="rounded border border-red-700 bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
                        >
                          Sil
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-white/15 bg-[#171c32] px-2 py-1 text-[11px] text-slate-300 hover:bg-[#242c4c]"
                        >
                          İptal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(ep.id)}
                        className="rounded border border-white/10 p-1.5 text-red-400 hover:bg-red-950/40"
                        title="Bölümü Sil"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
