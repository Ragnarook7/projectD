import type { RemoteAudioSinkManager } from "./audioDevices";
import {
  buildPeerStates,
  computeAverageLatencyMs,
  createManagedPeer,
  disposeManagedPeer,
  handleIncomingAnswer,
  handleIncomingOffer,
  isManagedPeerDead,
  refreshManagedPeersRtt,
  replacePeerAudioTrack,
  sendOfferToPeer,
  type ManagedPeer,
} from "./peerNegotiation";
import {
  MAX_P2P_PARTICIPANTS,
  type VoicePeerState,
  type VoicePresenceMember,
  type VoiceSignalPayload,
} from "./types";
import type { VoiceActivityMonitor } from "./vadMonitor";

export interface P2PMeshCallbacks {
  sendSignal: (signal: VoiceSignalPayload) => Promise<void>;
  onPeersUpdated: () => void;
}

export class P2PMeshEngine {
  private readonly channelId: string;
  private readonly localUserId: string;
  private readonly remoteSinks: RemoteAudioSinkManager;
  private readonly vadMonitor: VoiceActivityMonitor;
  private readonly callbacks: P2PMeshCallbacks;
  private localStream: MediaStream;
  private outputDeviceId: string;
  private deafened: boolean;
  private readonly peers = new Map<string, ManagedPeer>();
  private readonly earlyIceQueues = new Map<string, RTCIceCandidateInit[]>();
  private statsIntervalId: number | null = null;
  private destroyed = false;

  constructor(params: {
    channelId: string;
    localUserId: string;
    localStream: MediaStream;
    outputDeviceId: string;
    deafened: boolean;
    remoteSinks: RemoteAudioSinkManager;
    vadMonitor: VoiceActivityMonitor;
    callbacks: P2PMeshCallbacks;
  }) {
    this.channelId = params.channelId;
    this.localUserId = params.localUserId;
    this.localStream = params.localStream;
    this.outputDeviceId = params.outputDeviceId;
    this.deafened = params.deafened;
    this.remoteSinks = params.remoteSinks;
    this.vadMonitor = params.vadMonitor;
    this.callbacks = params.callbacks;
  }

  private shouldInitiateOffer(remoteUserId: string): boolean {
    return this.localUserId < remoteUserId;
  }

  syncPeers(membersInChannel: VoicePresenceMember[]): void {
    if (this.destroyed) return;
    const remoteMembers = membersInChannel
      .filter((member) => member.userId !== this.localUserId)
      .slice(0, MAX_P2P_PARTICIPANTS - 1);
    const activeIds = new Set(remoteMembers.map((member) => member.userId));

    for (const existingUserId of Array.from(this.peers.keys())) {
      if (!activeIds.has(existingUserId)) this.removePeer(existingUserId);
    }
    for (const member of remoteMembers) {
      const existing = this.peers.get(member.userId);
      if (existing) {
        existing.member = member;
        continue;
      }
      const managed = this.registerPeer(member);
      if (this.shouldInitiateOffer(member.userId)) {
        void this.dispatchOffer(managed, false);
      }
    }
    this.updateStatsPolling();
    this.callbacks.onPeersUpdated();
  }

  private registerPeer(member: VoicePresenceMember): ManagedPeer {
    const queuedIce = this.earlyIceQueues.get(member.userId) ?? [];
    this.earlyIceQueues.delete(member.userId);
    const managed = createManagedPeer({
      member,
      localStream: this.localStream,
      queuedIce,
      onIceCandidate: (candidate) => {
        if (this.destroyed) return;
        void this.callbacks.sendSignal({
          type: "ice-candidate",
          fromUserId: this.localUserId,
          toUserId: member.userId,
          channelId: this.channelId,
          candidate,
        });
      },
      onRemoteStream: (stream) => {
        if (this.destroyed) return;
        void this.remoteSinks.attachStream(
          member.userId,
          stream,
          this.outputDeviceId,
          this.deafened,
        );
        this.vadMonitor.addRemoteStream(member.userId, stream);
      },
      onConnectionStateChange: (nextState) => {
        if (this.destroyed) return;
        if (nextState === "connected") managed.hasRetriedIce = false;
        if (nextState === "failed" && !managed.hasRetriedIce && this.shouldInitiateOffer(member.userId)) {
          managed.hasRetriedIce = true;
          void this.dispatchOffer(managed, true);
        }
        this.callbacks.onPeersUpdated();
      },
    });
    this.peers.set(member.userId, managed);
    return managed;
  }

