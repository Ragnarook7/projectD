import type { AppSupabaseClient } from "../supabase/client";
import { RemoteAudioSinkManager, loadSavedAudioDevices, saveInputDeviceId, saveOutputDeviceId } from "./audioDevices";
import {
  MAX_P2P_PARTICIPANTS, type ScreenShareProfile, type ScreenShareStream, type StreamDiagnosticStats,
  type VoiceConnectionPhase, type VoiceMachineCallbacks, type VoicePresenceMember, type VoiceSessionSnapshot,
} from "./types";
import { VoiceActivityMonitor } from "./vadMonitor";
import { VoicePresenceService } from "./voicePresence";
import { acquireAndAttachScreenShare, applyScreenProfileLive, buildAllScreenStreams, stopLocalScreenShare } from "./voiceScreenShare";
import { acquireAndStartVoiceSession, disposeVoiceResources, setMediaStreamAudioEnabled, swapActiveInputDevice, teardownVoiceSession, type VoiceActiveResources } from "./voiceSessionResources";

export class VoiceStateMachine {
  private readonly client: AppSupabaseClient;
  private localUserId: string;
  private localUsername: string;
  private localAvatarUrl: string | null;
  private readonly callbacks: VoiceMachineCallbacks;
  private readonly presenceService: VoicePresenceService;
  private readonly remoteSinks = new RemoteAudioSinkManager();
  private readonly vadMonitor: VoiceActivityMonitor;
  private readonly resources: VoiceActiveResources = {
    localStream: null, screenStream: null, screenEndedHandler: null, signaling: null, meshEngine: null,
  };

  private phase: VoiceConnectionPhase = "disconnected";
  private channelId: string | null = null;
  private channelName: string | null = null;
  private selfMuted = false;
  private deafened = false;
  private isStartingScreenShare = false;
  private screenShareProfile: ScreenShareProfile = "motion";
  private errorMessage: string | null = null;
  private selectedInputDeviceId: string;
  private selectedOutputDeviceId: string;
  private presenceByChannel = new Map<string, VoicePresenceMember[]>();
  private generation = 0;

  constructor(params: { client: AppSupabaseClient; userId: string; username: string; avatarUrl: string | null; callbacks: VoiceMachineCallbacks }) {
    this.client = params.client;
    this.localUserId = params.userId;
    this.localUsername = params.username;
    this.localAvatarUrl = params.avatarUrl;
    this.callbacks = params.callbacks;

    const saved = loadSavedAudioDevices();
    this.selectedInputDeviceId = saved.inputDeviceId;
    this.selectedOutputDeviceId = saved.outputDeviceId;
    this.vadMonitor = new VoiceActivityMonitor((s) => this.callbacks.onSpeakingChange(s));
    this.presenceService = new VoicePresenceService(params.client, params.userId, (map) => {
      this.presenceByChannel = map;
      this.callbacks.onPresenceByChannelChange(map);
      this.syncMeshIfConnected();
    });
  }

  getSnapshot(): VoiceSessionSnapshot {
    return {
      phase: this.phase, channelId: this.channelId, channelName: this.channelName, topology: "p2p",
      isMuted: this.effectiveMuted(), isDeafened: this.deafened,
      isScreenSharing: this.resources.screenStream !== null, isStartingScreenShare: this.isStartingScreenShare,
      screenShareProfile: this.screenShareProfile, latencyMs: this.resources.meshEngine?.getAverageLatencyMs() ?? null, errorMessage: this.errorMessage,
      peers: this.resources.meshEngine?.getPeerStates() ?? [],
      selectedInputDeviceId: this.selectedInputDeviceId, selectedOutputDeviceId: this.selectedOutputDeviceId,
    };
  }

  private emitSnapshot(): void { this.callbacks.onSnapshotChange(this.getSnapshot()); }

  private emitScreenStreams(): void {
    this.callbacks.onScreenStreamsChange(buildAllScreenStreams({
      localUserId: this.localUserId, localUsername: this.localUsername,
      localAvatarUrl: this.localAvatarUrl, resources: this.resources,
    }));
  }

