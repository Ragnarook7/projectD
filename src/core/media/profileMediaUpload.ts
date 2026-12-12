import type { AppSupabaseClient } from "../supabase/client";
import { updateMyProfile } from "../supabase/profiles";
import { deleteMediaFileByUrl, uploadMediaFile } from "../supabase/storage";
import type { Profile } from "../supabase/types";
import { compressImageToWebP, isAnimatedWebP, isGifFile } from "./imageCompression";

const MAX_ANIMATED_AVATAR_BYTES = 2 * 1024 * 1024;

export async function uploadProfileAvatar(
  client: AppSupabaseClient,
  userId: string,
  file: File,
): Promise<string> {
  const isGif = isGifFile(file);
  const isAnimWebp = await isAnimatedWebP(file);

  if (isGif || isAnimWebp) {
    if (file.size >= MAX_ANIMATED_AVATAR_BYTES) {
      throw new Error("Les avatars animés (GIF/WebP) doivent faire moins de 2 Mo.");
    }
    const ext = isGif ? "gif" : "webp";
    const contentType = isGif ? "image/gif" : "image/webp";
    return uploadMediaFile(
      client,
      `avatars/${userId}/${crypto.randomUUID()}.${ext}`,
      file,
      contentType,
    );
  }

  const webpBlob = await compressImageToWebP(file, 512, 0.85);
  return uploadMediaFile(
    client,
    `avatars/${userId}/${crypto.randomUUID()}.webp`,
    webpBlob,
    "image/webp",
  );
}

export async function uploadProfileBanner(
  client: AppSupabaseClient,
  userId: string,
  file: File,
): Promise<string> {
  const bannerBlob = await compressImageToWebP(file, 1200, 0.85, 400);
  return uploadMediaFile(
    client,
    `banners/${userId}/${crypto.randomUUID()}.webp`,
    bannerBlob,
    "image/webp",
  );
}

export interface SaveProfileChangesParams {
  profile: Profile;
  username: string;
  pendingAvatar: File | null;
  pendingBanner: File | null;
  clearAvatar: boolean;
  clearBanner: boolean;
}

export async function saveProfileChanges(
  client: AppSupabaseClient,
  params: SaveProfileChangesParams,
): Promise<Profile> {
  const { profile, username, pendingAvatar, pendingBanner, clearAvatar, clearBanner } = params;
  const newlyUploadedUrls: string[] = [];

  try {
    let nextAvatarUrl = clearAvatar ? null : profile.avatar_url;
    let nextBannerUrl = clearBanner ? null : profile.banner_url;

    if (pendingAvatar) {
      nextAvatarUrl = await uploadProfileAvatar(client, profile.id, pendingAvatar);
      newlyUploadedUrls.push(nextAvatarUrl);
    }
    if (pendingBanner) {
      nextBannerUrl = await uploadProfileBanner(client, profile.id, pendingBanner);
      newlyUploadedUrls.push(nextBannerUrl);
    }

    const updated = await updateMyProfile(client, profile.id, {
      username,
      avatarUrl: nextAvatarUrl,
      bannerUrl: nextBannerUrl,
    });

    if (profile.avatar_url && profile.avatar_url !== updated.avatar_url) {
      void deleteMediaFileByUrl(client, profile.avatar_url);
    }
    if (profile.banner_url && profile.banner_url !== updated.banner_url) {
      void deleteMediaFileByUrl(client, profile.banner_url);
    }

    return updated;
  } catch (error) {
    for (const orphanUrl of newlyUploadedUrls) {
      void deleteMediaFileByUrl(client, orphanUrl);
    }
    throw error;
  }
}
