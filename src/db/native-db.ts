/**
 * Native Database Engine for TG NexoRA TV
 * Supports file-based persistence on server, memory + lightweight preferences in client,
 * with full PostgREST-compatible fluent API.
 */

export interface DbData {
  user_streams: any[];
  home_rows: any[];
  home_row_items: any[];
  layout_sections: any[];
  app_settings: any[];
  tg_tv_schedule: any[];
  archive_episodes: any[];
  epg_sources: any[];
  epg_programmes: any[];
  automation_rules: any[];
  audit_logs: any[];
  system_metrics: any[];
  user_roles: any[];
  user_favorites: any[];
  notifications: any[];
  scraper_seeds: any[];
  watch_events: any[];
  pending_imports: any[];
}

const DEFAULT_ADMIN_ID = "tg-admin-primary";

// Initial featured TG NexoRA TV stream with official logo
const TG_TV_STREAM = {
  id: "tgtv-official-channel",
  title: "TG NexoRA TV",
  source_url: "https://www.youtube.com/watch?v=ZvXzoYwm-GU",
  category: "Movies",
  stream_type: "vod",
  poster_url: "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png",
  backdrop_url: "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png",
  logo_url: "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png",
  description: "TG NexoRA TV resmi yayın kanalı. Kesintisiz Türk sineması klasikleri ve özel içerikler.",
  tags: ["TG TV", "Sinema", "Türk Sineması"],
  is_active: true,
  status: "active",
  last_checked_at: new Date().toISOString(),
  failure_count: 0,
  created_at: "2026-10-31T00:00:00.000Z",
  updated_at: new Date().toISOString(),
  sort_order: -100,
  channel_group: "TG TV",
  sub_category: "Yerli Sinema",
  country: "Türkiye",
  is_foreign: false,
  health_score: 100,
  manual_lock: true,
};

let memoryStore: DbData | null = null;
let memoryStoreStatKey = "";
let isNode = typeof window === "undefined";

