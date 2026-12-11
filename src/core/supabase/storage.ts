import type { AppSupabaseClient } from "./client";

const MEDIA_BUCKET = "media";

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
