// SERVER-ONLY: Permanent Deletion Blocklist
// Ensures streams permanently deleted from Trash or Quarantine (e.g. Lazio Tv)
// NEVER re-enter the catalog, quarantine, or broken-link scanner during M3U/crawler/seed syncs.

import { loadStore, saveStore } from "../db/native-db.ts";
import { setKvSetting } from "./cloudsql-sync.server.ts";

const BLOCKLIST_KEY = "deleted_stream_blocklist";
const MAX_ENTRIES = 5000;

export type DeletedStreamBlocklist = {
  urls: string[];
  titles: string[];
  ids: string[];
  updatedAt: string;
};

export function normalizeBlockedUrl(raw: unknown): string {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  return s.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

export function normalizeBlockedTitleKey(title: unknown, category?: unknown): string {
  const cleanTitle = String(title || "")
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\b(hd|fhd|uhd|4k|sd|720p|1080p|tr)\b/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
  if (!cleanTitle || cleanTitle.length < 3) return "";
  const cat = String(category || "").trim().toLowerCase();
  return cat ? `${cat}::${cleanTitle}` : cleanTitle;
}

export function getDeletedStreamBlocklist(): DeletedStreamBlocklist {
  const store = loadStore();
  const row = (store.app_settings || []).find((s: any) => s && s.key === BLOCKLIST_KEY);
  const val = (row?.value || {}) as Partial<DeletedStreamBlocklist>;
  return {
    urls: Array.isArray(val.urls) ? val.urls : [],
    titles: Array.isArray(val.titles) ? val.titles : [],
    ids: Array.isArray(val.ids) ? val.ids : [],
    updatedAt: typeof val.updatedAt === "string" ? val.updatedAt : new Date(0).toISOString(),
  };
}

async function saveBlocklist(next: DeletedStreamBlocklist): Promise<void> {
  const store = loadStore(true);
  if (!Array.isArray(store.app_settings)) store.app_settings = [];
  const idx = store.app_settings.findIndex((s: any) => s && s.key === BLOCKLIST_KEY);
  const entry = { key: BLOCKLIST_KEY, value: next, updated_at: next.updatedAt };
  if (idx >= 0) store.app_settings[idx] = entry;
  else store.app_settings.push(entry);
  saveStore(store);
  await setKvSetting(BLOCKLIST_KEY, next).catch(() => {});
}

export async function recordDeletedStreams(
  items: Array<{ id?: unknown; title?: unknown; source_url?: unknown; sourceUrl?: unknown; category?: unknown }>,
): Promise<DeletedStreamBlocklist> {
  const cur = getDeletedStreamBlocklist();
  const urlSet = new Set(cur.urls);
  const titleSet = new Set(cur.titles);
  const idSet = new Set(cur.ids);

  let changed = false;
  for (const item of items) {
    if (!item) continue;
    const u = normalizeBlockedUrl(item.source_url ?? item.sourceUrl);
    if (u && !urlSet.has(u)) {
      urlSet.add(u);
      changed = true;
    }
    const tkWithCat = normalizeBlockedTitleKey(item.title, item.category);
    if (tkWithCat && !titleSet.has(tkWithCat)) {
      titleSet.add(tkWithCat);
      changed = true;
    }
    const tkPlain = normalizeBlockedTitleKey(item.title);
    if (tkPlain && !titleSet.has(tkPlain)) {
      titleSet.add(tkPlain);
      changed = true;
    }
    const id = String(item.id || "").trim();
    if (id && !idSet.has(id)) {
      idSet.add(id);
      changed = true;
    }
  }

  if (!changed) return cur;

  const next: DeletedStreamBlocklist = {
    urls: Array.from(urlSet).slice(-MAX_ENTRIES),
    titles: Array.from(titleSet).slice(-MAX_ENTRIES),
    ids: Array.from(idSet).slice(-MAX_ENTRIES),
    updatedAt: new Date().toISOString(),
  };
  await saveBlocklist(next);
  return next;
}

export async function unblockRestoredStream(item: {
  id?: unknown;
  title?: unknown;
  source_url?: unknown;
  category?: unknown;
}): Promise<void> {
  const cur = getDeletedStreamBlocklist();
  const u = normalizeBlockedUrl(item.source_url);
  const tkWithCat = normalizeBlockedTitleKey(item.title, item.category);
  const tkPlain = normalizeBlockedTitleKey(item.title);
  const id = String(item.id || "").trim();

  const nextUrls = cur.urls.filter((x) => x !== u);
  const nextTitles = cur.titles.filter((x) => x !== tkWithCat && x !== tkPlain);
  const nextIds = cur.ids.filter((x) => x !== id);
  if (
    nextUrls.length === cur.urls.length &&
    nextTitles.length === cur.titles.length &&
    nextIds.length === cur.ids.length
  ) {
    return;
  }
  await saveBlocklist({
    urls: nextUrls,
    titles: nextTitles,
    ids: nextIds,
    updatedAt: new Date().toISOString(),
  });
}

export function isStreamPermanentlyDeleted(item: {
  id?: unknown;
  title?: unknown;
  source_url?: unknown;
  sourceUrl?: unknown;
  url?: unknown;
  category?: unknown;
}): boolean {
  const list = getDeletedStreamBlocklist();
  if (list.urls.length === 0 && list.titles.length === 0 && list.ids.length === 0) {
    return false;
  }
  const id = String(item.id || "").trim();
  if (id && list.ids.includes(id)) return true;

  const u = normalizeBlockedUrl(item.source_url ?? item.sourceUrl ?? item.url);
  if (u && list.urls.includes(u)) return true;

  const tkWithCat = normalizeBlockedTitleKey(item.title, item.category);
  if (tkWithCat && list.titles.includes(tkWithCat)) return true;

  const tkPlain = normalizeBlockedTitleKey(item.title);
  if (tkPlain && list.titles.includes(tkPlain)) return true;

  return false;
}
