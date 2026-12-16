import { createMiddleware } from "@tanstack/react-start";
import { nativeDb } from "../../db/native-db.ts";

export const requireSupabaseAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const { data } = await nativeDb.auth.getUser();
    const user = data?.user;
    if (!user?.id) {
      throw new Error("Yönetici oturumu gerekli.");
    }

    return next({
      context: {
        supabase: nativeDb,
        userId: user.id,
        claims: { sub: user.id, role: "admin" },
      },
    });
  }
);