  private async dispatchOffer(peer: ManagedPeer, iceRestart: boolean): Promise<void> {
    if (this.destroyed) return;
    try {
      await sendOfferToPeer({
        peer,
        channelId: this.channelId,
        localUserId: this.localUserId,
        iceRestart,
        sendSignal: this.callbacks.sendSignal,
      });
    } catch {
      if (!this.destroyed) {
        peer.connectionState = "failed";
        this.callbacks.onPeersUpdated();
      }
    }
  }

  async handleSignal(signal: VoiceSignalPayload): Promise<void> {
    if (this.destroyed || signal.fromUserId === this.localUserId) return;
    if (signal.type === "ice-candidate") {
      const peer = this.peers.get(signal.fromUserId);
      if (!peer || !peer.hasRemoteDescription) {
        const queue = peer ? peer.pendingIceCandidates : (this.earlyIceQueues.get(signal.fromUserId) ?? []);
        queue.push(signal.candidate);
        if (!peer) this.earlyIceQueues.set(signal.fromUserId, queue);
        return;
      }
      await peer.pc.addIceCandidate(signal.candidate).catch(() => undefined);
      return;
    }
    if (signal.type === "offer") {
      if (this.shouldInitiateOffer(signal.fromUserId)) return;
      const existing = this.peers.get(signal.fromUserId);
      if (existing && isManagedPeerDead(existing)) this.removePeer(signal.fromUserId);
      const member = existing?.member ?? {
        userId: signal.fromUserId,
        username: "Participant",
        avatarUrl: null,
        channelId: this.channelId,
        isMuted: false,
        isDeafened: false,
        joinedAt: new Date().toISOString(),
      };
      const peer = this.peers.get(signal.fromUserId) ?? this.registerPeer(member);
      try {
        await handleIncomingOffer({ peer, sdp: signal.sdp, channelId: this.channelId, localUserId: this.localUserId, sendSignal: this.callbacks.sendSignal });
      } catch {
        if (!this.destroyed) peer.connectionState = "failed";
      }
      if (!this.destroyed) { this.updateStatsPolling(); this.callbacks.onPeersUpdated(); }
      return;
    }
    if (signal.type === "answer" && this.shouldInitiateOffer(signal.fromUserId)) {
      const peer = this.peers.get(signal.fromUserId);
      if (peer) await handleIncomingAnswer(peer, signal.sdp).catch(() => undefined);
    }
  }

  async replaceLocalStream(newStream: MediaStream): Promise<void> {
    this.localStream = newStream;
    const newTrack = newStream.getAudioTracks()[0] ?? null;
    if (!newTrack) return;
    await Promise.all(
      Array.from(this.peers.values()).map((peer) => replacePeerAudioTrack(peer.pc, newTrack)),
    );
  }

  setOutputConfig(outputDeviceId: string, deafened: boolean): void {
    this.outputDeviceId = outputDeviceId;
    this.deafened = deafened;
  }

  private removePeer(userId: string): void {
    const peer = this.peers.get(userId);
    if (!peer) return;
    this.peers.delete(userId);
    this.earlyIceQueues.delete(userId);
    disposeManagedPeer(peer);
    this.remoteSinks.removeStream(userId);
    this.vadMonitor.removeRemoteStream(userId);
  }

  private updateStatsPolling(): void {
    if (this.peers.size === 0 && this.statsIntervalId !== null) {
      window.clearInterval(this.statsIntervalId);
      this.statsIntervalId = null;
    } else if (this.peers.size > 0 && this.statsIntervalId === null) {
      this.statsIntervalId = window.setInterval(() => {
        void refreshManagedPeersRtt(this.peers.values()).then((changed) => {
          if (changed && !this.destroyed) this.callbacks.onPeersUpdated();
        });
      }, 2000);
    }
  }

  getPeerStates(): VoicePeerState[] {
    return buildPeerStates(this.peers.values());
  }

  getAverageLatencyMs(): number | null {
    return computeAverageLatencyMs(this.peers.values());
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.statsIntervalId !== null) {
      window.clearInterval(this.statsIntervalId);
      this.statsIntervalId = null;
    }
    for (const userId of Array.from(this.peers.keys())) this.removePeer(userId);
    this.earlyIceQueues.clear();
  }
}