  private effectiveMuted(): boolean { return this.selfMuted || this.deafened; }

  private syncMeshIfConnected(): void {
    if (this.phase !== "connected" || !this.channelId || !this.resources.meshEngine) return;
    this.resources.meshEngine.syncPeers(this.presenceByChannel.get(this.channelId) ?? []);
    this.emitSnapshot();
  }

  async joinChannel(channelId: string, channelName: string): Promise<void> {
    if (this.channelId === channelId && this.phase !== "disconnected" && this.phase !== "error") return;
    const others = (this.presenceByChannel.get(channelId) ?? []).filter((m) => m.userId !== this.localUserId);
    if (others.length >= MAX_P2P_PARTICIPANTS) {
      this.failJoin(channelId, channelName, "Ce salon vocal est complet (maximum 3 participants en P2P).");
      return;
    }

    // Débloque AudioContext immédiatement dans le geste utilisateur (clic salon vocal)
    this.vadMonitor.resumeAudioContext();
    const myGen = ++this.generation;
    this.isStartingScreenShare = false;
    await teardownVoiceSession(this.resources, this.remoteSinks, this.vadMonitor, this.presenceService, true);
    this.emitScreenStreams();
    if (myGen !== this.generation) return;
    this.phase = "acquiring_media"; this.channelId = channelId; this.channelName = channelName; this.errorMessage = null;
    this.emitSnapshot();

    const outcome = await acquireAndStartVoiceSession({
      client: this.client, channelId, localUserId: this.localUserId, localUsername: this.localUsername,
      localAvatarUrl: this.localAvatarUrl, inputDeviceId: this.selectedInputDeviceId, outputDeviceId: this.selectedOutputDeviceId,
      screenShareProfile: this.screenShareProfile, isMuted: this.effectiveMuted(), isDeafened: this.deafened, resources: this.resources,
      remoteSinks: this.remoteSinks, vadMonitor: this.vadMonitor, presenceService: this.presenceService,
      isCurrentGeneration: () => myGen === this.generation,
      onAcquiringDone: () => { this.phase = "connecting"; this.emitSnapshot(); },
      onPeersUpdated: () => this.emitSnapshot(),
      onRemoteScreenStreamsUpdated: () => this.emitScreenStreams(),
    });

    if (!outcome.ok) { if (!outcome.cancelled) this.failJoin(channelId, channelName, outcome.errorMessage); return; }
    this.phase = "connected";
    this.syncMeshIfConnected();
    this.emitScreenStreams();
    this.emitSnapshot();
  }

  private failJoin(channelId: string, channelName: string, message: string): void {
    this.errorMessage = message;
    if (this.phase === "disconnected" || this.channelId === channelId) {
      this.phase = "error"; this.channelId = channelId; this.channelName = channelName;
    }
    this.emitSnapshot();
  }

  clearError(): void { if (this.errorMessage !== null) { this.errorMessage = null; this.emitSnapshot(); } }

  async disconnect(): Promise<void> {
    const myGen = ++this.generation;
    this.isStartingScreenShare = false;
    await teardownVoiceSession(this.resources, this.remoteSinks, this.vadMonitor, this.presenceService);
    this.emitScreenStreams();
    if (myGen !== this.generation) return;
    this.phase = "disconnected"; this.channelId = null; this.channelName = null; this.errorMessage = null;
    this.emitSnapshot();
  }

  toggleScreenShare(): Promise<void> {
    if (this.resources.screenStream) { this.stopScreenShare(); return Promise.resolve(); }
    return this.startScreenShare();
  }

  private async startScreenShare(): Promise<void> {
    if (this.phase !== "connected" || this.resources.screenStream || this.isStartingScreenShare) return;
    const myGen = this.generation;
    this.isStartingScreenShare = true;
    this.errorMessage = null;
    this.emitSnapshot();
    const outcome = await acquireAndAttachScreenShare({
      profile: this.screenShareProfile, resources: this.resources, presenceService: this.presenceService,
      isStillActive: () => myGen === this.generation && this.phase === "connected",
      onTrackEnded: (endedStream) => { if (this.resources.screenStream === endedStream) this.stopScreenShare(); },
    });
    if (myGen !== this.generation) return;
    this.isStartingScreenShare = false;
    if (!outcome.ok && !outcome.cancelled) this.errorMessage = outcome.errorMessage;
    if (outcome.ok) this.emitScreenStreams();
    this.emitSnapshot();
  }

