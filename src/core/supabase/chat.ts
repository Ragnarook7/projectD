import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import type { AppSupabaseClient } from "./client";
import type { ChatMessage, MediaType, Message, Profile, ProfileSummary } from "./types";

const DEFAULT_HISTORY_LIMIT = 50;

const MESSAGE_WITH_PROFILE_SELECT =
  "id, channel_id, user_id, content, media_url, media_type, client_nonce, created_at, updated_at, profiles(id, username, is_admin, avatar_url)";

type JoinedMessageRow = Message & {
  profiles: ProfileSummary | null;
};

export async function fetchProfilesMap(
  client: AppSupabaseClient,
): Promise<Map<string, ProfileSummary>> {
  const { data, error } = await client
    .from("profiles")
    .select("id, username, is_admin, avatar_url");
  if (error) {
    throw new Error(error.message);
  }

  const map = new Map<string, ProfileSummary>();
  for (const row of data ?? []) {
    map.set(row.id, row);
  }
  return map;
}

export async function fetchSingleProfile(
  client: AppSupabaseClient,
  userId: string,
): Promise<ProfileSummary | null> {
  const { data, error } = await client
    .from("profiles")
    .select("id, username, is_admin, avatar_url")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    return null;
  }
  return data;
}

function toChatMessage(row: JoinedMessageRow): ChatMessage {
  const { profiles, ...message } = row;
  return {
    ...message,
    author: profiles,
    deliveryStatus: "sent",
  };
}

export async function fetchChannelMessages(
  client: AppSupabaseClient,
  channelId: string,
  limit = DEFAULT_HISTORY_LIMIT,
): Promise<ChatMessage[]> {
  const { data, error } = await client
    .from("messages")
    .select(MESSAGE_WITH_PROFILE_SELECT)
    .eq("channel_id", channelId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map(toChatMessage).reverse();
}

export interface SendMessageParams {
  channelId: string;
  userId: string;
  content: string | null;
  clientNonce: string;
  mediaUrl?: string | null;
  mediaType?: MediaType | null;
}

export async function sendChannelMessage(
  client: AppSupabaseClient,
  params: SendMessageParams,
): Promise<ChatMessage> {
  const { data, error } = await client
    .from("messages")
    .insert({
      channel_id: params.channelId,
      user_id: params.userId,
      content: params.content,
      media_url: params.mediaUrl ?? null,
      media_type: params.mediaType ?? null,
      client_nonce: params.clientNonce,
    })
    .select(MESSAGE_WITH_PROFILE_SELECT)
    .single();

  if (!error) {
    return toChatMessage(data);
  }

  if (error.code === "23505") {
    const { data: existing, error: fetchError } = await client
      .from("messages")
      .select(MESSAGE_WITH_PROFILE_SELECT)
      .eq("client_nonce", params.clientNonce)
      .single();

    if (!fetchError && existing) {
      return toChatMessage(existing);
    }
  }

  throw new Error(error.message);
}

export async function deleteChannelMessage(
  client: AppSupabaseClient,
  messageId: string,
): Promise<void> {
  const { error } = await client.from("messages").delete().eq("id", messageId);
  if (error) {
    throw new Error(error.message);
  }
}

export interface ChatSubscriptionCallbacks {
  onMessageUpsert: (message: Message) => void;
  onMessageDelete: (messageId: string) => void;
  onProfileUpsert: (profile: ProfileSummary) => void;
  onReconnect?: () => void;
  onStatusChange?: (connected: boolean) => void;
}

export function subscribeToChannelChat(
  client: AppSupabaseClient,
  channelId: string,
  callbacks: ChatSubscriptionCallbacks,
): () => void {
  let hasSubscribedOnce = false;
  let needsResync = false;

  const realtimeChannel = client
    .channel(`projectd:chat:${channelId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: `channel_id=eq.${channelId}`,
      },
      (payload: RealtimePostgresChangesPayload<Message>) => {
        if (payload.eventType === "INSERT") {
          callbacks.onMessageUpsert(payload.new);
        }
      },
    )
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "messages",
        filter: `channel_id=eq.${channelId}`,
      },
      (payload: RealtimePostgresChangesPayload<Message>) => {
        if (payload.eventType === "UPDATE") {
          callbacks.onMessageUpsert(payload.new);
        }
      },
    )
    .on(
      "postgres_changes",
      {
        event: "DELETE",
        schema: "public",
        table: "messages",
      },
      (payload: RealtimePostgresChangesPayload<Message>) => {
        if (payload.eventType === "DELETE" && typeof payload.old.id === "string") {
          callbacks.onMessageDelete(payload.old.id);
        }
      },
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "profiles",
      },
      (payload: RealtimePostgresChangesPayload<Profile>) => {
        if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
          callbacks.onProfileUpsert({
            id: payload.new.id,
            username: payload.new.username,
            is_admin: payload.new.is_admin,
            avatar_url: payload.new.avatar_url,
          });
        }
      },
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        callbacks.onStatusChange?.(true);
        if (hasSubscribedOnce && needsResync) {
          needsResync = false;
          callbacks.onReconnect?.();
        }
        hasSubscribedOnce = true;
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        needsResync = true;
        callbacks.onStatusChange?.(false);
      }
    });

  return () => {
    void client.removeChannel(realtimeChannel);
  };
}
