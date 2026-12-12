import { useCallback, useEffect, useRef } from "react";
import { uploadChatImage } from "../../core/media/chatMediaUpload";
import type { AppSupabaseClient } from "../../core/supabase/client";

interface PendingUploadEntry {
  file: File;
  previewUrl: string;
}

export function useChatImageQueue(
  client: AppSupabaseClient,
  userId: string,
  activeChannelId: string | null,
) {
  const pendingRef = useRef<Map<string, PendingUploadEntry>>(new Map());

  const clearAllPending = useCallback(() => {
    for (const entry of pendingRef.current.values()) {
      if (entry.previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(entry.previewUrl);
      }
    }
    pendingRef.current.clear();
  }, []);

  useEffect(() => {
    return () => {
      clearAllPending();
    };
  }, [activeChannelId, clearAllPending]);

  const registerPending = useCallback((nonce: string, file: File, previewUrl: string) => {
    pendingRef.current.set(nonce, { file, previewUrl });
  }, []);

  const getPending = useCallback((nonce: string): PendingUploadEntry | undefined => {
    return pendingRef.current.get(nonce);
  }, []);

  const discardPending = useCallback((nonce: string | null, mediaUrl?: string | null) => {
    if (nonce) {
      const entry = pendingRef.current.get(nonce);
      if (entry && entry.previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(entry.previewUrl);
      }
      pendingRef.current.delete(nonce);
    }
    if (mediaUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(mediaUrl);
    }
  }, []);

  const uploadPendingImage = useCallback(
    async (
      nonce: string,
      file: File,
      previewUrl: string,
      onUploaded: (publicUrl: string) => Promise<void>,
      onUploadError: (message: string) => void,
    ) => {
      try {
        const publicUrl = await uploadChatImage(client, userId, file);
        pendingRef.current.delete(nonce);
        if (previewUrl.startsWith("blob:")) {
          URL.revokeObjectURL(previewUrl);
        }
        await onUploaded(publicUrl);
      } catch (error) {
        onUploadError(
          error instanceof Error ? error.message : "Impossible d'envoyer l'image.",
        );
      }
    },
    [client, userId],
  );

  return {
    registerPending,
    getPending,
    discardPending,
    uploadPendingImage,
  };
}
