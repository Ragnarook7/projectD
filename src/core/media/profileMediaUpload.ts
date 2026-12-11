import type { AppSupabaseClient } from "../supabase/client";
import { uploadMediaFile } from "../supabase/storage";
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
