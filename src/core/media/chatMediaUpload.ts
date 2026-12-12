import type { AppSupabaseClient } from "../supabase/client";
import { uploadMediaFile } from "../supabase/storage";
import { compressImageToWebP, isAnimatedWebP, isGifFile } from "./imageCompression";

const MAX_CHAT_ANIMATED_BYTES = 3 * 1024 * 1024;
const CHAT_IMAGE_MAX_DIMENSION = 1600;
const CHAT_IMAGE_WEBP_QUALITY = 0.8;

export async function uploadChatImage(
  client: AppSupabaseClient,
  userId: string,
  file: File,
): Promise<string> {
  const isGif = isGifFile(file);
  const isAnimWebp = await isAnimatedWebP(file);

  if (isGif || isAnimWebp) {
    if (file.size > MAX_CHAT_ANIMATED_BYTES) {
      throw new Error("Les GIFs et WebP animés envoyés dans le chat sont limités à 3 Mo.");
    }
    const ext = isGif ? "gif" : "webp";
    const contentType = isGif ? "image/gif" : "image/webp";
    return uploadMediaFile(
      client,
      `chat/${userId}/${crypto.randomUUID()}.${ext}`,
      file,
      contentType,
    );
  }

  const webpBlob = await compressImageToWebP(
    file,
    CHAT_IMAGE_MAX_DIMENSION,
    CHAT_IMAGE_WEBP_QUALITY,
  );
  return uploadMediaFile(
    client,
    `chat/${userId}/${crypto.randomUUID()}.webp`,
    webpBlob,
    "image/webp",
  );
}