  setScreenShareProfile(profile: ScreenShareProfile): void {
    if (this.screenShareProfile === profile) return;
    this.screenShareProfile = profile;
    applyScreenProfileLive(this.resources, profile);
    this.emitSnapshot();
  }

  getStreamStats(share: ScreenShareStream): Promise<StreamDiagnosticStats | null> {
    return this.resources.meshEngine?.getStreamStats(share) ?? Promise.resolve(null);
  }

  stopScreenShare(): void {
    if (stopLocalScreenShare({ resources: this.resources, presenceService: this.presenceService })) {
      this.emitScreenStreams(); this.emitSnapshot();
    }
  }

  toggleMute(): void {
    if (this.deafened) {
      this.deafened = false; this.selfMuted = false; this.remoteSinks.setDeafened(false);
      this.resources.meshEngine?.setOutputConfig(this.selectedOutputDeviceId, false);
    } else { this.selfMuted = !this.selfMuted; }
    this.syncAudioFlags();
  }

  toggleDeafen(): void {
    this.deafened = !this.deafened;
    this.remoteSinks.setDeafened(this.deafened);
    this.resources.meshEngine?.setOutputConfig(this.selectedOutputDeviceId, this.deafened);
    this.syncAudioFlags();
  }

  private syncAudioFlags(): void {
    const muted = this.effectiveMuted();
    setMediaStreamAudioEnabled(this.resources.localStream, !muted);
    this.vadMonitor.setLocalMuted(muted);
    void this.presenceService.updateTracked({ isMuted: muted, isDeafened: this.deafened });
    this.emitSnapshot();
  }

  async setInputDevice(deviceId: string): Promise<void> {
    const previous = this.selectedInputDeviceId;
    const normalized = deviceId || "default";
    this.selectedInputDeviceId = normalized;
    saveInputDeviceId(normalized);
    this.emitSnapshot();
    const canSwap = this.phase === "connecting" || this.phase === "connected";
    if (!this.resources.localStream || !canSwap) return;
    const myGen = this.generation;
    try {
      await swapActiveInputDevice({
        deviceId: normalized, localUserId: this.localUserId, isMuted: this.effectiveMuted(),
        resources: this.resources, vadMonitor: this.vadMonitor,
        isStillValid: () => myGen === this.generation && (this.phase === "connecting" || this.phase === "connected"),
      });
    } catch (error) {
      if (myGen === this.generation) { this.selectedInputDeviceId = previous; saveInputDeviceId(previous); this.emitSnapshot(); }
      throw error;
    }
  }

  async setOutputDevice(deviceId: string): Promise<void> {
    const normalized = deviceId || "default";
    this.selectedOutputDeviceId = normalized;
    saveOutputDeviceId(normalized);
    this.resources.meshEngine?.setOutputConfig(normalized, this.deafened);
    await this.remoteSinks.setOutputDevice(normalized);
    this.emitSnapshot();
  }

  updateLocalProfile(username: string, avatarUrl: string | null): void {
    this.localUsername = username; this.localAvatarUrl = avatarUrl;
    void this.presenceService.updateTracked({ username, avatarUrl });
    if (this.resources.screenStream) this.emitScreenStreams();
  }

  async handleChannelDeleted(deletedChannelId: string): Promise<void> {
    if (this.channelId === deletedChannelId && this.phase !== "disconnected") await this.disconnect();
  }

  destroy(): void {
    this.generation += 1; this.isStartingScreenShare = false;
    disposeVoiceResources(this.resources, this.remoteSinks, this.vadMonitor);
    this.emitScreenStreams();
    this.presenceService.destroy();
  }
}
