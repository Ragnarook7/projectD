import type { RealtimeChannel } from "@supabase/supabase-js";
import type { AppSupabaseClient } from "../supabase/client";
import { VOICE_PRESENCE_CHANNEL, type VoicePresenceMember } from "./types";

function parsePresenceMember(raw: unknown): VoicePresenceMember | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.userId !== "string" ||
    typeof obj.username !== "string" ||
    typeof obj.channelId !== "string" ||
    typeof obj.joinedAt !== "string"
  ) {
    return null;
  }

  return {
    userId: obj.userId,
    username: obj.username,
    avatarUrl: typeof obj.avatarUrl === "string" ? obj.avatarUrl : null,
    channelId: obj.channelId,
    isMuted: Boolean(obj.isMuted),
    isDeafened: Boolean(obj.isDeafened),
    isScreenSharing: Boolean(obj.isScreenSharing),
    joinedAt: obj.joinedAt,
  };
}

function groupMembersByChannel(
  rawState: Record<string, unknown[]>,
): Map<string, VoicePresenceMember[]> {
  const dedupedByUser = new Map<string, VoicePresenceMember>();

  for (const entries of Object.values(rawState)) {
    for (const entry of entries) {
      const parsed = parsePresenceMember(entry);
      if (!parsed) {
        continue;
      }
      const existing = dedupedByUser.get(parsed.userId);
      if (!existing || parsed.joinedAt >= existing.joinedAt) {
        dedupedByUser.set(parsed.userId, parsed);
      }
    }
  }

  const byChannel = new Map<string, VoicePresenceMember[]>();
  for (const member of dedupedByUser.values()) {
    const list = byChannel.get(member.channelId) ?? [];
    list.push(member);
    byChannel.set(member.channelId, list);
  }

  for (const list of byChannel.values()) {
    list.sort((a, b) => {
      const timeCmp = a.joinedAt.localeCompare(b.joinedAt);
      return timeCmp !== 0 ? timeCmp : a.userId.localeCompare(b.userId);
    });
  }

  return byChannel;
}

export class VoicePresenceService {
  private readonly client: AppSupabaseClient;
  private readonly onChange: (byChannel: Map<string, VoicePresenceMember[]>) => void;
  private channel: RealtimeChannel | null = null;
  private isSubscribed = false;
  private activePayload: VoicePresenceMember | null = null;
  private waiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];

  constructor(
    client: AppSupabaseClient,
    localUserId: string,
    onChange: (byChannel: Map<string, VoicePresenceMember[]>) => void,
  ) {
    this.client = client;
    this.onChange = onChange;

    const channel = client.channel(VOICE_PRESENCE_CHANNEL, {
      config: {
        presence: {
          key: localUserId,
          enabled: true,
        },
      },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        if (this.channel !== channel) {
          return;
        }
        const state = channel.presenceState<Record<string, unknown>>();
        this.onChange(groupMembersByChannel(state));
      })
      .subscribe((status) => {
        if (this.channel !== channel) {
          return;
        }
        if (status === "SUBSCRIBED") {
          this.isSubscribed = true;
          const hadWaiters = this.waiters.length > 0;
          this.resolveWaiters();
          if (!hadWaiters && this.activePayload) {
            void channel.track(this.activePayload).catch(() => undefined);
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          this.isSubscribed = false;
          this.rejectWaiters(
            new Error("Connexion au canal de présence vocale impossible."),
          );
        } else if (status === "CLOSED") {
          this.isSubscribed = false;
          this.rejectWaiters(new Error("Canal de présence vocale fermé."));
        }
      });

    this.channel = channel;
  }

  private resolveWaiters(): void {
    const pending = this.waiters.splice(0);
    for (const waiter of pending) {
      waiter.resolve();
    }
  }

  private rejectWaiters(error: Error): void {
    const pending = this.waiters.splice(0);
    for (const waiter of pending) {
      waiter.reject(error);
    }
  }

  private waitUntilSubscribed(): Promise<void> {
    if (this.isSubscribed) {
      return Promise.resolve();
    }
    if (!this.channel) {
      return Promise.reject(new Error("Service de présence vocale arrêté."));
    }
    return new Promise<void>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  async track(member: VoicePresenceMember): Promise<void> {
    this.activePayload = member;
    await this.waitUntilSubscribed();
    const latest = this.activePayload;
    if (!this.channel || !latest) {
      return;
    }
    const status = await this.channel.track(latest);
    if (status !== "ok") {
      throw new Error("Impossible d'annoncer la présence dans le salon vocal.");
    }
  }

  async updateTracked(
    patch: Partial<
      Pick<
        VoicePresenceMember,
        "username" | "avatarUrl" | "isMuted" | "isDeafened" | "isScreenSharing"
      >
    >,
  ): Promise<void> {
    if (!this.activePayload) {
      return;
    }
    this.activePayload = { ...this.activePayload, ...patch };
    if (this.channel && this.isSubscribed) {
      await this.channel.track(this.activePayload).catch(() => undefined);
    }
  }

  async untrack(): Promise<void> {
    this.activePayload = null;
    if (this.channel && this.isSubscribed) {
      await this.channel.untrack().catch(() => undefined);
    }
  }

  destroy(): void {
    this.activePayload = null;
    this.isSubscribed = false;
    this.rejectWaiters(new Error("Service de présence vocale fermé."));
    const current = this.channel;
    this.channel = null;
    if (current) {
      void current.untrack().catch(() => undefined);
      void this.client.removeChannel(current);
    }
  }
}
