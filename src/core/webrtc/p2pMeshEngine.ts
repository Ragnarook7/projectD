import type { RemoteAudioSinkManager } from "./audioDevices";
import { createManagedPeer, disposeManagedPeer, handleIncomingAnswer, handleIncomingOffer, isManagedPeerDead, isPeerClosed, replacePeerAudioTrack, sendOfferToPeer, type ManagedPeer } from "./peerNegotiation";
import { buildRemoteScreenShares, pruneInactiveRemoteScreenStreams } from "./peerRemoteMedia";
import { applyProfileToScreenSenders, attachLocalScreenTracks, detachLocalScreenTracks, hasUnnegotiatedLocalScreenTracks } from "./peerScreenShare";
import { buildPeerStates, computeAverageLatencyMs, refreshManagedPeersRtt } from "./peerStats";
import { StreamStatsCollector } from "./streamStats";
import { MAX_P2P_PARTICIPANTS, type ScreenShareProfile, type ScreenShareStream, type StreamDiagnosticStats, type VoicePeerState, type VoicePresenceMember, type VoiceSignalPayload } from "./types";
import type { VoiceActivityMonitor } from "./vadMonitor";

export interface P2PMeshCallbacks {
  sendSignal: (signal: VoiceSignalPayload) => Promise<void>;
  onPeersUpdated: () => void;
  onRemoteScreenStreamsUpdated: () => void;
}

export class P2PMeshEngine {
  private readonly channelId: string;
  private readonly localUserId: string;
  private readonly remoteSinks: RemoteAudioSinkManager;
  private readonly vadMonitor: VoiceActivityMonitor;
  private readonly callbacks: P2PMeshCallbacks;
  private localStream: MediaStream;
  private screenStream: MediaStream | null = null;
  private screenShareProfile: ScreenShareProfile;
  private outputDeviceId: string;
  private deafened: boolean;
  private readonly peers = new Map<string, ManagedPeer>();
  private readonly earlyIceQueues = new Map<string, RTCIceCandidateInit[]>();
  private readonly streamStats = new StreamStatsCollector();
  private statsIntervalId: number | null = null;
  private destroyed = false;

  constructor(params: {
    channelId: string; localUserId: string; localStream: MediaStream;
    screenShareProfile: ScreenShareProfile; outputDeviceId: string; deafened: boolean;
    remoteSinks: RemoteAudioSinkManager; vadMonitor: VoiceActivityMonitor; callbacks: P2PMeshCallbacks;
  }) {
    this.channelId = params.channelId;
    this.localUserId = params.localUserId;
    this.localStream = params.localStream;
    this.screenShareProfile = params.screenShareProfile;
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
    let removedAny = false;

    for (const existingUserId of Array.from(this.peers.keys())) {
      if (!activeIds.has(existingUserId)) { this.removePeer(existingUserId); removedAny = true; }
    }
    for (const member of remoteMembers) {
      const existing = this.peers.get(member.userId);
      if (existing) {
        const profileChanged = existing.member.username !== member.username || existing.member.avatarUrl !== member.avatarUrl;
        existing.member = member;
        if (profileChanged && existing.remoteScreenStreams.size > 0) this.callbacks.onRemoteScreenStreamsUpdated();
        continue;
      }
      const managed = this.registerPeer(member);
      if (this.shouldInitiateOffer(member.userId)) void this.dispatchOffer(managed, false);
    }
    this.updateStatsPolling();
    if (removedAny) this.callbacks.onRemoteScreenStreamsUpdated();
    this.callbacks.onPeersUpdated();
  }

