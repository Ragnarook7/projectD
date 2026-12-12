import { useEffect, useRef, useState } from "react";
import type { KlipyGifItem } from "../../core/media/klipy";
import {
  deleteChannelMessage,
  fetchChannelMessages,
  sendChannelMessage,
  subscribeToChannelChat,
} from "../../core/supabase/chat";
import type { AppSupabaseClient } from "../../core/supabase/client";
import {
  createOptimisticMessage,
  mergeChatMessages,
  patchMessageByNonce,
  removeChatMessage,
  upsertChatMessage,
} from "../../core/supabase/messageDeduplication";
import { deleteMediaFileByUrl } from "../../core/supabase/storage";
import type { ChatMessage, MediaType, Profile } from "../../core/supabase/types";
import { useChatImageQueue } from "./useChatImageQueue";
import { useProfileAuthorCache } from "./useProfileAuthorCache";

export function useMessagesState(
  client: AppSupabaseClient,
  profile: Profile,
  activeChannelId: string | null,
) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
  const activeChannelIdRef = useRef<string | null>(activeChannelId);
  activeChannelIdRef.current = activeChannelId;

  const { upsertAuthorProfile, resolveAuthor, rememberHistoryAuthors } =
    useProfileAuthorCache(client, profile, setMessages);
  const { registerPending, getPending, discardPending, uploadPendingImage } =
    useChatImageQueue(client, profile.id, activeChannelId);

  useEffect(() => {
    if (!activeChannelId) {
      setMessages([]);
      setIsLoadingMessages(false);
      return;
    }

    let cancelled = false;
    setMessages([]);
    setIsLoadingMessages(true);
    setChatError(null);
    setIsRealtimeConnected(false);

    void fetchChannelMessages(client, activeChannelId)
      .then((history) => {
        if (cancelled) return;
        rememberHistoryAuthors(history);
        setMessages((prev) => mergeChatMessages(prev, history));
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setChatError(
            error instanceof Error
              ? error.message
              : "Impossible de charger l'historique des messages.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMessages(false);
      });

    const unsubscribe = subscribeToChannelChat(client, activeChannelId, {
      onMessageUpsert: (rawMessage) => {
        if (cancelled || rawMessage.channel_id !== activeChannelId) return;
        const author = resolveAuthor(rawMessage.user_id);
        setMessages((prev) =>
          upsertChatMessage(prev, { ...rawMessage, author, deliveryStatus: "sent" }),
        );
      },
      onMessageDelete: (deletedId) => {
        if (!cancelled) setMessages((prev) => removeChatMessage(prev, deletedId));
      },
      onProfileUpsert: (updatedProfile) => {
        if (!cancelled) upsertAuthorProfile(updatedProfile);
      },
      onStatusChange: (connected) => {
        if (!cancelled) setIsRealtimeConnected(connected);
      },
      onReconnect: () => {
        void fetchChannelMessages(client, activeChannelId)
          .then((latest) => {
            if (cancelled) return;
            rememberHistoryAuthors(latest);
            setMessages((prev) => mergeChatMessages(prev, latest));
          })
          .catch(() => undefined);
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [client, activeChannelId, rememberHistoryAuthors, resolveAuthor, upsertAuthorProfile]);

  function patchOptimistic(
    channelId: string,
    clientNonce: string,
    patch: Partial<Pick<ChatMessage, "deliveryStatus" | "errorMessage" | "media_url">>,
  ) {
    if (activeChannelIdRef.current !== channelId) return;
    setMessages((prev) => patchMessageByNonce(prev, clientNonce, patch));
  }

  async function dispatchMessage(
    channelId: string,
    clientNonce: string,
    content: string | null,
    mediaUrl: string | null,
    mediaType: MediaType | null,
  ) {
    try {
      const persisted = await sendChannelMessage(client, {
        channelId,
        userId: profile.id,
        content,
        mediaUrl,
        mediaType,
        clientNonce,
      });
      if (activeChannelIdRef.current === channelId) {
        setMessages((prev) => upsertChatMessage(prev, persisted));
      }
    } catch (error) {
      patchOptimistic(channelId, clientNonce, {
        deliveryStatus: "failed",
        errorMessage: error instanceof Error ? error.message : "Impossible d'envoyer le message.",
      });
    }
  }

  function enqueueMessage(
    content: string | null,
    mediaUrl: string | null,
    mediaType: MediaType | null,
    clientNonce = crypto.randomUUID(),
  ): string | null {
    if (!activeChannelId) return null;
    const optimistic = createOptimisticMessage({
      channelId: activeChannelId,
      profile,
      clientNonce,
      content,
      mediaUrl,
      mediaType,
    });
    setMessages((prev) => upsertChatMessage(prev, optimistic));
    return clientNonce;
  }

  function sendTextMessage(content: string) {
    const channelId = activeChannelId;
    const nonce = enqueueMessage(content, null, null);
    if (nonce && channelId) void dispatchMessage(channelId, nonce, content, null, null);
  }

  function sendGifMessage(gif: KlipyGifItem) {
    const channelId = activeChannelId;
    const nonce = enqueueMessage(null, gif.sendUrl, "gif");
    if (nonce && channelId) void dispatchMessage(channelId, nonce, null, gif.sendUrl, "gif");
  }

  function runImageUpload(channelId: string, nonce: string, file: File, previewUrl: string) {
    void uploadPendingImage(
      nonce,
      file,
      previewUrl,
      async (publicUrl) => {
        patchOptimistic(channelId, nonce, { media_url: publicUrl });
        await dispatchMessage(channelId, nonce, null, publicUrl, "image");
      },
      (errorMessage) =>
        patchOptimistic(channelId, nonce, { deliveryStatus: "failed", errorMessage }),
    );
  }

  function sendImageMessage(file: File) {
    if (!activeChannelId) return;
    setChatError(null);
    const previewUrl = URL.createObjectURL(file);
    const nonce = enqueueMessage(null, previewUrl, "image");
    if (!nonce) {
      URL.revokeObjectURL(previewUrl);
      return;
    }
    registerPending(nonce, file, previewUrl);
    runImageUpload(activeChannelId, nonce, file, previewUrl);
  }

  function retryMessage(message: ChatMessage) {
    if (!message.client_nonce) return;
    const nonce = message.client_nonce;
    patchOptimistic(message.channel_id, nonce, { deliveryStatus: "sending", errorMessage: undefined });
    const pending = getPending(nonce);
    if (pending) {
      runImageUpload(message.channel_id, nonce, pending.file, pending.previewUrl);
      return;
    }
    void dispatchMessage(message.channel_id, nonce, message.content, message.media_url, message.media_type);
  }

  async function deleteMessage(message: ChatMessage) {
    if (message.deliveryStatus === "failed" && message.id.startsWith("optimistic-")) {
      discardPending(message.client_nonce, message.media_url);
      setMessages((prev) => removeChatMessage(prev, message.id));
      return;
    }

    setChatError(null);
    try {
      await deleteChannelMessage(client, message.id);
      setMessages((prev) => removeChatMessage(prev, message.id));
      if (message.media_type === "image" && message.user_id === profile.id) {
        void deleteMediaFileByUrl(client, message.media_url);
      }
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "Impossible de supprimer le message.");
    }
  }

  return {
    messages,
    isLoadingMessages,
    chatError,
    isRealtimeConnected,
    sendTextMessage,
    sendGifMessage,
    sendImageMessage,
    retryMessage,
    deleteMessage,
  };
}
