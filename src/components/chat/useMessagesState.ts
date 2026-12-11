import { useEffect, useRef, useState } from "react";
import { uploadChatImage } from "../../core/media/chatMediaUpload";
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
  removeChatMessage,
  upsertChatMessage,
} from "../../core/supabase/messageDeduplication";
import type { ChatMessage, MediaType, Profile } from "../../core/supabase/types";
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
  const pendingFilesRef = useRef<Map<string, File>>(new Map());

  const { upsertAuthorProfile, resolveAuthor, rememberHistoryAuthors } =
    useProfileAuthorCache(client, profile, setMessages);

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
            if (!cancelled) setMessages((prev) => mergeChatMessages(prev, latest));
          })
          .catch(() => undefined);
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [client, activeChannelId, rememberHistoryAuthors, resolveAuthor, upsertAuthorProfile]);

  function setStatusByNonce(
    clientNonce: string,
    deliveryStatus: "sending" | "failed",
    errorMessage?: string,
  ) {
    setMessages((prev) =>
      prev.map((item) =>
        item.client_nonce === clientNonce
          ? { ...item, deliveryStatus, errorMessage }
          : item,
      ),
    );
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
      setMessages((prev) => upsertChatMessage(prev, persisted));
    } catch (error) {
      setStatusByNonce(
        clientNonce,
        "failed",
        error instanceof Error ? error.message : "Impossible d'envoyer le message.",
      );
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
    const nonce = enqueueMessage(content, null, null);
    if (nonce && activeChannelId) void dispatchMessage(activeChannelId, nonce, content, null, null);
  }

  function sendGifMessage(gif: KlipyGifItem) {
    const nonce = enqueueMessage(null, gif.sendUrl, "gif");
    if (nonce && activeChannelId) void dispatchMessage(activeChannelId, nonce, null, gif.sendUrl, "gif");
  }

  async function dispatchImageUpload(
    channelId: string,
    clientNonce: string,
    file: File,
    previewUrl: string,
  ) {
    try {
      const publicUrl = await uploadChatImage(client, profile.id, file);
      pendingFilesRef.current.delete(clientNonce);
      URL.revokeObjectURL(previewUrl);
      await dispatchMessage(channelId, clientNonce, null, publicUrl, "image");
    } catch (error) {
      setStatusByNonce(
        clientNonce,
        "failed",
        error instanceof Error ? error.message : "Impossible d'envoyer l'image.",
      );
    }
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
    pendingFilesRef.current.set(nonce, file);
    void dispatchImageUpload(activeChannelId, nonce, file, previewUrl);
  }

  function retryMessage(message: ChatMessage) {
    if (!message.client_nonce) return;
    const nonce = message.client_nonce;
    setStatusByNonce(nonce, "sending");
    const pendingFile = pendingFilesRef.current.get(nonce);
    if (pendingFile && message.media_url) {
      void dispatchImageUpload(message.channel_id, nonce, pendingFile, message.media_url);
      return;
    }
    void dispatchMessage(
      message.channel_id,
      nonce,
      message.content,
      message.media_url,
      message.media_type,
    );
  }

  async function deleteMessage(message: ChatMessage) {
    if (message.deliveryStatus === "failed" && message.id.startsWith("optimistic-")) {
      if (message.client_nonce) pendingFilesRef.current.delete(message.client_nonce);
      if (message.media_url?.startsWith("blob:")) URL.revokeObjectURL(message.media_url);
      setMessages((prev) => removeChatMessage(prev, message.id));
      return;
    }

    setChatError(null);
    try {
      await deleteChannelMessage(client, message.id);
      setMessages((prev) => removeChatMessage(prev, message.id));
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
