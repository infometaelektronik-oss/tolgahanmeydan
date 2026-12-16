import { eq } from "drizzle-orm";
import { db, isSqlConfigured } from "./index.ts";
import { users } from "./schema.ts";

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  if (!isSqlConfigured()) {
    return null;
  }
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName || null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          ...(displayName ? { displayName } : {}),
        },
      })
      .returning();
    return result[0] || null;
  } catch (error) {
    console.error("Database user upsert failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  if (!isSqlConfigured()) {
    return null;
  }
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error("Database user fetch failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