function getEmptyStore(): DbData {
  return {
    user_streams: [TG_TV_STREAM],
    home_rows: [
      {
        id: "hero-1",
        title: "Öne Çıkanlar",
        kind: "hero",
        mode: "rule",
        display: "poster",
        rule: { category: "Live TV", country: "Türkiye", sub_category: "Ulusal" },
        max_items: 8,
        position: 0,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "row-1",
        title: "Ulusal Kanallar",
        kind: "row",
        mode: "rule",
        display: "channel",
        rule: { category: "Live TV", country: "Türkiye", sub_category: "Ulusal" },
        max_items: 40,
        position: 1,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "row-recent-m3u",
        title: "Yeni Eklenen İçerikler",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { sort: "newest" },
        max_items: 40,
        position: 2,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "row-2",
        title: "Popüler Diziler",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", is_foreign: false },
        max_items: 40,
        position: 2,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "row-3",
        title: "Filmler",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Movies" },
        max_items: 40,
        position: 3,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "row-4",
        title: "Yabancı Diziler",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", is_foreign: true },
        max_items: 40,
        position: 4,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "home-row-netflix",
        title: "Netflix",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", sub_category: "Netflix" },
        max_items: 40,
        position: 5,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "home-row-hbo",
        title: "HBO Max",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", sub_category: "HBO" },
        max_items: 40,
        position: 6,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "home-row-tabii",
        title: "Tabii TV",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", sub_category: "Tabii TV" },
        max_items: 40,
        position: 7,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "home-row-blutv",
        title: "BluTV",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", sub_category: "BluTV" },
        max_items: 40,
        position: 8,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "home-row-disney",
        title: "Disney+",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", sub_category: "Disney+" },
        max_items: 40,
        position: 9,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "home-row-gain",
        title: "Gain",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", sub_category: "Gain" },
        max_items: 40,
        position: 10,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "home-row-tod",
        title: "TOD",
        kind: "row",
        mode: "rule",
        display: "poster",
        rule: { category: "Series", sub_category: "TOD" },
        max_items: 40,
        position: 11,
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    home_row_items: [],
    layout_sections: [
      { id: "s1", key: "hero", title: "Öne Çıkanlar (Slider)", kind: "hero", position: 0, enabled: true },
      { id: "s2", key: "series_tr", title: "Popüler Diziler", kind: "row", position: 1, enabled: true },
      { id: "s3", key: "series_foreign", title: "Yabancı Diziler", kind: "row", position: 2, enabled: true },
      { id: "s4", key: "movies", title: "Filmler", kind: "row", position: 3, enabled: true },
      { id: "s5", key: "live_tv", title: "Canlı TV", kind: "row", position: 4, enabled: true },
      { id: "s6", key: "foreign_channels", title: "Yabancı Kanallar", kind: "row", position: 5, enabled: true },
    ],
    app_settings: [
      { key: "scraper_enabled", value: true, updated_at: new Date().toISOString() },
      { key: "auto_publish", value: false, updated_at: new Date().toISOString() },
    ],
    tg_tv_schedule: [],
    archive_episodes: [],
    epg_sources: [],
    epg_programmes: [],
    automation_rules: [],
    audit_logs: [],
    system_metrics: [],
    user_roles: [
      { id: "role-1", user_id: DEFAULT_ADMIN_ID, role: "admin", created_at: new Date().toISOString() },
      { id: "role-2", user_id: DEFAULT_ADMIN_ID, role: "super_admin", created_at: new Date().toISOString() },
    ],
    user_favorites: [],
    notifications: [],
    scraper_seeds: [],
    watch_events: [],
    pending_imports: [],
  };
}

function getNodeModule(name: string) {
  try {
    const p = (globalThis as any).process;
    if (p && typeof p.getBuiltinModule === "function") {
      const mod = p.getBuiltinModule(name);
      if (mod) return mod;
    }
    const gReq = (globalThis as any).require;
    if (typeof gReq === "function") {
      return gReq(name);
    }
    return null;
  } catch {
    return null;
  }
}

const SENSITIVE_SETTING_KEYS = new Set([
  "admin_credentials",
  "session_signing_key",
  "core_stream_engine_api_key",
  "colab_gpu_bridge_token",
  "colab_gpu_config",
  "colab_gpu_last_report",
  "colab_gpu_jobs",
  "deleted_stream_blocklist",
  "github_sync_config",
  "github_sync_token",
  "release_distribution_config",
  "customers_fallback",
  "customer_sessions_fallback",
  "customer_packages_fallback",
  "customer_gate_config",
]);

export function memoryDbSync(partial: Partial<DbData>, notify = false): DbData {
  const base = memoryStore || getEmptyStore();
  for (const [k, v] of Object.entries(partial)) {
    if (Array.isArray(v)) {
      (base as any)[k] = v;
    }
  }
  if (!base.user_streams.some((s) => s.id === TG_TV_STREAM.id || String(s.title || "").includes("TG TV"))) {
    base.user_streams.unshift(TG_TV_STREAM);
  }
  memoryStore = base;
  if (notify && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("tg-db-synced"));
  }
  return base;
}

export function loadStore(forceReload = false): DbData {
  if (memoryStore && !forceReload && !isNode) return memoryStore;

  const current: DbData = getEmptyStore();

  if (isNode) {
    try {
      const fs = getNodeModule("fs");
      const path = getNodeModule("path");
      if (fs && path) {
        const dbPath = path.resolve(process.cwd(), "data/database.json");
        const initPath = path.resolve(process.cwd(), "data/initial_data.json");
        const targetPath = fs.existsSync(dbPath) ? dbPath : fs.existsSync(initPath) ? initPath : null;
        if (targetPath) {
          let statKey = "";
          try {
            const st = fs.statSync(targetPath);
            statKey = `${targetPath}:${st.mtimeMs}:${st.size}`;
          } catch {}
          if (memoryStore && !forceReload && statKey && statKey === memoryStoreStatKey) {
            return memoryStore;
          }
          const raw = fs.readFileSync(targetPath, "utf-8");
          if (raw) {
            const parsed = JSON.parse(raw);
            Object.assign(current, parsed);
          }
          memoryStoreStatKey = statKey;
        }
      }
    } catch (e) {
      console.warn("[NativeDB] Could not load from filesystem:", e);
    }
  } else {
    // In browser: lightweight prefs in localStorage; catalog arrives via /api/db/bootstrap
    try {
      const local = localStorage.getItem("tg_nexora_tv_db") || localStorage.getItem("tg_dizi_db");
      if (local) {
        const parsed = JSON.parse(local);
        if (parsed.user_streams) {
          delete parsed.user_streams;
          localStorage.setItem("tg_nexora_tv_db", JSON.stringify(parsed));
        }
        try {
          localStorage.removeItem("tg_dizi_db");
        } catch {}
        if (Array.isArray(parsed.user_favorites)) current.user_favorites = parsed.user_favorites;
        if (Array.isArray(parsed.notifications)) current.notifications = parsed.notifications;
        if (Array.isArray(parsed.app_settings)) {
          current.app_settings = parsed.app_settings.filter((s: any) => !SENSITIVE_SETTING_KEYS.has(s?.key));
        }
      }
    } catch {
      try {
        localStorage.removeItem("tg_nexora_tv_db");
        localStorage.removeItem("tg_dizi_db");
      } catch {
        // ignore
      }
    }
  }

  for (const key of Object.keys(getEmptyStore()) as (keyof DbData)[]) {
    if (!Array.isArray(current[key])) {
      current[key] = [];
    }
  }

  if (!current.user_streams.some((s) => s.id === TG_TV_STREAM.id || String(s.title || "").includes("TG TV"))) {
    current.user_streams.unshift(TG_TV_STREAM);
  }

  memoryStore = current;
  return current;
}

export function saveStore(store: DbData): void {
  memoryStore = store;
  if (isNode) {
    try {
      const fs = getNodeModule("fs");
      const path = getNodeModule("path");
      if (fs && path) {
        const dbDir = path.resolve(process.cwd(), "data");
        if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
        const dbPath = path.resolve(dbDir, "database.json");
        const tmpPath = path.resolve(dbDir, `.database.json.tmp.${process.pid}.${Date.now()}`);
        const jsonStr = JSON.stringify(store);
        fs.writeFileSync(tmpPath, jsonStr, "utf-8");
        fs.renameSync(tmpPath, dbPath);
        try {
          const st = fs.statSync(dbPath);
          memoryStoreStatKey = `${dbPath}:${st.mtimeMs}:${st.size}`;
        } catch {
          memoryStoreStatKey = "";
        }
      }
    } catch (e) {
      console.warn("[NativeDB] Could not write to disk:", e);
    }
  } else {
    try {
      const safeSettings = (store.app_settings || []).filter((s: any) => !SENSITIVE_SETTING_KEYS.has(s?.key));
      const clientPayload = {
        user_favorites: store.user_favorites,
        notifications: store.notifications,
        app_settings: safeSettings,
      };
      localStorage.setItem("tg_nexora_tv_db", JSON.stringify(clientPayload));
      try {
        localStorage.removeItem("tg_dizi_db");
      } catch {}
      if (typeof fetch !== "undefined") {
        const token = typeof (globalThis as any).__tgGetAdminToken === "function" ? (globalThis as any).__tgGetAdminToken() : null;
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (token) headers.Authorization = `Bearer ${token}`;
        fetch("/api/db/sync", {
          method: "POST",
          headers,
          body: JSON.stringify(clientPayload),
        }).catch(() => {});
      }
    } catch {
      // ignore
    }
  }
}

/* ------------------------------------------------------------------ */
/* Query Builder mimicking Supabase / PostgREST API                  */
/* ------------------------------------------------------------------ */

export class QueryBuilder<T = any> implements PromiseLike<{ data: T | null; error: any; count?: number | null }> {
  private tableName: keyof DbData;
  private selectFields: string = "*";
  private countMode?: "exact" | "planned" | "estimated";
  private isHead: boolean = false;
  private filters: Array<(row: any) => boolean> = [];
  private orderFn?: (a: any, b: any) => number;
  private limitCount?: number;
  private rangeOffset: number = 0;
  private rangeLimit?: number;
  private singleResult: boolean = false;
  private maybeSingleResult: boolean = false;

  private isInsert = false;
  private isUpdate = false;
  private isDelete = false;
  private isUpsert = false;
  private upsertOptions?: { onConflict?: string; ignoreDuplicates?: boolean };
  private payload: any = null;

  constructor(tableName: keyof DbData) {
    this.tableName = tableName;
  }

  select(fields: string = "*", opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean }) {
    this.selectFields = fields;
    if (opts?.count) this.countMode = opts.count;
    if (opts?.head) this.isHead = opts.head;
    return this;
  }

  insert(values: any | any[]) {
    this.isInsert = true;
    this.payload = values;
    return this;
  }

  update(values: any) {
    this.isUpdate = true;
    this.payload = values;
    return this;
  }

  delete() {
    this.isDelete = true;
    this.deleteConfirmed();
    return this;
  }

  private deleteConfirmed() {
    // marker
  }

  upsert(values: any | any[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.isUpsert = true;
    this.payload = values;
    this.upsertOptions = opts;
    return this;
  }

  not(column: string, operator: string, value: any) {
    if (operator === "is" || operator === "eq") {
      this.filters.push((row) => row[column] !== value);
    } else if (operator === "in") {
      const set = new Set(Array.isArray(value) ? value.map((v) => String(v)) : [String(value)]);
      this.filters.push((row) => !set.has(String(row[column])));
    } else {
      this.filters.push((row) => row[column] !== value);
    }
    return this;
  }

  eq(column: string, value: any) {
    this.filters.push((row) => {
      const v = row[column];
      return v === value || String(v) === String(value);
    });
    return this;
  }

  neq(column: string, value: any) {
    this.filters.push((row) => row[column] !== value);
    return this;
  }

  gt(column: string, value: any) {
    this.filters.push((row) => row[column] > value);
    return this;
  }

  gte(column: string, value: any) {
    this.filters.push((row) => row[column] >= value);
    return this;
  }

  lt(column: string, value: any) {
    this.filters.push((row) => row[column] < value);
    return this;
  }

  lte(column: string, value: any) {
    this.filters.push((row) => row[column] <= value);
    return this;
  }

  is(column: string, value: any) {
    this.filters.push((row) => row[column] === value || (value === null && row[column] == null));
    return this;
  }

  in(column: string, values: any[]) {
    const set = new Set(values.map((v) => String(v)));
    this.filters.push((row) => set.has(String(row[column])));
    return this;
  }

  like(column: string, pattern: string) {
    const re = new RegExp("^" + pattern.replace(/%/g, ".*").replace(/_/g, ".") + "$");
    this.filters.push((row) => re.test(String(row[column] ?? "")));
    return this;
  }

  ilike(column: string, pattern: string) {
    const cleanPattern = pattern.replace(/^%+|%+$/g, "").toLowerCase();
    this.filters.push((row) => String(row[column] ?? "").toLowerCase().includes(cleanPattern));
    return this;
  }

  contains(column: string, value: any) {
    this.filters.push((row) => {
      const field = row[column];
      if (Array.isArray(field)) {
        if (Array.isArray(value)) return value.every((v) => field.includes(v));
        return field.includes(value);
      }
      if (typeof field === "object" && field !== null) {
        return Object.entries(value).every(([k, v]) => field[k] === v);
      }
      return false;
    });
    return this;
  }

  or(conditionStr: string) {
    // Basic support for e.g. "title.ilike.%foo%,description.ilike.%foo%"
    const conditions = conditionStr.split(",").map((c) => c.trim());
    this.filters.push((row) => {
      return conditions.some((cond) => {
        const parts = cond.split(".");
        if (parts.length >= 3) {
          const col = parts[0];
          const op = parts[1];
          const val = parts.slice(2).join(".");
          if (op === "eq") return String(row[col]) === val;
          if (op === "ilike") return String(row[col] ?? "").toLowerCase().includes(val.replace(/%/g, "").toLowerCase());
        }
        return false;
      });
    });
    return this;
  }

  order(column: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
    const asc = opts?.ascending !== false;
    const prevOrder = this.orderFn;
    this.orderFn = (a, b) => {
      if (prevOrder) {
        const r = prevOrder(a, b);
        if (r !== 0) return r;
      }
      const valA = a[column];
      const valB = b[column];
      if (valA === valB) return 0;
      if (valA == null) return asc ? 1 : -1;
      if (valB == null) return asc ? -1 : 1;
      if (valA < valB) return asc ? -1 : 1;
      return asc ? 1 : -1;
    };
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  range(from: number, to: number) {
    this.rangeOffset = from;
    this.rangeLimit = to - from + 1;
    return this;
  }

  single() {
    this.singleResult = true;
    return this;
  }

  maybeSingle() {
    this.maybeSingleResult = true;
    return this;
  }

  private execute(): { data: any; error: any; count?: number | null } {
    const store = loadStore();
    const table = store[this.tableName];
    if (!Array.isArray(table)) {
      return { data: null, error: new Error(`Table ${String(this.tableName)} does not exist`) };
    }

    // INSERT
    if (this.isInsert) {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted: any[] = [];
      for (const item of items) {
        const newItem = {
          id: item.id || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `item-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`),
          created_at: item.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...item,
        };
        table.unshift(newItem);
        inserted.push(newItem);
      }
      saveStore(store);
      return { data: Array.isArray(this.payload) ? inserted : inserted[0], error: null };
    }

    // UPSERT
    if (this.isUpsert) {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const upserted: any[] = [];
      const conflictCol = this.upsertOptions?.onConflict;
      for (const item of items) {
        let existingIdx = -1;
        if (conflictCol && item[conflictCol] !== undefined) {
          existingIdx = table.findIndex((r) => r[conflictCol] === item[conflictCol]);
        } else if (item.id) {
          existingIdx = table.findIndex((r) => r.id === item.id);
        } else if (item.url) {
          existingIdx = table.findIndex((r) => r.url === item.url);
        } else if (item.source_url) {
          existingIdx = table.findIndex((r) => r.source_url === item.source_url);
        } else if (item.key) {
          existingIdx = table.findIndex((r) => r.key === item.key);
        }

        if (existingIdx >= 0) {
          if (this.upsertOptions?.ignoreDuplicates) {
            upserted.push(table[existingIdx]);
          } else {
            table[existingIdx] = { ...table[existingIdx], ...item, updated_at: new Date().toISOString() };
            upserted.push(table[existingIdx]);
          }
        } else {
          const newItem = {
            id: item.id || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `item-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`),
            created_at: item.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...item,
          };
          table.unshift(newItem);
          upserted.push(newItem);
        }
      }
      saveStore(store);
      return { data: Array.isArray(this.payload) ? upserted : upserted[0], error: null };
    }

    // UPDATE
    if (this.isUpdate) {
      let updatedCount = 0;
      const updated: any[] = [];
      for (let i = 0; i < table.length; i++) {
        if (this.filters.every((f) => f(table[i]))) {
          table[i] = { ...table[i], ...this.payload, updated_at: new Date().toISOString() };
          updated.push(table[i]);
          updatedCount++;
        }
      }
      saveStore(store);
      return { data: updated, error: null, count: updatedCount };
    }

    // DELETE
    if (this.isDelete) {
      const remaining: any[] = [];
      let deletedCount = 0;
      for (const row of table) {
        if (this.filters.every((f) => f(row))) {
          deletedCount++;
        } else {
          remaining.push(row);
        }
      }
      store[this.tableName] = remaining;
      saveStore(store);
      return { data: null, error: null, count: deletedCount };
    }

    // SELECT
    let result = table.filter((row) => this.filters.every((f) => f(row)));
    const totalCount = result.length;

    if (this.orderFn) {
      result.sort(this.orderFn);
    }

    if (this.rangeLimit != null) {
      result = result.slice(this.rangeOffset, this.rangeOffset + this.rangeLimit);
    } else if (this.rangeOffset > 0) {
      result = result.slice(this.rangeOffset);
    }

    if (this.limitCount != null) {
      result = result.slice(0, this.limitCount);
    }

    if (this.isHead) {
      return { data: null, error: null, count: totalCount };
    }

    if (this.singleResult) {
      if (result.length === 0) return { data: null, error: new Error("Row not found"), count: 0 };
      return { data: result[0], error: null, count: 1 };
    }

    if (this.maybeSingleResult) {
      return { data: result.length > 0 ? result[0] : null, error: null, count: result.length };
    }

    return {
      data: result,
      error: null,
      count: this.countMode ? totalCount : undefined,
    };
  }

  then<TResult1 = { data: T | null; error: any; count?: number | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: T | null; error: any; count?: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    const res = this.execute();
    return Promise.resolve(res).then(onfulfilled, onrejected);
  }
}

