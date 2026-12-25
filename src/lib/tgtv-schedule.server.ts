import { loadStore, saveStore } from "../db/native-db.ts";
import { TG_CHANNELS, type TGChannelId } from "./tg-tv-channels.ts";
import {
  generateScheduleRowsForChannel,
  getBreakPoolForChannel,
  getChannelPool,
  TG_BRAND_LOGO,
  type BreakTrailer,
} from "./tgtv-pools.ts";

function resolveChannelId(raw?: string | null): TGChannelId {
  const valid = TG_CHANNELS.find((c) => c.id === raw);
  return (valid?.id || "tgtv-hd") as TGChannelId;
}

export function ensureChannelScheduleSync(channelIdInput?: string | null) {
  const channelId = resolveChannelId(channelIdInput);
  const store = loadStore();
  if (!Array.isArray(store.tg_tv_schedule)) store.tg_tv_schedule = [];
  const now = new Date();
  const nowIso = now.toISOString();

  const existing = store.tg_tv_schedule
    .filter((r: any) => r.channel_id === channelId && String(r.end_at || "") >= nowIso)
    .sort((a: any, b: any) => String(a.start_at).localeCompare(String(b.start_at)));

  const breakRows = existing.filter((r: any) => Boolean(r.is_break)).slice(0, 6);
  const hasBreakSlots = breakRows.length > 0;
  const coversNow = existing.some((r: any) => r.start_at <= nowIso && r.end_at >= nowIso);
  const poolUrls = new Set(getChannelPool(channelId).map((p) => p.stream_url));
  const allowedBreakUrls = new Set(getBreakPoolForChannel(channelId).map((p) => p.streamUrl));
  const nonBreakRows = existing.filter((r: any) => !r.is_break).slice(0, 6);
  const poolSynced = nonBreakRows.length > 0 && nonBreakRows.every((r: any) => poolUrls.has(r.stream_url));
  const breaksSynced =
    breakRows.length > 0 &&
    breakRows.every((r: any) => {
      const trailers = Array.isArray(r.break_trailers) ? r.break_trailers : [];
      if (trailers.length === 0) return allowedBreakUrls.has(r.stream_url);
      return trailers.every((t: any) => allowedBreakUrls.has(t.streamUrl));
    });

  if (existing.length >= 10 && hasBreakSlots && coversNow && poolSynced && breaksSynced) {
    return store.tg_tv_schedule.filter((r: any) => r.channel_id === channelId);
  }

  const fresh = generateScheduleRowsForChannel(channelId, now);
  const writable = loadStore(true);
  writable.tg_tv_schedule = [
    ...(writable.tg_tv_schedule || []).filter((r: any) => r.channel_id !== channelId),
    ...fresh,
  ];
  saveStore(writable);
  return fresh;
}

