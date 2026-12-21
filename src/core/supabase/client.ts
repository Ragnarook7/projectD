import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ByocConfig } from "../config/types";
import type { Database } from "./types";

export type AppSupabaseClient = SupabaseClient<Database>;

let cachedClient: AppSupabaseClient | null = null;
let cachedConfigSignature: string | null = null;

function buildSignature(config: ByocConfig): string {
  return `${config.supabaseUrl}::${config.supabaseAnonKey}`;
}

/**
 * Initialise (ou réutilise) dynamiquement le client Supabase pour la config donnée.
 */
export function getSupabaseClient(config: ByocConfig): AppSupabaseClient {
  const signature = buildSignature(config);
  if (cachedClient && cachedConfigSignature === signature) {
    return cachedClient;
  }

  cachedClient = createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    realtime: {
      heartbeatIntervalMs: 15_000,
    },
  });
  cachedConfigSignature = signature;
  return cachedClient;
}

export function clearSupabaseClient(): void {
  cachedClient = null;
  cachedConfigSignature = null;
}
