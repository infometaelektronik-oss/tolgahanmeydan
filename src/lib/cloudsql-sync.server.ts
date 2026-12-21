// SERVER-ONLY: Cloud SQL (PostgreSQL) Hybrid Persistence & Sync Helpers
// No Vite path aliases — safe for direct Node ESM execution (`node server.ts`).

import { desc, eq, inArray, isNull } from "drizzle-orm";
import { db, isSqlConfigured, withSqlRetry } from "../db/index.ts";
import { adminKvStore, agentRuns, streams, users } from "../db/schema.ts";
import { loadStore, saveStore } from "../db/native-db.ts";

export async function getKvSetting<T = unknown>(key: string, fallback: T): Promise<T> {
  if (isSqlConfigured()) {
    try {
      const rows = await db
        .select()
        .from(adminKvStore)
        .where(eq(adminKvStore.key, key))
        .limit(1);
      if (rows[0]) {
        return rows[0].value as T;
      }
    } catch (err) {
      console.warn(`[CloudSQL] KV read warning (${key}):`, (err as Error)?.message || err);
    }
  }

  try {
    const store = loadStore();
    const hit = (store.app_settings || []).find((s: any) => s.key === key);
    if (hit && hit.value !== undefined) {
      return hit.value as T;
    }
  } catch {
    // ignore fallback error
  }
  return fallback;
}

export async function setKvSetting(key: string, value: unknown): Promise<void> {
  const nowIso = new Date().toISOString();

  // Always mirror in native-db so local/JSON bootstrap remains instant
  try {
    const store = loadStore(true);
    if (!Array.isArray(store.app_settings)) store.app_settings = [];
    const idx = store.app_settings.findIndex((s: any) => s.key === key);
    const rec = { key, value, updated_at: nowIso };
    if (idx >= 0) store.app_settings[idx] = rec;
    else store.app_settings.push(rec);
    saveStore(store);
  } catch (err) {
    console.warn(`[NativeDB] KV write warning (${key}):`, (err as Error)?.message || err);
  }

  if (isSqlConfigured()) {
    try {
      await db
        .insert(adminKvStore)
        .values({
          key,
          value: value as any,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: adminKvStore.key,
          set: {
            value: value as any,
            updatedAt: new Date(),
          },
        });
    } catch (err) {
      console.warn(`[CloudSQL] KV upsert warning (${key}):`, (err as Error)?.message || err);
    }
  }
}

function mapNativeStreamToSqlRow(s: any) {
  return {
    id: String(s.id),
    title: String(s.title || "Başlıksız"),
    normalizedTitle: s.normalized_title ? String(s.normalized_title) : String(s.title || "").toLowerCase(),
    sourceUrl: String(s.source_url || ""),
    backupUrl: Array.isArray(s.backup_urls) && s.backup_urls[0] ? String(s.backup_urls[0]) : s.backup_url || null,
    category: String(s.category || "Live TV"),
    subCategory: s.sub_category ? String(s.sub_category) : null,
    platformGroup: s.platform_group ? String(s.platform_group) : null,
    streamType: s.stream_type ? String(s.stream_type) : "HLS",
    posterUrl: s.poster_url ? String(s.poster_url) : null,
    logoUrl: s.logo_url ? String(s.logo_url) : null,
    backdropUrl: s.backdrop_url ? String(s.backdrop_url) : null,
    description: s.description ? String(s.description) : null,
    channelGroup: s.channel_group ? String(s.channel_group) : null,
    country: s.country ? String(s.country) : null,
    isForeign: Boolean(s.is_foreign),
    tags: Array.isArray(s.tags) ? s.tags.map(String) : [],
    isActive: s.is_active !== false,
    status: s.status ? String(s.status) : "active",
    quarantineReason: s.quarantine_reason ? String(s.quarantine_reason) : null,
    failureCount: Number(s.failure_count || 0),
    healthScore: Number(s.health_score ?? 100),
    manualLock: Boolean(s.manual_lock),
    sortOrder: Number.isFinite(Number(s.sort_order)) ? Number(s.sort_order) : 999,
    referer: s.referer ? String(s.referer) : null,
    seriesTitle: s.series_title ? String(s.series_title) : null,
    season: s.season != null ? Number(s.season) : null,
    episode: s.episode != null ? Number(s.episode) : null,
    deletedAt: s.deleted_at ? new Date(s.deleted_at) : null,
    updatedAt: new Date(),
  };
}