export function getTGTVCurrentData(channelIdInput?: string | null) {
  const channelId = resolveChannelId(channelIdInput);
  const channelInfo = TG_CHANNELS.find((c) => c.id === channelId) || TG_CHANNELS[0];
  const rows = ensureChannelScheduleSync(channelId);
  const now = new Date();
  const nowIso = now.toISOString();

  const sorted = [...rows].sort((a: any, b: any) => String(a.start_at).localeCompare(String(b.start_at)));
  const row = sorted.find((r: any) => r.start_at <= nowIso && r.end_at >= nowIso);

  if (!row) {
    return {
      channel: channelInfo,
      item: {
        id: `${channelId}-live`,
        channelId,
        title: channelInfo.name,
        description: channelInfo.description,
        streamUrl: channelInfo.fallbackStreamUrl,
        backupUrl: channelInfo.fallbackStreamUrl,
        posterUrl: TG_BRAND_LOGO,
        startAt: new Date(now.getTime() - 1800_000).toISOString(),
        endAt: new Date(now.getTime() + 5400_000).toISOString(),
      },
      offsetSeconds: 1800,
    };
  }

  const totalElapsedSec = Math.max(0, Math.floor((now.getTime() - new Date(row.start_at).getTime()) / 1000));
  let activeTitle = row.title;
  let activeDesc = row.description || undefined;
  let activeStreamUrl = row.stream_url;
  let activePosterUrl = row.poster_url || TG_BRAND_LOGO;
  let effectiveOffset = totalElapsedSec;

  if (row.is_break && Array.isArray(row.break_trailers) && row.break_trailers.length > 0) {
    const trailers = row.break_trailers as BreakTrailer[];
    const idx = Math.min(trailers.length - 1, Math.floor(totalElapsedSec / 30));
    const tr = trailers[idx];
    activeTitle = `Reklam & Fragman Kuşağı · ${tr.title}`;
    activeDesc = `[${idx + 1}/${trailers.length}] ${tr.title} — Sıradaki program az sonra yayında.`;
    activeStreamUrl = tr.streamUrl;
    activePosterUrl = tr.posterUrl || activePosterUrl;
    effectiveOffset = totalElapsedSec % 30;
  }

  const nextRow = sorted.find((r: any) => String(r.start_at) >= String(row.end_at));

  return {
    channel: channelInfo,
    item: {
      id: row.id,
      channelId,
      title: activeTitle,
      description: activeDesc,
      streamUrl: activeStreamUrl,
      backupUrl: row.backup_url || undefined,
      posterUrl: activePosterUrl,
      startAt: row.start_at,
      endAt: row.end_at,
      isBreak: Boolean(row.is_break),
      breakTrailers: row.break_trailers,
    },
    offsetSeconds: effectiveOffset,
    next: nextRow
      ? {
          id: nextRow.id,
          channelId,
          title: nextRow.title,
          description: nextRow.description || undefined,
          streamUrl: nextRow.stream_url,
          backupUrl: nextRow.backup_url || undefined,
          posterUrl: nextRow.poster_url || undefined,
          startAt: nextRow.start_at,
          endAt: nextRow.end_at,
          isBreak: Boolean(nextRow.is_break),
          breakTrailers: nextRow.break_trailers,
        }
      : undefined,
  };
}

export function getTGTVScheduleData(channelIdInput?: string | null) {
  const channelId = resolveChannelId(channelIdInput);
  const rows = ensureChannelScheduleSync(channelId);
  const today = new Date();
  const start = new Date(today.getTime() - 2 * 3600_000).toISOString();
  const end = new Date(today.getTime() + 24 * 3600_000).toISOString();

  return rows
    .filter((r: any) => String(r.end_at) >= start && String(r.start_at) <= end)
    .sort((a: any, b: any) => String(a.start_at).localeCompare(String(b.start_at)))
    .map((r: any) => ({
      id: r.id,
      channelId: r.channel_id || channelId,
      title: r.title,
      description: r.description || undefined,
      streamUrl: r.stream_url,
      backupUrl: r.backup_url || undefined,
      posterUrl: r.poster_url || undefined,
      startAt: r.start_at,
      endAt: r.end_at,
      isBreak: Boolean(r.is_break),
      breakTrailers: r.break_trailers,
    }));
}

export function getAllTGTVCurrentData() {
  const items: Record<string, ReturnType<typeof getTGTVCurrentData>> = {};
  for (const ch of TG_CHANNELS) {
    items[ch.id] = getTGTVCurrentData(ch.id);
  }
  return { items };
}

export function regenerateTGTVScheduleData(channelIdInput?: string | null) {
  const targets = channelIdInput ? [resolveChannelId(channelIdInput)] : TG_CHANNELS.map((c) => c.id);
  const writable = loadStore(true);
  const targetSet = new Set<string>(targets);
  const remaining = (writable.tg_tv_schedule || []).filter((r: any) => !targetSet.has(r.channel_id));
  const now = new Date();
  const generated = targets.flatMap((ch) => generateScheduleRowsForChannel(ch, now));
  writable.tg_tv_schedule = [...remaining, ...generated];
  saveStore(writable);
  return { refreshed: targets.length, success: true };
}
