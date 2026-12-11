import type { ByocConfig, RawInvitationTokenPayload } from "./types";

const CONFIG_STORAGE_KEY = "projectd.byoc.config.v1";

/**
 * Décode une chaîne Base64 (standard ou URL-safe) en texte UTF-8 strict.
 */
export function decodeBase64Utf8(rawInput: string): string {
  const compact = rawInput.trim().replace(/\s+/g, "");
  if (compact.length === 0) {
    throw new Error("Veuillez coller un code d'invitation Base64.");
  }

  const normalized = compact.replace(/-/g, "+").replace(/_/g, "/");
  if (normalized.length % 4 === 1) {
    throw new Error("Le code d'invitation Base64 est invalide ou tronqué.");
  }

  const padding = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padding);

  try {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Le code d'invitation n'est pas un jeton Base64 UTF-8 valide.");
  }
}

/**
 * Encode une chaîne UTF-8 en Base64 standard.
 */
export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function validateSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    throw new Error("Le champ supabaseUrl du jeton d'invitation est vide.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("L'URL Supabase contenue dans le jeton est invalide.");
  }

  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    throw new Error("L'URL Supabase doit utiliser le protocole HTTPS.");
  }

  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

function isServiceRoleJwt(token: string): boolean {
  const segments = token.split(".");
  if (segments.length !== 3 || !segments[1]) {
    return false;
  }
  try {
    const payloadJson = decodeBase64Utf8(segments[1]);
    const parsed: unknown = JSON.parse(payloadJson);
    if (typeof parsed === "object" && parsed !== null && "role" in parsed) {
      return (parsed as { role?: unknown }).role === "service_role";
    }
  } catch {
    return false;
  }
  return false;
}

function validatePublicSupabaseKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length === 0) {
    throw new Error("La clé publique Supabase du jeton d'invitation est vide.");
  }
  if (trimmed.startsWith("sb_secret_") || isServiceRoleJwt(trimmed)) {
    throw new Error(
      "Clé secrète détectée : utilisez uniquement la clé publique (sb_publishable_... ou anon) dans le jeton.",
    );
  }
  return trimmed;
}

function validatePayload(payload: RawInvitationTokenPayload): ByocConfig {
  if (typeof payload.supabaseUrl !== "string") {
    throw new Error("Le jeton d'invitation ne contient pas un champ supabaseUrl valide.");
  }

  const rawKey =
    typeof payload.supabaseAnonKey === "string"
      ? payload.supabaseAnonKey
      : payload.supabasePublishableKey;
  if (typeof rawKey !== "string") {
    throw new Error(
      "Le jeton d'invitation ne contient pas de clé publique supabaseAnonKey valide.",
    );
  }

  if (typeof payload.klipyApiKey !== "string" || payload.klipyApiKey.trim().length === 0) {
    throw new Error("Le jeton d'invitation ne contient pas de clé klipyApiKey valide.");
  }

  return {
    supabaseUrl: validateSupabaseUrl(payload.supabaseUrl),
    supabaseAnonKey: validatePublicSupabaseKey(rawKey),
    klipyApiKey: payload.klipyApiKey.trim(),
  };
}

/**
 * Décode et valide un jeton d'invitation Base64 contenant la configuration BYOC.
 */
export function parseInvitationToken(rawToken: string): ByocConfig {
  const utf8Json = decodeBase64Utf8(rawToken);

  let parsed: unknown;
  try {
    parsed = JSON.parse(utf8Json);
  } catch {
    throw new Error("Le jeton décodé ne contient pas un objet JSON valide.");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Le JSON du jeton d'invitation doit être un objet.");
  }

  return validatePayload(parsed as RawInvitationTokenPayload);
}

/**
 * Génère le jeton d'invitation Base64 partageable à partir de la configuration locale.
 */
export function encodeInvitationToken(config: ByocConfig): string {
  const payload = JSON.stringify({
    supabaseUrl: config.supabaseUrl,
    supabaseAnonKey: config.supabaseAnonKey,
    klipyApiKey: config.klipyApiKey,
  });
  return encodeBase64Utf8(payload);
}

export function loadStoredConfig(): ByocConfig | null {
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return validatePayload(parsed as RawInvitationTokenPayload);
  } catch {
    return null;
  }
}

export function saveStoredConfig(config: ByocConfig): void {
  window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function clearStoredConfig(): void {
  window.localStorage.removeItem(CONFIG_STORAGE_KEY);
}

/**
 * Fallback optionnel réservé au développement local via `.env.local`.
 */
export function loadDevFallbackConfig(): ByocConfig | null {
  if (!import.meta.env.DEV) {
    return null;
  }
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key =
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY;
  const klipy = import.meta.env.VITE_KLIPY_API_KEY ?? "";

  if (typeof url !== "string" || typeof key !== "string" || !url.trim() || !key.trim()) {
    return null;
  }

  try {
    return {
      supabaseUrl: validateSupabaseUrl(url),
      supabaseAnonKey: validatePublicSupabaseKey(key),
      klipyApiKey: typeof klipy === "string" ? klipy.trim() : "",
    };
  } catch {
    return null;
  }
}
