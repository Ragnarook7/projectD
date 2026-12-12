import type { AppSupabaseClient } from "./client";
import type { Profile } from "./types";

export interface UpdateProfileParams {
  username: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
}

export async function updateMyProfile(
  client: AppSupabaseClient,
  userId: string,
  params: UpdateProfileParams,
): Promise<Profile> {
  const trimmedUsername = params.username.trim();
  if (trimmedUsername.length < 2 || trimmedUsername.length > 32) {
    throw new Error("Le pseudo doit contenir entre 2 et 32 caractères.");
  }

  const { data, error } = await client
    .from("profiles")
    .update({
      username: trimmedUsername,
      avatar_url: params.avatarUrl,
      banner_url: params.bannerUrl,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId)
    .select("*")
    .single();

  if (error) {
    const lower = error.message.toLowerCase();
    if (lower.includes("profiles_username_key") || lower.includes("23505")) {
      throw new Error("Ce pseudo est déjà utilisé par un autre membre.");
    }
    if (lower.includes("profiles_username_check")) {
      throw new Error("Le pseudo doit contenir entre 2 et 32 caractères.");
    }
    throw new Error(error.message);
  }

  return data;
}
