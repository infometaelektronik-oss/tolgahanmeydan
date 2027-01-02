import { useState, useMemo, useEffect, useCallback } from "react";
import { CalendarClock, Clock, Play, Lock, RefreshCw, Loader2 } from "lucide-react";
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

let cachedEpgChannels: LiveEpgChannel[] | null = null;
let cachedEpgSyncedAt = "";
let cachedEpgAtMs = 0;
const EPG_CLIENT_TTL_MS = 60_000;

function getProgramProgress(prog: LiveEpgProgramme, nowMs: number) {
  const startMs = new Date(prog.startAt).getTime();
  const endMs = new Date(prog.endAt).getTime();
  const total = Math.max(1, endMs - startMs);
  const elapsed = Math.min(total, Math.max(0, nowMs - startMs));
  const remainingMin = Math.max(0, Math.ceil((endMs - nowMs) / 60_000));
  const pct = Math.min(100, Math.max(0, Math.round((elapsed / total) * 100)));
  return { pct, remainingMin, isLive: nowMs >= startMs && nowMs < endMs };
}

export function ScheduleView({ registerRef, focusedKey, onPick, customer }: Props) {
  const canForeign = !customer || hasCustomerFeature(customer, "foreign-channels");
  const [channels, setChannels] = useState<LiveEpgChannel[]>(() => cachedEpgChannels || []);
  const [syncedAt, setSyncedAt] = useState<string>(() => cachedEpgSyncedAt);
  const [loading, setLoading] = useState(() => !cachedEpgChannels);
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
    const hasFreshCache =
      !force && cachedEpgChannels && cachedEpgChannels.length > 0 && Date.now() - cachedEpgAtMs < EPG_CLIENT_TTL_MS;
    if (hasFreshCache) {
      setChannels(cachedEpgChannels!);
      setSyncedAt(cachedEpgSyncedAt);
      setLoading(false);
      return;
    }
    try {
      if (force) setSyncing(true);
      else if (!cachedEpgChannels) setLoading(true);
      const r = await customerFetch(`/api/epg/schedule${force ? "?refresh=1" : ""}`);
      const res = await r.json().catch(() => ({}));
      const nextChannels = Array.isArray(res?.channels) ? res.channels : [];
      const nextSynced = res?.syncedAt || new Date().toISOString();
      if (nextChannels.length > 0 || !cachedEpgChannels) {
        setChannels(nextChannels);
        setSyncedAt(nextSynced);
        cachedEpgChannels = nextChannels;
        cachedEpgSyncedAt = nextSynced;
        cachedEpgAtMs = Date.now();
      }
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
          className="fixed top-20 right-6 z-[70] flex max-w-md items-center gap-3 rounded-2xl border border-amber-500/50 bg-black/95 px-5 py-3.5 shadow-[0_0_30px_rgba(245,158,11,0.5)] backdrop-blur-xl animate-in slide-in-from-top-4 duration-300"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-black uppercase text-amber-300">
              Doğal Canlı Yayın Koruması ({lockNotice.channel})
            </div>
            <div className="text-xs font-bold text-white/90">
              "{lockNotice.title}" ({lockNotice.time}) zaman dilimi kilitlidir. Şu an yalnızca canlı yayındaki "{lockNotice.liveTitle}" izlenebilir.
            </div>
          </div>
        </div>
      )}

      {/* 1. VIP Cyber Live EPG Banner Bar */}
      <div className="rounded-3xl border border-cyan-500/30 bg-gradient-to-r from-cyan-950/80 via-blue-950/60 to-black p-6 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500 via-blue-600 to-indigo-700 shadow-[0_0_25px_rgba(6,182,212,0.7),inset_0_1px_2px_rgba(255,255,255,0.4)] shrink-0 border border-white/20">
              <CalendarClock className="h-7 w-7 text-white drop-shadow" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-black text-white sm:text-3xl tracking-tight drop-shadow-md">
                  Canlı Yayın Akışı (EPG)
                </h1>
                <span className="rounded-full bg-cyan-500/20 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-cyan-300 border border-cyan-500/40 shadow-[0_0_12px_rgba(6,182,212,0.3)]">
                  {filteredChannels.length} Kanal · TSİ {syncedTimeLabel || "Canlı"}
                </span>
              </div>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                Kanalların resmi XMLTV EPG sunucularından çekilen anlık Türkiye saati (Europe/Istanbul) yayın akışları.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(canForeign
              ? [
                  { id: "local", label: "Yerli Kanallar EPG" },
                  { id: "foreign", label: "Yabancı Kanallar EPG" },
                ]
              : [{ id: "local", label: "Yerli Kanallar EPG" }]
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setCategoryTab(t.id as "local" | "foreign")}
                className={`rounded-full px-5 py-2.5 text-xs font-black uppercase tracking-wider outline-none transition active:scale-95 border ${
                  categoryTab === t.id
                    ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-[0_0_20px_rgba(6,182,212,0.6)] border-cyan-300/50"
                    : "bg-white/10 text-white/70 hover:bg-white/15 border-white/10"
                }`}
              >
                {t.label}
              </button>
            ))}

            <button
              onClick={() => void loadSchedule(true)}
              disabled={syncing}
              className="flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-black uppercase tracking-wider text-emerald-200 transition hover:bg-emerald-500/25 active:scale-95 disabled:opacity-60"
            >
              {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>{syncing ? "Çekiliyor..." : "EPG Güncelle"}</span>
            </button>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-white/10">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Canlı EPG akışında program, dizi, haber veya kanal ara..."
            className="w-full rounded-2xl border border-white/15 bg-black/60 px-5 py-3 text-sm font-semibold text-white placeholder-white/40 outline-none focus:border-cyan-400 focus:shadow-[0_0_20px_rgba(6,182,212,0.4)] transition"
          />
        </div>
      </div>

      {loading && channels.length === 0 ? (
        <div className="flex items-center justify-center gap-3 rounded-3xl border border-white/10 bg-white/5 p-12 text-sm font-bold text-white/70">
          <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
          <span>Canlı yayın akışı (EPG) verileri kanallardan çekiliyor...</span>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredChannels.map((ch) => {
            const logo = getChannelLogo(ch.name, ch.logoUrl, ch.category === "foreign");
            const liveIdx = getLiveProgramIndex(ch.programs);
            const currentProgram = ch.programs[liveIdx] || ch.programs[0];
            const currentProgress = currentProgram ? getProgramProgress(currentProgram, nowTick) : null;
            const fk = `epg-ch-${ch.id}`;
            const isFocus = focusedKey === fk;

            return (
              <div
                key={ch.id}
                className={`rounded-3xl border-2 p-5 sm:p-6 transition-all duration-300 shadow-xl backdrop-blur-md ${
                  isFocus
                    ? "border-cyan-400 bg-gradient-to-r from-cyan-950/50 via-slate-900/80 to-black shadow-[0_0_30px_rgba(6,182,212,0.4)]"
                    : "border-white/10 bg-gradient-to-r from-white/[0.04] via-black/60 to-black hover:border-cyan-500/40"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <div className="flex h-16 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-black/40 p-1.5">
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
                        className="h-full w-full items-center justify-center text-base font-black text-white"
                      >
                        {ch.name.slice(0, 2).toUpperCase()}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-xl font-black text-white tracking-tight sm:text-2xl">{ch.name}</h2>
                        <span className="rounded-full bg-white/10 px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-cyan-300 border border-white/15">
                          {ch.badge}
                        </span>
                      </div>
                      {currentProgram && (
                        <div className="mt-1 space-y-1.5 max-w-xl">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="flex h-2 w-2 shrink-0 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                            <span className="text-xs font-bold text-white/80">
                              Şu An: <span className="text-white font-black">{currentProgram.title}</span> ({currentProgram.startTime} - {currentProgram.endTime})
                            </span>
                            {currentProgress?.isLive && (
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-300 border border-emerald-400/30">
                                {currentProgress.remainingMin} dk kaldı
                              </span>
                            )}
                          </div>
                          {currentProgress?.isLive && (
                            <div className="flex items-center gap-2">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-blue-500 transition-all duration-500"
                                  style={{ width: `${currentProgress.pct}%` }}
                                />
                              </div>
                              <span className="font-mono text-[10px] font-bold text-cyan-300 shrink-0">
                                %{currentProgress.pct}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    ref={(el) => registerRef(fk, el)}
                    data-focus-key={fk}
                    tabIndex={-1}
                    onClick={() => handlePlayChannel(ch, currentProgram, true)}
                    className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-[0_0_20px_rgba(6,182,212,0.5)] transition hover:scale-105 active:scale-95 border border-cyan-300/40 shrink-0"
                  >
                    <Play className="h-4 w-4 fill-white" />
                    <span>Kanalı Canlı İzle</span>
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-6">
                  {ch.programs.slice(0, 12).map((prog, pIdx) => {
                    const pFk = `epg-prog-${ch.id}-${pIdx}`;
                    const progInfo = getProgramProgress(prog, nowTick);
                    const startMs = new Date(prog.startAt).getTime();
                    const endMs = new Date(prog.endAt).getTime();
                    const isLiveNow = progInfo.isLive;
                    const isPast = endMs <= nowTick;
                    const isLocked = !isLiveNow;
                    void startMs;
                    return (
                      <button
                        key={prog.id || pIdx}
                        ref={(el) => registerRef(pFk, el)}
                        data-focus-key={pFk}
                        tabIndex={-1}
                        onClick={() => handlePlayChannel(ch, prog, isLiveNow)}
                        className={`group relative flex flex-col justify-between rounded-2xl border p-3 text-left transition duration-200 outline-none ${
                          isLiveNow
                            ? "border-emerald-400/60 bg-gradient-to-b from-emerald-950/60 via-slate-900 to-black shadow-[0_0_20px_rgba(52,211,153,0.3)] ring-1 ring-emerald-400"
                            : isPast
                              ? "border-white/5 bg-black/50 opacity-60 hover:opacity-85 hover:border-white/20"
                              : "border-white/10 bg-white/[0.03] opacity-85 hover:opacity-100 hover:border-amber-400/40"
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="flex items-center gap-1 font-mono text-xs font-black text-cyan-300">
                              <Clock className="h-3 w-3" />
                              {prog.startTime}
                            </span>
                            {isLiveNow ? (
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[8px] font-black uppercase tracking-widest text-emerald-300 border border-emerald-400/40 animate-pulse">
                                Yayında
                              </span>
                            ) : isLocked ? (
                              <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[8px] font-black uppercase tracking-wider text-amber-300 border border-amber-500/30">
                                <Lock className="h-2.5 w-2.5" />
                                <span>{isPast ? "Bitti" : prog.startTime}</span>
                              </span>
                            ) : null}
                          </div>

                          <h3 className="mt-2 line-clamp-2 text-xs font-black text-white group-hover:text-cyan-200 transition">
                            {prog.title}
                          </h3>

                          {prog.description && (
                            <p className="mt-1 line-clamp-2 text-[10px] text-white/60">
                              {prog.description}
                            </p>
                          )}
                        </div>

                        <div className="mt-3 pt-2 border-t border-white/5 space-y-1.5">
                          {isLiveNow && (
                            <div>
                              <div className="flex items-center justify-between text-[9px] font-bold text-emerald-300 mb-1">
                                <span>{progInfo.remainingMin} dk kaldı</span>
                                <span>%{progInfo.pct}</span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-500"
                                  style={{ width: `${progInfo.pct}%` }}
                                />
                              </div>
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[9px] text-white/40">
                            <span>{prog.startTime} - {prog.endTime}</span>
                            {isLiveNow ? (
                              <Play className="h-3 w-3 text-emerald-400" />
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
            <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-12 text-center text-white/60">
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
