import type { ByocConfig } from "../config/types";
import { clearSupabaseClient, getSupabaseClient, type AppSupabaseClient } from "./client";
import type { Profile } from "./types";

export interface JoinServerParams {
  config: ByocConfig;
  username: string;
  password: string;
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "object" && error !== null && "message" in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === "string") {
      return msg;
    }
  }
  return "Une erreur inattendue est survenue lors de la connexion.";
}

/**
 * Traduit les erreurs Auth / PostgREST / réseau en messages clairs en français.
 */
export function formatAuthError(error: unknown): string {
  const raw = extractErrorMessage(error);
  const lower = raw.toLowerCase();

  if (lower.includes("mot de passe du serveur incorrect")) {
    return "Mot de passe du serveur incorrect.";
  }
  if (lower.includes("session non initialisée")) {
    return "La session anonyme n'a pas pu être initialisée. Veuillez réessayer.";
  }
  if (
    lower.includes("profiles_username_key") ||
    lower.includes("duplicate key") ||
    lower.includes("23505")
  ) {
    return "Ce pseudo est déjà utilisé par un autre membre du serveur.";
  }
  if (lower.includes("profiles_username_check")) {
    return "Le pseudo doit contenir entre 2 et 32 caractères.";
  }
  if (lower.includes("anonymous sign-ins are disabled") || lower.includes("anonymous_provider_disabled")) {
    return "La connexion anonyme est désactivée sur ce projet Supabase (activez « Anonymous Sign-Ins » dans Authentication > Providers).";
  }
  if (lower.includes("invalid api key") || lower.includes("no api key found")) {
    return "La clé publique Supabase du code d'invitation a été refusée par le serveur.";
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("load failed") ||
    lower.includes("fetch")
  ) {
    return "Impossible de joindre le serveur Supabase. Vérifiez l'URL du jeton et votre connexion.";
  }

  return raw;
}

function normalizeRpcProfile(data: Profile | Profile[] | null): Profile | null {
  if (!data) {
    return null;
  }
  return Array.isArray(data) ? (data[0] ?? null) : data;
}

async function ensureAnonymousSession(client: AppSupabaseClient): Promise<void> {
  const { data: existing, error: sessionError } = await client.auth.getSession();
  if (!sessionError && existing.session) {
    return;
  }

  const { data: signedIn, error: signInError } = await client.auth.signInAnonymously();
  if (signInError || !signedIn.session) {
    throw signInError ?? new Error("Session non initialisée");
  }
}

async function callVerifyAndJoin(
  client: AppSupabaseClient,
  username: string,
  password: string,
): Promise<Profile> {
  const { data, error } = await client.rpc("verify_and_join_server", {
    p_username: username,
    p_password: password,
  });

  if (error) {
    throw error;
  }

  const profile = normalizeRpcProfile(data);
  if (!profile) {
    throw new Error("Le serveur n'a renvoyé aucun profil utilisateur.");
  }

  return profile;
}

/**
 * Restaure une session existante au démarrage si la configuration locale et le profil sont valides.
 */
export async function restoreSession(config: ByocConfig): Promise<Profile | null> {
  try {
    const client = getSupabaseClient(config);
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError || !sessionData.session) {
      return null;
    }

    const { data: profile, error: profileError } = await client
      .from("profiles")
      .select("*")
      .eq("id", sessionData.session.user.id)
      .maybeSingle();

    if (profileError || !profile) {
      return null;
    }

    return profile;
  } catch {
    return null;
  }
}

/**
 * Authentifie anonymement l'utilisateur puis vérifie le mot de passe serveur via RPC.
 */
export async function joinServer({
  config,
  username,
  password,
}: JoinServerParams): Promise<Profile> {
  const trimmedUsername = username.trim();
  if (trimmedUsername.length < 2 || trimmedUsername.length > 32) {
    throw new Error("Le pseudo doit contenir entre 2 et 32 caractères.");
  }
  if (password.length === 0) {
    throw new Error("Veuillez saisir le mot de passe du serveur.");
  }

  const client = getSupabaseClient(config);

  try {
    await ensureAnonymousSession(client);
    return await callVerifyAndJoin(client, trimmedUsername, password);
  } catch (firstError) {
    const message = extractErrorMessage(firstError).toLowerCase();
    if (message.includes("session non initialisée") || message.includes("jwt")) {
      await client.auth.signOut();
      const { error: retryAuthError } = await client.auth.signInAnonymously();
      if (retryAuthError) {
        throw new Error(formatAuthError(retryAuthError));
      }
      try {
        return await callVerifyAndJoin(client, trimmedUsername, password);
      } catch (retryError) {
        await client.auth.signOut();
        throw new Error(formatAuthError(retryError));
      }
    }

    await client.auth.signOut();
    throw new Error(formatAuthError(firstError));
  }
}

export async function signOutServer(config: ByocConfig): Promise<void> {
  const client = getSupabaseClient(config);
  await client.auth.signOut();
  clearSupabaseClient();
}
