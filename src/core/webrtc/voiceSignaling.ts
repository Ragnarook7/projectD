import type { RealtimeChannel } from "@supabase/supabase-js";
import type { AppSupabaseClient } from "../supabase/client";
import type { VoiceSignalPayload } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isIceCandidateInit(value: unknown): value is RTCIceCandidateInit {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.candidate === undefined || typeof value.candidate === "string"
  );
}

function parseSignalPayload(
  raw: unknown,
  expectedChannelId: string,
  expectedToUserId: string,
): VoiceSignalPayload | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.fromUserId !== "string" ||
    typeof raw.toUserId !== "string" ||
    typeof raw.channelId !== "string"
  ) {
    return null;
  }
  if (raw.channelId !== expectedChannelId || raw.toUserId !== expectedToUserId) {
    return null;
  }

  if (raw.type === "offer" && typeof raw.sdp === "string") {
    return {
      type: "offer",
      fromUserId: raw.fromUserId,
      toUserId: raw.toUserId,
      channelId: raw.channelId,
      sdp: raw.sdp,
    };
  }
  if (raw.type === "answer" && typeof raw.sdp === "string") {
    return {
      type: "answer",
      fromUserId: raw.fromUserId,
      toUserId: raw.toUserId,
      channelId: raw.channelId,
      sdp: raw.sdp,
    };
  }
  if (raw.type === "ice-candidate" && isIceCandidateInit(raw.candidate)) {
    return {
      type: "ice-candidate",
      fromUserId: raw.fromUserId,
      toUserId: raw.toUserId,
      channelId: raw.channelId,
      candidate: raw.candidate,
    };
  }
  return null;
}

export class VoiceSignalingChannel {
  private readonly client: AppSupabaseClient;
  private channel: RealtimeChannel | null = null;
  private readyPromise: Promise<void>;
  private rejectReady: ((error: Error) => void) | null = null;
  private destroyed = false;

  constructor(
    client: AppSupabaseClient,
    channelId: string,
    localUserId: string,
    onSignal: (signal: VoiceSignalPayload) => void,
  ) {
    this.client = client;
    const channel = client.channel(`voice-signal:${channelId}`, {
      config: {
        broadcast: {
          self: false,
        },
      },
    });
    this.channel = channel;

    const dispatch = (envelope: { payload?: unknown }) => {
      if (this.destroyed) {
        return;
      }
      const parsed = parseSignalPayload(envelope.payload, channelId, localUserId);
      if (parsed) {
        onSignal(parsed);
      }
    };

    channel
      .on("broadcast", { event: "offer" }, dispatch)
      .on("broadcast", { event: "answer" }, dispatch)
      .on("broadcast", { event: "ice-candidate" }, dispatch);

    this.readyPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      this.rejectReady = (error) => {
        if (settled) {
          return;
        }
        settled = true;
        this.rejectReady = null;
        reject(error);
      };
      channel.subscribe((status) => {
        if (settled || this.destroyed) {
          return;
        }
        if (status === "SUBSCRIBED") {
          settled = true;
          this.rejectReady = null;
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          this.rejectReady?.(
            new Error("Impossible de rejoindre le canal de signalisation WebRTC."),
          );
        } else if (status === "CLOSED") {
          this.rejectReady?.(new Error("Canal de signalisation WebRTC fermé."));
        }
      });
    });
  }

  waitUntilReady(): Promise<void> {
    return this.readyPromise;
  }

  async sendSignal(signal: VoiceSignalPayload): Promise<void> {
    if (this.destroyed || !this.channel) {
      return;
    }
    await this.channel.send({
      type: "broadcast",
      event: signal.type,
      payload: signal,
    });
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.rejectReady?.(new Error("Canal de signalisation WebRTC annulé."));
    const current = this.channel;
    this.channel = null;
    if (current) {
      void this.client.removeChannel(current);
    }
  }
}
