import type { AppSupabaseClient } from "./client";

const MEDIA_BUCKET = "media";
const PUBLIC_MEDIA_PREFIX = `/storage/v1/object/public/${MEDIA_BUCKET}/`;

export async function uploadMediaFile(
  client: AppSupabaseClient,
  objectPath: string,
  fileOrBlob: Blob,
  contentType: string,
): Promise<string> {
  const { error: uploadError } = await client.storage
    .from(MEDIA_BUCKET)
    .upload(objectPath, fileOrBlob, {
      contentType,
      upsert: false,
      cacheControl: "31536000",
    });

  if (uploadError) {
    throw new Error(`Échec de l'envoi vers le stockage : ${uploadError.message}`);
  }

  const { data } = client.storage.from(MEDIA_BUCKET).getPublicUrl(objectPath);
  if (!data.publicUrl) {
    throw new Error("Impossible d'obtenir l'URL publique du fichier.");
  }

  return data.publicUrl;
}

export function extractMediaObjectPath(publicUrl: string): string | null {
  try {
    const parsed = new URL(publicUrl);
    const markerIndex = parsed.pathname.indexOf(PUBLIC_MEDIA_PREFIX);
    if (markerIndex === -1) {
      return null;
    }
    const rawPath = parsed.pathname.slice(markerIndex + PUBLIC_MEDIA_PREFIX.length);
    const decoded = decodeURIComponent(rawPath);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Supprime un fichier du bucket `media` (best-effort : n'échoue pas si le fichier est absent ou non possédé).
 */
export async function deleteMediaFileByUrl(
  client: AppSupabaseClient,
  publicUrl: string | null | undefined,
): Promise<void> {
  if (!publicUrl) {
    return;
  }
  const objectPath = extractMediaObjectPath(publicUrl);
  if (!objectPath) {
    return;
  }
  try {
    await client.storage.from(MEDIA_BUCKET).remove([objectPath]);
  } catch {
    // Suppression best-effort pour éviter de bloquer l'UX si le fichier a déjà été purgé.
  }
}
