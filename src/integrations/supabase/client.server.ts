import { nativeDb } from "../../db/native-db.ts";

export const supabaseAdmin = nativeDb;
export const createSupabaseAdminClient = () => nativeDb;
export default supabaseAdmin;
