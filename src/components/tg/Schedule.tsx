import { useState, useMemo, useEffect, useCallback } from "react";
import { Clock, Play, Lock, RefreshCw, Loader2 } from "lucide-react";
import type { Media } from "./data";
import type { UserStream } from "@/lib/streams.functions";
import { getChannelLogo } from "@/lib/turkishChannelLogos";
import type { LiveEpgChannel, LiveEpgProgramme } from "@/lib/epg.functions";
import {
  customerFetch,
  hasCustomerFeature,
  type CustomerEntitlement,
} from "@/lib/customer-session.client";

type Props = {
  registerRef: (key: string, el: HTMLElement | null) => void;
  focusedKey: string | null;
  onPick?: (media: Media) => void;
  streams?: UserStream[];
  customer?: CustomerEntitlement | null;
};

export function ScheduleView({ registerRef, focusedKey, onPick, customer }: Props) {
  const canForeign = !customer || hasCustomerFeature(customer, "foreign-channels");
  const [channels, setChannels] = useState<LiveEpgChannel[]>([]);
  const [syncedAt, setSyncedAt] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const [categoryTab, setCategoryTab] = useState<"local" | "foreign">("local");
  const [searchQuery, setSearchQuery] = useState("");
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [lockNotice, setLockNotice] = useState<{
    channel: string;
    title: string;
    time: string;
    liveTitle: string;
  } | null>(null);

  const loadSchedule = useCallback(async (force = false) => {
    try {
      if (force) setSyncing(true);
      else setLoading(true);
      const r = await customerFetch(`/api/epg/schedule${force ? "?refresh=1" : ""}`);
      const res = await r.json().catch(() => ({}));
      setChannels(Array.isArray(res?.channels) ? res.channels : []);
      setSyncedAt(res?.syncedAt || new Date().toISOString());
    } catch (err) {
      console.warn("Canlı EPG yüklenemedi:", err);
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (!canForeign && categoryTab === "foreign") {
      setCategoryTab("local");
    }
  }, [canForeign, categoryTab]);

  useEffect(() => {
    void loadSchedule(false);
  }, [loadSchedule]);

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const filteredChannels = useMemo(() => {
    return channels.filter((ch) => {
      if (ch.category !== categoryTab) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const matchName = ch.name.toLowerCase().includes(q);
      const matchProg = ch.programs.some(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          (p.description || "").toLowerCase().includes(q)
      );
      return matchName || matchProg;
    });
  }, [channels, categoryTab, searchQuery]);

  const getLiveProgramIndex = useCallback(
    (programs: LiveEpgProgramme[]) => {
      const exact = programs.findIndex((p) => {
        const s = new Date(p.startAt).getTime();
        const e = new Date(p.endAt).getTime();
        return nowTick >= s && nowTick < e;
      });
      if (exact >= 0) return exact;
      const upcoming = programs.findIndex((p) => new Date(p.endAt).getTime() > nowTick);
      return upcoming >= 0 ? upcoming : Math.max(0, programs.length - 1);
    },
    [nowTick]
  );

  const handlePlayChannel = (
    ch: LiveEpgChannel,
    clickedProg?: LiveEpgProgramme,
    isClickedLive = true
  ) => {
    const liveIdx = getLiveProgramIndex(ch.programs);
    const liveProg = ch.programs[liveIdx] || ch.programs[0];

    if (clickedProg && !isClickedLive) {
      setLockNotice({
        channel: ch.name,
        title: clickedProg.title,
        time: `${clickedProg.startTime} - ${clickedProg.endTime}`,
        liveTitle: liveProg?.title || ch.name,
      });
      setTimeout(() => setLockNotice(null), 4000);
      return;
    }

    if (!onPick) return;
    const resolvedLogo = getChannelLogo(ch.name, ch.logoUrl, ch.category === "foreign");
    const activeProg = liveProg;
    const streamMedia: Media = {
      id: ch.streamId || `live-${ch.id}`,
      streamId: ch.streamId,
      title: `${ch.name} Canlı Yayın`,
      genre: "Canlı TV",
      genres: ["Canlı TV", ch.badge],
      year: new Date().getFullYear(),
      duration: "Canlı",
      rating: "9.8",
      poster: resolvedLogo || "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png",
      backdrop: resolvedLogo || "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png",
      description: activeProg
        ? `${activeProg.startTime} - ${activeProg.endTime} · ${activeProg.title}${activeProg.description ? `: ${activeProg.description}` : ""}`
        : ch.name,
      video: ch.streamUrl,
      isLive: true,
    };
    onPick(streamMedia);
  };

  const syncedTimeLabel = useMemo(() => {
    if (!syncedAt) return "";
    try {
      return new Date(syncedAt).toLocaleTimeString("tr-TR", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Istanbul",
      });
    } catch {
      return "";
    }
  }, [syncedAt]);

  return (
    <div className="space-y-6 pb-16">
      {lockNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-6 z-[70] flex max-w-md items-center gap-3 rounded-2xl border border-amber-400/50 bg-[#1a0d2e]/95 px-5 py-3.5 shadow-[0_0_30px_rgba(245,158,11,0.4)] backdrop-blur-xl animate-in slide-in-from-top-4 duration-300"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-black uppercase text-amber-300">
              Doğal Canlı Yayın Koruması ({lockNotice.channel})
            </div>
            <div className="text-xs font-bold text-white/90">
              &quot;{lockNotice.title}&quot; ({lockNotice.time}) zaman dilimi kilitlidir. Şu an yalnızca canlı yayındaki &quot;{lockNotice.liveTitle}&quot; izlenebilir.
            </div>
          </div>
        </div>
      )}

      {/* 1. Neon Violet Live EPG Banner Bar */}
      <div className="tg-neon-panel rounded-3xl border p-5 sm:p-6 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border border-purple-400/55 bg-[#0b0416] p-1.5 shadow-[0_0_26px_rgba(168,85,247,0.55)]">
              <img
                src="/assets/nav-icons/schedule.png"
                alt=""
                aria-hidden="true"
                className="h-full w-full rounded-xl object-cover scale-110"
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl drop-shadow-[0_0_18px_rgba(168,85,247,0.35)]">
                  Canlı Yayın Akışı
                </h1>
                <span className="rounded-lg border border-fuchsia-400/40 bg-purple-500/25 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-purple-100 shadow-[0_0_14px_rgba(168,85,247,0.35)] tabular-nums">
                  {filteredChannels.length} Kanal · TSİ {syncedTimeLabel || "Canlı"}
                </span>
              </div>
              <p className="mt-1 text-xs text-purple-100/75 sm:text-sm">
                Kanalların resmi XMLTV EPG sunucularından çekilen anlık Türkiye saati (Europe/Istanbul) yayın akışları.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(canForeign
              ? [
                  { id: "local", label: "Yerli Kanallar" },
                  { id: "foreign", label: "Yabancı Kanallar" },
                ]
              : [{ id: "local", label: "Yerli Kanallar" }]
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setCategoryTab(t.id as "local" | "foreign")}
                className={`rounded-xl border px-4 py-2 text-xs font-black uppercase tracking-wider outline-none transition active:scale-95 ${
                  categoryTab === t.id
                    ? "border-fuchsia-300/70 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow-[0_0_20px_rgba(192,132,252,0.5)]"
                    : "border-purple-500/25 bg-purple-950/35 text-purple-100/75 hover:border-purple-400/50 hover:bg-purple-900/45 hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}

            <button
              onClick={() => void loadSchedule(true)}
              disabled={syncing}
              className="flex items-center gap-2 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-4 py-2 text-xs font-black uppercase tracking-wider text-emerald-200 transition hover:bg-emerald-500/25 active:scale-95 disabled:opacity-60"
            >
              {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>{syncing ? "Çekiliyor..." : "EPG Güncelle"}</span>
            </button>
          </div>
        </div>

        <div className="mt-5 border-t border-purple-400/15 pt-4">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Canlı EPG akışında program, dizi, haber veya kanal ara..."
            className="w-full rounded-2xl border border-purple-400/25 bg-[#0b0416]/80 px-5 py-3 text-sm font-semibold text-white placeholder-purple-200/40 outline-none transition focus:border-fuchsia-400 focus:shadow-[0_0_22px_rgba(192,132,252,0.38)]"
          />
        </div>
      </div>

      {loading && channels.length === 0 ? (
        <div className="flex items-center justify-center gap-3 rounded-3xl border border-purple-500/25 bg-purple-950/25 p-12 text-sm font-bold text-purple-100/80">
          <Loader2 className="h-5 w-5 animate-spin text-fuchsia-400" />
          <span>Canlı yayın akışı (EPG) verileri kanallardan çekiliyor...</span>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredChannels.map((ch) => {
            const logo = getChannelLogo(ch.name, ch.logoUrl, ch.category === "foreign");
            const liveIdx = getLiveProgramIndex(ch.programs);
            const currentProgram = ch.programs[liveIdx] || ch.programs[0];
            const fk = `epg-ch-${ch.id}`;
            const isFocus = focusedKey === fk;

            return (
              <div
                key={ch.id}
                className={`rounded-3xl border p-5 backdrop-blur-xl transition-all duration-300 sm:p-6 ${
                  isFocus
                    ? "border-fuchsia-400/85 bg-gradient-to-br from-purple-900/55 via-[#150829]/95 to-[#0b0415] shadow-[0_0_34px_rgba(192,132,252,0.42)]"
                    : "border-purple-500/25 bg-gradient-to-br from-[#170a2d]/88 via-[#0e061b]/92 to-[#080312]/96 shadow-[0_12px_32px_rgba(0,0,0,0.42)] hover:border-purple-400/50 hover:shadow-[0_0_28px_rgba(147,51,234,0.28)]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-purple-400/15 pb-4">
                  <div className="flex items-center gap-4">
                    <div className="flex h-15 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-purple-400/30 bg-[#090312]/80 p-1.5 shadow-[inset_0_0_16px_rgba(168,85,247,0.16)]">
                      {logo ? (
                        <img
                          src={logo}
                          alt={ch.name}
                          onError={(e) => {
                            const img = e.currentTarget;
                            img.style.display = "none";
                            const fb = img.nextElementSibling as HTMLElement | null;
                            if (fb) fb.style.display = "flex";
                          }}
                          className="h-full w-full object-contain"
                        />
                      ) : null}
                      <div
                        style={{ display: logo ? "none" : "flex" }}
                        className="h-full w-full items-center justify-center text-base font-black text-purple-100"
                      >
                        {ch.name.slice(0, 2).toUpperCase()}
                      </div>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-xl font-black tracking-tight text-white sm:text-2xl">{ch.name}</h2>
                        <span className="rounded-md border border-purple-400/30 bg-purple-500/20 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-purple-200">
                          {ch.badge}
                        </span>
                      </div>
                      {currentProgram && (
                        <div className="mt-1 flex items-center gap-2">
                          <span className="flex h-2 w-2 shrink-0 rounded-full bg-fuchsia-400 animate-pulse shadow-[0_0_10px_rgba(232,121,249,0.95)]" />
                          <span className="text-xs font-bold text-purple-100/80">
                            Şu An: <span className="font-black text-white">{currentProgram.title}</span>{" "}
                            <span className="font-mono text-purple-300 tabular-nums">
                              ({currentProgram.startTime} - {currentProgram.endTime})
                            </span>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    ref={(el) => registerRef(fk, el)}
                    data-focus-key={fk}
                    tabIndex={-1}
                    onClick={() => handlePlayChannel(ch, currentProgram, true)}
                    className="flex items-center gap-2 rounded-2xl border border-fuchsia-300/60 bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-600 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-[0_0_22px_rgba(168,85,247,0.55)] transition hover:scale-105 hover:brightness-110 active:scale-95"
                  >
                    <Play className="h-4 w-4 fill-white" />
                    <span>Kanalı Canlı İzle</span>
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-6">
                  {ch.programs.slice(0, 12).map((prog, pIdx) => {
                    const pFk = `epg-prog-${ch.id}-${pIdx}`;
                    const startMs = new Date(prog.startAt).getTime();
                    const endMs = new Date(prog.endAt).getTime();
                    const isLiveNow = nowTick >= startMs && nowTick < endMs;
                    const isPast = endMs <= nowTick;
                    const isLocked = !isLiveNow;
                    const progressPct =
                      isLiveNow && endMs > startMs
                        ? Math.max(2, Math.min(100, Math.round(((nowTick - startMs) / (endMs - startMs)) * 100)))
                        : 0;
                    return (
                      <button
                        key={prog.id || pIdx}
                        ref={(el) => registerRef(pFk, el)}
                        data-focus-key={pFk}
                        tabIndex={-1}
                        onClick={() => handlePlayChannel(ch, prog, isLiveNow)}
                        className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-3 text-left outline-none transition duration-200 ${
                          isLiveNow
                            ? "border-fuchsia-400/80 bg-gradient-to-b from-purple-800/55 via-[#180a2f]/95 to-[#0d051a] shadow-[0_0_24px_rgba(192,132,252,0.34)] ring-1 ring-purple-400/60"
                            : isPast
                              ? "border-purple-500/12 bg-[#0a0414]/65 opacity-60 hover:border-purple-400/30 hover:opacity-85"
                              : "border-purple-500/20 bg-purple-950/25 opacity-90 hover:border-purple-400/45 hover:bg-purple-900/35 hover:opacity-100"
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`flex items-center gap-1 font-mono text-xs font-black tabular-nums ${
                                isLiveNow ? "text-fuchsia-200" : "text-purple-300"
                              }`}
                            >
                              <Clock className="h-3 w-3" />
                              {prog.startTime}
                            </span>
                            {isLiveNow ? (
                              <span className="rounded-md border border-fuchsia-300/60 bg-fuchsia-500/25 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-widest text-fuchsia-100 animate-pulse">
                                Yayında
                              </span>
                            ) : isLocked ? (
                              <span className="flex items-center gap-1 rounded-md border border-amber-400/30 bg-amber-500/12 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider text-amber-300">
                                <Lock className="h-2.5 w-2.5" />
                                <span>{isPast ? "Bitti" : prog.startTime}</span>
                              </span>
                            ) : null}
                          </div>

                          <h3 className="mt-2 line-clamp-2 text-xs font-black text-white transition group-hover:text-fuchsia-200">
                            {prog.title}
                          </h3>

                          {prog.description && (
                            <p className="mt-1 line-clamp-2 text-[10px] text-purple-100/60">
                              {prog.description}
                            </p>
                          )}
                        </div>

                        <div className="mt-3 space-y-2 border-t border-purple-400/15 pt-2">
                          {isLiveNow && (
                            <div className="h-1 w-full overflow-hidden rounded-full bg-purple-950">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-purple-500 via-fuchsia-400 to-violet-300 shadow-[0_0_8px_rgba(217,70,239,0.85)]"
                                style={{ width: `${progressPct}%` }}
                              />
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[9px] text-purple-200/50 tabular-nums">
                            <span>
                              {prog.startTime} - {prog.endTime}
                            </span>
                            {isLiveNow ? (
                              <Play className="h-3 w-3 text-fuchsia-300 fill-fuchsia-300" />
                            ) : (
                              <Lock className="h-3 w-3 text-amber-400/70" />
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {filteredChannels.length === 0 && (
            <div className="rounded-3xl border border-dashed border-purple-400/25 bg-purple-950/20 p-12 text-center text-purple-200/70">
              {searchQuery
                ? "Arama kriterine uygun yayın akışı programı bulunamadı."
                : "Bu kategori için EPG akışı bulunamadı."}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
