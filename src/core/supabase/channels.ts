import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import type { AppSupabaseClient } from "./client";
import type { Channel } from "./types";

const DEFAULT_CHANNEL_NAME = "général";

export function isProtectedDefaultChannel(channel: Channel): boolean {
  return channel.type === "text" && channel.name.trim().toLowerCase() === DEFAULT_CHANNEL_NAME;
}

export function sortChannels(channels: Channel[]): Channel[] {
  return [...channels].sort((a, b) => {
    if (a.position !== b.position) {
      return a.position - b.position;
    }
    return a.created_at.localeCompare(b.created_at);
  });
}

export function pickDefaultTextChannel(channels: Channel[]): Channel | null {
  const textChannels = sortChannels(channels.filter((channel) => channel.type === "text"));
  if (textChannels.length === 0) {
    return null;
  }
  return (
    textChannels.find((channel) => isProtectedDefaultChannel(channel)) ??
    textChannels[0] ??
    null
  );
}

export function upsertChannel(channels: Channel[], incoming: Channel): Channel[] {
  const index = channels.findIndex((item) => item.id === incoming.id);
  if (index === -1) {
    return sortChannels([...channels, incoming]);
  }
  const next = [...channels];
  next[index] = incoming;
  return sortChannels(next);
}

export function removeChannelById(channels: Channel[], channelId: string): Channel[] {
  return channels.filter((item) => item.id !== channelId);
}

export async function fetchChannels(client: AppSupabaseClient): Promise<Channel[]> {
  const { data, error } = await client
    .from("channels")
    .select("*")
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }
  return sortChannels(data ?? []);
}

export async function createTextChannel(
  client: AppSupabaseClient,
  rawName: string,
  nextPosition: number,
  createdBy: string,
): Promise<Channel> {
  const trimmed = rawName.trim();
  if (trimmed.length < 1 || trimmed.length > 50) {
    throw new Error("Le nom du salon doit contenir entre 1 et 50 caractères.");
  }

  const { data, error } = await client
    .from("channels")
    .insert({
      name: trimmed,
      type: "text",
      position: nextPosition,
      created_by: createdBy,
    })
    .select("*")
    .single();

  if (error) {
    throw new Error(error.message);
  }
  return data;
}

export async function deleteTextChannel(
  client: AppSupabaseClient,
  channel: Channel,
): Promise<void> {
  if (isProtectedDefaultChannel(channel)) {
    throw new Error("Le salon #général ne peut pas être supprimé.");
  }

  const { error } = await client.from("channels").delete().eq("id", channel.id);
  if (error) {
    throw new Error(error.message);
  }
}

export interface ChannelSubscriptionCallbacks {
  onUpsert: (channel: Channel) => void;
  onDelete: (channelId: string) => void;
  onReconnect?: () => void;
}

export function subscribeToChannels(
  client: AppSupabaseClient,
  callbacks: ChannelSubscriptionCallbacks,
): () => void {
  let hasSubscribedOnce = false;
  let needsResync = false;

  const realtimeChannel = client
    .channel("projectd:public:channels")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "channels" },
      (payload: RealtimePostgresChangesPayload<Channel>) => {
        if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
          callbacks.onUpsert(payload.new);
          return;
        }
        if (payload.eventType === "DELETE" && typeof payload.old.id === "string") {
          callbacks.onDelete(payload.old.id);
        }
      },
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        if (hasSubscribedOnce && needsResync) {
          needsResync = false;
          callbacks.onReconnect?.();
        }
        hasSubscribedOnce = true;
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        needsResync = true;
      }
    });

  return () => {
    void client.removeChannel(realtimeChannel);
  };
}