/* ------------------------------------------------------------------ */
/* Auth implementation                                                */
/* ------------------------------------------------------------------ */

export class NativeAuth {
  admin = {
    listUsers: async (_params?: any) => ({
      data: { users: [] as any[] },
      error: null,
    }),
    deleteUser: async (_id: string) => ({ error: new Error("Unauthorized") }),
  };

  private session: {
    access_token: string;
    token_type: string;
    expires_in: number;
    user: { id: string; email?: string; app_metadata?: Record<string, any> };
  } | null = null;
  private listeners: Array<(event: string, session: any) => void> = [];

  async getSession() {
    return { data: { session: this.session }, error: null };
  }

  async getUser() {
    return { data: { user: this.session?.user ?? null }, error: null };
  }

  async getClaims(_token?: string) {
    if (!this.session?.user) {
      return { data: { claims: null }, error: new Error("No active session") };
    }
    return {
      data: {
        claims: {
          sub: this.session.user.id,
          email: this.session.user.email,
          role: this.session.user.app_metadata?.role || "viewer",
        },
      },
      error: null,
    };
  }

  async signInWithPassword(_creds: { email: string; password?: string }) {
    return { data: { user: null, session: null }, error: new Error("Yönetim girişi /api/admin/auth/login üzerinden doğrulanmalıdır.") };
  }