  private registerPeer(member: VoicePresenceMember): ManagedPeer {
    const queuedIce = this.earlyIceQueues.get(member.userId) ?? [];
    this.earlyIceQueues.delete(member.userId);
    const managed = createManagedPeer({
      member, localStream: this.localStream, screenStream: this.screenStream,
      screenShareProfile: this.screenShareProfile, queuedIce,
      onIceCandidate: (candidate) => {
        if (this.destroyed) return;
        void this.callbacks.sendSignal({ type: "ice-candidate", fromUserId: this.localUserId, toUserId: member.userId, channelId: this.channelId, candidate });
      },
      onRemoteMicStream: (stream) => {
        if (this.destroyed) return;
        void this.remoteSinks.attachStream(member.userId, stream, this.outputDeviceId, this.deafened);
        this.vadMonitor.addRemoteStream(member.userId, stream);
      },
      onRemoteScreenChanged: () => { if (!this.destroyed) this.callbacks.onRemoteScreenStreamsUpdated(); },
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
    if (peer.makingOffer || peer.pc.signalingState !== "stable") { peer.pendingNegotiation = true; return; }
    try {
      const sent = await sendOfferToPeer({
        peer, channelId: this.channelId, localUserId: this.localUserId,
        iceRestart, sendSignal: this.callbacks.sendSignal,
      });
      if (!sent && !this.destroyed && !isPeerClosed(peer.pc)) peer.pendingNegotiation = true;
    } catch {
      if (!this.destroyed) { peer.connectionState = "failed"; this.callbacks.onPeersUpdated(); }
    }
  }

  private afterNegotiationSettled(peer: ManagedPeer): void {
    if (this.destroyed) return;
    applyProfileToScreenSenders(peer, this.screenShareProfile);
    if (pruneInactiveRemoteScreenStreams(peer)) this.callbacks.onRemoteScreenStreamsUpdated();
    if (!peer.makingOffer && peer.pc.signalingState === "stable" && (peer.pendingNegotiation || hasUnnegotiatedLocalScreenTracks(peer, this.screenStream))) {
      peer.pendingNegotiation = false;
      void this.dispatchOffer(peer, false);
    }
  }

  async handleSignal(signal: VoiceSignalPayload): Promise<void> {
    if (this.destroyed || signal.fromUserId === this.localUserId) return;
    if (signal.type === "ice-candidate") {
      const peer = this.peers.get(signal.fromUserId);
      if (peer?.ignoreOffer) return;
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
      const existing = this.peers.get(signal.fromUserId);
      if (existing && isManagedPeerDead(existing)) this.removePeer(signal.fromUserId);
      const member = existing?.member ?? {
        userId: signal.fromUserId, username: "Participant", avatarUrl: null,
        channelId: this.channelId, isMuted: false, isDeafened: false,
        isScreenSharing: false, joinedAt: new Date().toISOString(),
      };
      const peer = this.peers.get(signal.fromUserId) ?? this.registerPeer(member);
      const polite = !this.shouldInitiateOffer(signal.fromUserId);
      try {
        const result = await handleIncomingOffer({
          peer, sdp: signal.sdp, polite, channelId: this.channelId,
          localUserId: this.localUserId, sendSignal: this.callbacks.sendSignal,
        });
        if (result === "answered") this.afterNegotiationSettled(peer);
      } catch {
        if (!this.destroyed) peer.connectionState = "failed";
      }
      if (!this.destroyed) { this.updateStatsPolling(); this.callbacks.onPeersUpdated(); }
      return;
    }
    if (signal.type === "answer") {
      const peer = this.peers.get(signal.fromUserId);
      if (!peer) return;
      const applied = await handleIncomingAnswer(peer, signal.sdp).catch(() => false);
      if (applied) this.afterNegotiationSettled(peer);
    }
  }

  setScreenStream(stream: MediaStream | null): void {
    if (this.destroyed) return;
    this.screenStream = stream;
    if (!stream) this.streamStats.clearAll();
    for (const peer of this.peers.values()) {
      const detached = detachLocalScreenTracks(peer);
      const attached = stream ? attachLocalScreenTracks(peer, stream, this.screenShareProfile) : false;
      if (detached || attached) void this.dispatchOffer(peer, false);
    }
  }

  setScreenShareProfile(profile: ScreenShareProfile): void {
    this.screenShareProfile = profile;
    for (const peer of this.peers.values()) applyProfileToScreenSenders(peer, profile);
  }

  async getStreamStats(share: ScreenShareStream): Promise<StreamDiagnosticStats | null> {
    if (this.destroyed) return null;
    const peer = share.isLocal
      ? Array.from(this.peers.values()).find((p) => p.pc.connectionState === "connected") ?? this.peers.values().next().value
      : this.peers.get(share.userId);
    return this.streamStats.readStats({ share, pc: peer?.pc ?? null }).catch(() => null);
  }

  async replaceLocalStream(newStream: MediaStream): Promise<void> {
    this.localStream = newStream;
    const newTrack = newStream.getAudioTracks()[0] ?? null;
    if (!newTrack) return;
    await Promise.all(Array.from(this.peers.values()).map((peer) => replacePeerAudioTrack(peer, newTrack)));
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

  getRemoteScreenStreams(): ScreenShareStream[] { return buildRemoteScreenShares(this.peers.values()); }
  getPeerStates(): VoicePeerState[] { return buildPeerStates(this.peers.values()); }
  getAverageLatencyMs(): number | null { return computeAverageLatencyMs(this.peers.values()); }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.screenStream = null;
    if (this.statsIntervalId !== null) { window.clearInterval(this.statsIntervalId); this.statsIntervalId = null; }
    for (const userId of Array.from(this.peers.keys())) this.removePeer(userId);
    this.streamStats.clearAll();
    this.earlyIceQueues.clear();
  }
}
