import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteChannelMessage,
  fetchChannelMessages,
  fetchProfilesMap,
  fetchSingleProfile,
  sendChannelMessage,
  subscribeToChannelChat,
} from "../../core/supabase/chat";
import type { AppSupabaseClient } from "../../core/supabase/client";
import {
  mergeChatMessages,
  patchMessageAuthor,
  removeChatMessage,
  upsertChatMessage,
} from "../../core/supabase/messageDeduplication";
import type { ChatMessage, Message, Profile, ProfileSummary } from "../../core/supabase/types";

export function useMessagesState(
  client: AppSupabaseClient,
  profile: Profile,
  activeChannelId: string | null,
) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);

  const profilesCacheRef = useRef<Map<string, ProfileSummary>>(
    new Map([[profile.id, { id: profile.id, username: profile.username, is_admin: profile.is_admin }]]),
  );

  useEffect(() => {
    let cancelled = false;
    void fetchProfilesMap(client)
      .then((map) => {
        if (!cancelled) {
          map.forEach((summary, id) => profilesCacheRef.current.set(id, summary));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [client]);

  const hydrateRealtimeMessage = useCallback(
    (rawMessage: Message) => {
      const cachedAuthor = profilesCacheRef.current.get(rawMessage.user_id) ?? null;
      setMessages((prev) =>
        upsertChatMessage(prev, {
          ...rawMessage,
          author: cachedAuthor,
          deliveryStatus: "sent",
        }),
      );

      if (!cachedAuthor) {
        void fetchSingleProfile(client, rawMessage.user_id).then((fetchedProfile) => {
          if (!fetchedProfile) return;
          profilesCacheRef.current.set(fetchedProfile.id, fetchedProfile);
          setMessages((prev) => patchMessageAuthor(prev, fetchedProfile));
        });
      }
    },
    [client],
  );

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
        for (const msg of history) {
          if (msg.author) profilesCacheRef.current.set(msg.author.id, msg.author);
        }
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
        if (!cancelled && rawMessage.channel_id === activeChannelId) {
          hydrateRealtimeMessage(rawMessage);
        }
      },
      onMessageDelete: (deletedId) => {
        if (!cancelled) setMessages((prev) => removeChatMessage(prev, deletedId));
      },
      onProfileUpsert: (updatedProfile) => {
        profilesCacheRef.current.set(updatedProfile.id, updatedProfile);
        if (!cancelled) setMessages((prev) => patchMessageAuthor(prev, updatedProfile));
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
  }, [client, activeChannelId, hydrateRealtimeMessage]);

  async function dispatchMessage(content: string, clientNonce: string, channelId: string) {
    try {
      const persisted = await sendChannelMessage(client, {
        channelId,
        userId: profile.id,
        content,
        clientNonce,
      });
      setMessages((prev) => upsertChatMessage(prev, persisted));
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Impossible d'envoyer le message.";
      setMessages((prev) =>
        prev.map((item) =>
          item.client_nonce === clientNonce
            ? { ...item, deliveryStatus: "failed", errorMessage }
            : item,
        ),
      );
    }
  }

  function sendMessage(content: string) {
    if (!activeChannelId) {
      return;
    }

    const clientNonce = crypto.randomUUID();
    const optimistic: ChatMessage = {
      id: `optimistic-${clientNonce}`,
      channel_id: activeChannelId,
      user_id: profile.id,
      content,
      media_url: null,
      media_type: null,
      client_nonce: clientNonce,
      created_at: new Date().toISOString(),
      updated_at: null,
      author: {
        id: profile.id,
        username: profile.username,
        is_admin: profile.is_admin,
      },
      deliveryStatus: "sending",
    };

    setMessages((prev) => upsertChatMessage(prev, optimistic));
    void dispatchMessage(content, clientNonce, activeChannelId);
  }

  function retryMessage(message: ChatMessage) {
    if (!message.content || !message.client_nonce) {
      return;
    }
    const nonce = message.client_nonce;
    setMessages((prev) =>
      prev.map((item) =>
        item.client_nonce === nonce
          ? { ...item, deliveryStatus: "sending", errorMessage: undefined }
          : item,
      ),
    );
    void dispatchMessage(message.content, nonce, message.channel_id);
  }

  async function deleteMessage(message: ChatMessage) {
    if (message.deliveryStatus === "failed" && message.id.startsWith("optimistic-")) {
      setMessages((prev) => removeChatMessage(prev, message.id));
      return;
    }

    setChatError(null);
    try {
      await deleteChannelMessage(client, message.id);
      setMessages((prev) => removeChatMessage(prev, message.id));
    } catch (error) {
      setChatError(
        error instanceof Error ? error.message : "Impossible de supprimer le message.",
      );
    }
  }

  return {
    messages,
    isLoadingMessages,
    chatError,
    isRealtimeConnected,
    sendMessage,
    retryMessage,
    deleteMessage,
  };
}