  async signInWithOAuth(_provider: string, _opts?: any) {
    return { data: { provider: "google", url: null }, error: new Error("OAuth yapılandırılmadı.") };
  }

  async signOut() {
    this.session = null;
    this.notify("SIGNED_OUT");
    return { error: null };
  }

  async setSession(tokens: any) {
    if (tokens && tokens.access_token && tokens.user) {
      this.session = { ...tokens };
      this.notify("TOKEN_REFRESHED");
    } else {
      this.session = null;
    }
    return { data: { session: this.session }, error: null };
  }

  onAuthStateChange(callback: (event: string, session: any) => void) {
    this.listeners.push(callback);
    setTimeout(() => callback("INITIAL_SESSION", this.session), 0);
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            this.listeners = this.listeners.filter((l) => l !== callback);
          },
        },
      },
    };
  }

  private notify(event: string) {
    for (const l of this.listeners) {
      try {
        l(event, this.session);
      } catch (e) {
        console.error(e);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Realtime Channel implementation                                    */
/* ------------------------------------------------------------------ */

class NativeChannel {
  name: string;
  constructor(name: string) {
    this.name = name;
  }
  on(_event: string, _opts: any, _callback: (payload: any) => void) {
    return this;
  }
  subscribe() {
    return this;
  }
  unsubscribe() {}
}

/* ------------------------------------------------------------------ */
/* Supabase Client API compatible Native Client                       */
/* ------------------------------------------------------------------ */

export class NativeClient {
  auth = new NativeAuth();

  from<T = any>(table: keyof DbData | string): QueryBuilder<T> {
    return new QueryBuilder<T>(table as keyof DbData);
  }

  async rpc(fnName: string, args?: any): Promise<{ data: any; error: any }> {
    const store = loadStore();

    if (fnName === "has_role") {
      const role = args?._role || args?.role;
      const uid = args?._user_id || args?.user_id;
      if (!uid || !role) return { data: false, error: null };
      const has = store.user_roles.some(
        (r) => (r.role === role || r.role === "super_admin") && r.user_id === uid
      );
      return { data: has, error: null };
    }

    if (fnName === "get_system_status") {
      const active = store.user_streams.filter((s) => s.is_active && !s.deleted_at).length;
      const quarantine = store.user_streams.filter((s) => !s.is_active && !s.deleted_at).length;
      return {
        data: {
          active_count: active,
          quarantine_count: quarantine,
          last_check_at: new Date().toISOString(),
        },
        error: null,
      };
    }

    if (fnName === "stream_facets") {
      const countries: Record<string, number> = {};
      const subcats: Record<string, number> = {};
      for (const s of store.user_streams) {
        if (s.deleted_at) continue;
        const c = s.country || "";
        countries[c] = (countries[c] || 0) + 1;
        const sub = s.sub_category || "";
        subcats[sub] = (subcats[sub] || 0) + 1;
      }
      const facets = [
        ...Object.entries(countries).map(([val, n]) => ({ kind: "country", value: val, n })),
        ...Object.entries(subcats).map(([val, n]) => ({ kind: "sub_category", value: val, n })),
      ];
      return { data: facets, error: null };
    }

    return { data: null, error: null };
  }

  channel(name: string) {
    return new NativeChannel(name);
  }

  removeChannel(_channel: any) {}
}

export const nativeDb = new NativeClient();