export async function upsertStreamToSql(streamRow: any): Promise<void> {
  if (!isSqlConfigured() || !streamRow?.id || !streamRow?.source_url) return;
  try {
    const mapped = mapNativeStreamToSqlRow(streamRow);
    await db
      .insert(streams)
      .values(mapped)
      .onConflictDoUpdate({
        target: streams.id,
        set: {
          ...mapped,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    console.warn("[CloudSQL] Stream upsert warning:", (err as Error)?.message || err);
  }
}

export async function upsertStreamsBatchToSql(rows: any[]): Promise<number> {
  if (!isSqlConfigured() || !Array.isArray(rows) || rows.length === 0) return 0;
  let synced = 0;
  try {
    const valid = rows.filter((r) => r?.id && r?.source_url);
    for (let i = 0; i < valid.length; i += 200) {
      const chunk = valid.slice(i, i + 200).map(mapNativeStreamToSqlRow);
      for (const item of chunk) {
        await db
          .insert(streams)
          .values(item)
          .onConflictDoUpdate({
            target: streams.id,
            set: item,
          });
        synced++;
      }
    }
  } catch (err) {
    console.warn("[CloudSQL] Batch stream sync warning:", (err as Error)?.message || err);
  }
  return synced;
}

export async function deleteStreamsFromSql(ids: string[]): Promise<void> {
  if (!isSqlConfigured() || !Array.isArray(ids) || ids.length === 0) return;
  try {
    await db.delete(streams).where(inArray(streams.id, ids));
  } catch (err) {
    console.warn("[CloudSQL] Stream delete warning:", (err as Error)?.message || err);
  }
}

export async function recordAgentRun(run: {
  agentId: string;
  tabScope: string;
  status: string;
  fixedCount: number;
  scannedCount: number;
  summary: string;
  details?: Record<string, unknown>;
  triggerMode?: string;
}): Promise<void> {
  const createdAt = new Date().toISOString();
  // Mirror latest 100 runs in nativeDb app_settings for quick zero-SQL reads
  try {
    const store = loadStore(true);
    if (!Array.isArray(store.app_settings)) store.app_settings = [];
    const idx = store.app_settings.findIndex((s: any) => s.key === "agent_runs_history");
    const existing = idx >= 0 && Array.isArray(store.app_settings[idx].value) ? store.app_settings[idx].value : [];
    const next = [
      {
        id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        agentId: run.agentId,
        tabScope: run.tabScope,
        status: run.status,
        fixedCount: run.fixedCount,
        scannedCount: run.scannedCount,
        summary: run.summary,
        details: run.details || {},
        triggerMode: run.triggerMode || "manual",
        createdAt,
      },
      ...existing,
    ].slice(0, 120);
    if (idx >= 0) store.app_settings[idx] = { key: "agent_runs_history", value: next, updated_at: createdAt };
    else store.app_settings.push({ key: "agent_runs_history", value: next, updated_at: createdAt });
    saveStore(store);
  } catch {
    // ignore
  }

  if (!isSqlConfigured()) return;
  try {
    await db.insert(agentRuns).values({
      agentId: run.agentId,
      tabScope: run.tabScope,
      status: run.status,
      fixedCount: run.fixedCount,
      scannedCount: run.scannedCount,
      summary: run.summary,
      details: run.details || {},
      triggerMode: run.triggerMode || "manual",
    });
  } catch (err) {
    console.warn("[CloudSQL] Agent run log warning:", (err as Error)?.message || err);
  }
}

export async function listRecentAgentRuns(limit = 50, tabScope?: string) {
  if (isSqlConfigured()) {
    try {
      const q = tabScope
        ? db
            .select()
            .from(agentRuns)
            .where(eq(agentRuns.tabScope, tabScope))
            .orderBy(desc(agentRuns.createdAt))
            .limit(limit)
        : db.select().from(agentRuns).orderBy(desc(agentRuns.createdAt)).limit(limit);
      const rows = await q;
      if (rows.length > 0) return rows;
    } catch (err) {
      console.warn("[CloudSQL] listRecentAgentRuns warning:", (err as Error)?.message || err);
    }
  }

  const store = loadStore();
  const hit = (store.app_settings || []).find((s: any) => s.key === "agent_runs_history");
  const list = Array.isArray(hit?.value) ? hit.value : [];
  return tabScope ? list.filter((r: any) => r.tabScope === tabScope).slice(0, limit) : list.slice(0, limit);
}

export async function listSqlUsersAndRoles() {
  const store = loadStore();
  const roleMap = await getKvSetting<Record<string, string[]>>("rbac_user_roles", {});
  const members: Array<{ userId: string; email: string; displayName?: string | null; roles: string[]; createdAt: string }> = [];

  if (isSqlConfigured()) {
    try {
      const rows = await db.select().from(users).orderBy(desc(users.createdAt)).limit(200);
      for (const u of rows) {
        const extra = roleMap[u.uid] || roleMap[String(u.id)] || [];
        const roles = Array.from(new Set([u.role || "user", ...extra]));
        members.push({
          userId: u.uid || String(u.id),
          email: u.email,
          displayName: u.displayName,
          roles,
          createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString(),
        });
      }
    } catch (err) {
      console.warn("[CloudSQL] listSqlUsers warning:", (err as Error)?.message || err);
    }
  }

  // Always include primary admin credentials owner if present in app_settings
  const adminCreds = (store.app_settings || []).find((s: any) => s.key === "admin_credentials")?.value;
  if (adminCreds?.username && !members.some((m) => m.userId === "tg-admin-primary")) {
    members.unshift({
      userId: "tg-admin-primary",
      email: `${adminCreds.username}@tgnexora.local`,
      displayName: `Baş Yönetici (${adminCreds.username})`,
      roles: roleMap["tg-admin-primary"] || ["admin", "super_admin"],
      createdAt: adminCreds.createdAt || new Date().toISOString(),
    });
  }

  return members;
}

export async function setSqlMemberRole(userId: string, role: string, grant: boolean) {
  const roleMap = await getKvSetting<Record<string, string[]>>("rbac_user_roles", {});
  const cur = new Set(roleMap[userId] || []);
  if (grant) cur.add(role);
  else cur.delete(role);
  roleMap[userId] = Array.from(cur);
  await setKvSetting("rbac_user_roles", roleMap);

  if (isSqlConfigured()) {
    try {
      const primaryRole = cur.has("super_admin")
        ? "super_admin"
        : cur.has("admin")
          ? "admin"
          : Array.from(cur)[0] || "user";
      await db.update(users).set({ role: primaryRole }).where(eq(users.uid, userId));
    } catch {
      // ignore if userId is virtual admin id
    }
  }
  return roleMap[userId];
}

export async function hydrateKvFromSql(): Promise<number> {
  if (!isSqlConfigured()) return 0;
  try {
    const kvRows = await db.select().from(adminKvStore);
    if (!kvRows.length) return 0;
    const store = loadStore(true);
    if (!Array.isArray(store.app_settings)) store.app_settings = [];
    let count = 0;
    for (const row of kvRows) {
      const idx = store.app_settings.findIndex((s: any) => s.key === row.key);
      const item = {
        key: row.key,
        value: row.value,
        updated_at: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
      };
      if (idx >= 0) store.app_settings[idx] = item;
      else store.app_settings.push(item);
      count++;
    }
    saveStore(store);
    return count;
  } catch (err) {
    console.warn("[CloudSQL] hydrateKvFromSql warning:", (err as Error)?.message || err);
    return 0;
  }
}

function mapSqlRowToNativeStream(row: any) {
  return {
    id: String(row.id),
    title: String(row.title || "Başlıksız"),
    normalized_title: row.normalizedTitle ? String(row.normalizedTitle) : String(row.title || "").toLowerCase(),
    source_url: String(row.sourceUrl || ""),
    backup_urls: row.backupUrl ? [String(row.backupUrl)] : [],
    backup_url: row.backupUrl ? String(row.backupUrl) : null,
    category: String(row.category || "Live TV"),
    sub_category: row.subCategory ? String(row.subCategory) : null,
    platform_group: row.platformGroup ? String(row.platformGroup) : null,
    stream_type: row.streamType ? String(row.streamType) : "HLS",
    poster_url: row.posterUrl ? String(row.posterUrl) : null,
    logo_url: row.logoUrl ? String(row.logoUrl) : null,
    backdrop_url: row.backdropUrl ? String(row.backdropUrl) : null,
    description: row.description ? String(row.description) : null,
    channel_group: row.channelGroup ? String(row.channelGroup) : null,
    country: row.country ? String(row.country) : null,
    is_foreign: Boolean(row.isForeign),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    is_active: row.isActive !== false,
    status: row.status ? String(row.status) : "active",
    quarantine_reason: row.quarantineReason ? String(row.quarantineReason) : null,
    failure_count: Number(row.failureCount || 0),
    health_score: Number(row.healthScore ?? 100),
    manual_lock: Boolean(row.manualLock),
    sort_order: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 999,
    referer: row.referer ? String(row.referer) : null,
    series_title: row.seriesTitle ? String(row.seriesTitle) : null,
    season: row.season != null ? Number(row.season) : null,
    episode: row.episode != null ? Number(row.episode) : null,
    deleted_at: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
    created_at: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
    updated_at: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
  };
}

/**
 * Non-destructive Cloud SQL -> native-db catalog hydration.
 * Restores all non-deleted streams (Live TV, Radio, Movies, Series, TV Programs)
 * from PostgreSQL whenever local data/database.json is missing records.
 * Never deletes local-only entries.
 */
export async function hydrateStreamsFromSql(): Promise<{
  ok: boolean;
  sqlCount: number;
  mergedCount: number;
  restoredCount: number;
}> {
  if (!isSqlConfigured()) {
    return { ok: false, sqlCount: 0, mergedCount: 0, restoredCount: 0 };
  }
  try {
    const sqlRows = await withSqlRetry(
      () => db.select().from(streams).where(isNull(streams.deletedAt)),
      2,
    );
    if (!sqlRows.length) {
      return { ok: true, sqlCount: 0, mergedCount: 0, restoredCount: 0 };
    }

    const store = loadStore(true);
    const localList: any[] = Array.isArray(store.user_streams) ? store.user_streams : [];
    const byId = new Map<string, any>();

    // Keep all existing local records first (never delete anything)
    for (const item of localList) {
      if (item?.id) byId.set(String(item.id), item);
    }

    let restoredCount = 0;
    for (const row of sqlRows) {
      const mapped = mapSqlRowToNativeStream(row);
      const existing = byId.get(mapped.id);
      if (!existing) {
        byId.set(mapped.id, mapped);
        restoredCount++;
        continue;
      }
      // If SQL record is newer or local record lacks logo/backup/metadata, merge non-destructively
      const sqlUpdated = new Date(mapped.updated_at || 0).getTime();
      const localUpdated = new Date(existing.updated_at || 0).getTime();
      if (sqlUpdated > localUpdated && !existing.manual_lock) {
        byId.set(mapped.id, {
          ...existing,
          ...mapped,
          logo_url: mapped.logo_url || existing.logo_url || null,
          poster_url: mapped.poster_url || existing.poster_url || null,
          backdrop_url: mapped.backdrop_url || existing.backdrop_url || null,
        });
      }
    }

    const merged = Array.from(byId.values());
    if (restoredCount > 0 || merged.length > localList.length) {
      store.user_streams = merged;
      saveStore(store);
    }

    return {
      ok: true,
      sqlCount: sqlRows.length,
      mergedCount: merged.length,
      restoredCount,
    };
  } catch (err) {
    console.warn("[CloudSQL] hydrateStreamsFromSql warning:", (err as Error)?.message || err);
    return { ok: false, sqlCount: 0, mergedCount: 0, restoredCount: 0 };
  }
}
