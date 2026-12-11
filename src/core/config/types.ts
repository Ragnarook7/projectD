/**
 * Configuration BYOC décodée depuis le jeton d'invitation Base64.
 */
export interface ByocConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  klipyApiKey: string;
}

/**
 * Structure JSON brute extraite avant validation stricte.
 * Accepte `supabaseAnonKey` ainsi que l'alias `supabasePublishableKey`.
 */
export interface RawInvitationTokenPayload {
  supabaseUrl?: unknown;
  supabaseAnonKey?: unknown;
  supabasePublishableKey?: unknown;
  klipyApiKey?: unknown;
}
