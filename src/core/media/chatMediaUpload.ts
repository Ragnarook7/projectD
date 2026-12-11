import type { AppSupabaseClient } from "../supabase/client";
import { uploadMediaFile } from "../supabase/storage";
import { compressImageToWebP, isGifFile } from "./imageCompression";

const MAX_CHAT_GIF_BYTES = 3 * 1024 * 1024;
const CHAT_IMAGE_MAX_DIMENSION = 1600;
const CHAT_IMAGE_WEBP_QUALITY = 0.8;

export async function uploadChatImage(
  client: AppSupabaseClient,
  userId: string,
  file: File,
): Promise<string> {
  if (isGifFile(file)) {
    if (file.size > MAX_CHAT_GIF_BYTES) {
      throw new Error("Les GIFs envoyés depuis votre appareil sont limités à 3 Mo.");
    }
    return uploadMediaFile(
      client,
      `chat/${userId}/${crypto.randomUUID()}.gif`,
      file,
      "image/gif",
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
