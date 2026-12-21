import { useEffect, useMemo, useRef, useState } from "react";
import {
  createTextChannel,
  createVoiceChannel,
  deleteChannelRecord,
  fetchChannels,
  pickDefaultTextChannel,
  removeChannelById,
  subscribeToChannels,
  upsertChannel,
} from "../../core/supabase/channels";
import type { AppSupabaseClient } from "../../core/supabase/client";
import type { Channel } from "../../core/supabase/types";

export function useChannelsState(
  client: AppSupabaseClient,
  userId: string,
  onChannelDeleted?: (channelId: string) => void,
) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [channelError, setChannelError] = useState<string | null>(null);
  const onChannelDeletedRef = useRef(onChannelDeleted);
  onChannelDeletedRef.current = onChannelDeleted;

  const textChannels = useMemo(
    () => channels.filter((channel) => channel.type === "text"),
    [channels],
  );
  const voiceChannels = useMemo(
    () => channels.filter((channel) => channel.type === "voice"),
    [channels],
  );
  const activeChannel = useMemo(
    () => textChannels.find((channel) => channel.id === activeChannelId) ?? null,
    [textChannels, activeChannelId],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadChannels() {
      try {
        const loaded = await fetchChannels(client);
        if (cancelled) {
          return;
        }
        setChannels(loaded);
        const defaultChannel = pickDefaultTextChannel(loaded);
        setActiveChannelId((current) => current ?? defaultChannel?.id ?? null);
        setChannelError(null);
      } catch (error) {
        if (!cancelled) {
          setChannelError(
            error instanceof Error ? error.message : "Impossible de charger les salons.",
          );
        }
      }
    }

    void loadChannels();

    const unsubscribe = subscribeToChannels(client, {
      onUpsert: (incomingChannel) => {
        setChannels((prev) => upsertChannel(prev, incomingChannel));
      },
      onDelete: (deletedChannelId) => {
        onChannelDeletedRef.current?.(deletedChannelId);
        setChannels((prev) => {
          const next = removeChannelById(prev, deletedChannelId);
          setActiveChannelId((current) =>
            current === deletedChannelId
              ? (pickDefaultTextChannel(next)?.id ?? null)
              : current,
          );
          return next;
        });
      },
      onReconnect: () => {
        void fetchChannels(client)
          .then((loaded) => {
            if (!cancelled) {
              setChannels(loaded);
            }
          })
          .catch(() => undefined);
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [client]);

  async function createChannel(name: string) {
    const maxPosition = textChannels.reduce(
      (max, channel) => Math.max(max, channel.position),
      -1,
    );
    const created = await createTextChannel(client, name, maxPosition + 1, userId);
    setChannels((prev) => upsertChannel(prev, created));
    setActiveChannelId(created.id);
  }

  async function createVoiceChannelByName(name: string) {
    const maxPosition = voiceChannels.reduce(
      (max, channel) => Math.max(max, channel.position),
      0,
    );
    const created = await createVoiceChannel(client, name, maxPosition + 1, userId);
    setChannels((prev) => upsertChannel(prev, created));
  }

  async function deleteChannel(channel: Channel) {
    await deleteChannelRecord(client, channel);
    onChannelDeletedRef.current?.(channel.id);
    setChannels((prev) => {
      const next = removeChannelById(prev, channel.id);
      if (activeChannelId === channel.id) {
        setActiveChannelId(pickDefaultTextChannel(next)?.id ?? null);
      }
      return next;
    });
  }

  return {
    textChannels,
    voiceChannels,
    activeChannel,
    activeChannelId,
    channelError,
    setActiveChannelId,
    createChannel,
    createVoiceChannel: createVoiceChannelByName,
    deleteChannel,
  };
}
