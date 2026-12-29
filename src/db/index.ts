import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

declare global {
  var _postgresPool: Pool | undefined;
}

export function isSqlConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST &&
      process.env.SQL_USER &&
      process.env.SQL_PASSWORD &&
      process.env.SQL_DB_NAME,
  );
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      port: 5432,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 15,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5_000,
      allowExitOnIdle: false,
    });

    global._postgresPool.on("error", (err) => {
      if (isTransientSqlError(err)) {
        // Cloud SQL Developer / proxy closes idle sockets during scale-to-zero; pg.Pool evicts the client automatically.
        console.warn("[CloudSQL Pool] Transient idle disconnect (auto-recovering):", getSqlErrorMessage(err));
        return;
      }
      console.error("[CloudSQL Pool] Idle client error:", getSqlErrorMessage(err));
    });
  }
  return global._postgresPool;
};

export async function closePool(): Promise<void> {
  if (global._postgresPool) {
    const p = global._postgresPool;
    global._postgresPool = undefined;
    await p.end().catch(() => {});
  }
}

export function getSqlErrorCode(err: unknown): string {
  const anyErr = err as any;
  return String(anyErr?.code || anyErr?.cause?.code || "");
}

export function getSqlErrorMessage(err: unknown): string {
  const anyErr = err as any;
  return String(anyErr?.cause?.message || anyErr?.message || err || "");
}

export function isTransientSqlError(err: unknown): boolean {
  const code = getSqlErrorCode(err);
  const msg = getSqlErrorMessage(err).toLowerCase();
  return (
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "ENOENT" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    code === "57P01" ||
    code === "57P02" ||
    code === "57P03" ||
    code === "08000" ||
    code === "08003" ||
    code === "08006" ||
    msg.includes("connection terminated") ||
    msg.includes("connection ended") ||
    msg.includes("timeout") ||
    msg.includes("starting up") ||
    msg.includes("econnreset") ||
    msg.includes("enoent") ||
    msg.includes("socket")
  );
}

export async function withSqlRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < retries && isTransientSqlError(err)) {
        await closePool().catch(() => {});
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export function getDb() {
  return drizzle(createPool(), { schema });
}

// Lazy proxy so resetting global._postgresPool seamlessly binds subsequent queries to the fresh pool
export const db = new Proxy({} as ReturnType<typeof drizzle<typeof schema>>, {
  get(_target, prop, receiver) {
    const instance = drizzle(createPool(), { schema });
    const val = Reflect.get(instance as object, prop, receiver);
    return typeof val === "function" ? val.bind(instance) : val;
  },
});

