import type { AppSupabaseClient } from "../supabase/client";
import {
  captureMicrophoneStream,
  formatMicrophoneError,
  type RemoteAudioSinkManager,
} from "./audioDevices";
import { P2PMeshEngine } from "./p2pMeshEngine";
import { detachAndStopScreenStream, stopTracks } from "./screenCapture";
import type { ScreenShareProfile } from "./types";
import type { VoiceActivityMonitor } from "./vadMonitor";
import type { VoicePresenceService } from "./voicePresence";
import { VoiceSignalingChannel } from "./voiceSignaling";

export interface VoiceActiveResources {
  localStream: MediaStream | null;
  screenStream: MediaStream | null;
  screenEndedHandler: (() => void) | null;
  signaling: VoiceSignalingChannel | null;
  meshEngine: P2PMeshEngine | null;
}

export function stopMediaStreamTracks(stream: MediaStream | null): void {
  stopTracks(stream);
}

export function setMediaStreamAudioEnabled(
  stream: MediaStream | null,
  enabled: boolean,
): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getAudioTracks()) {
    track.enabled = enabled;
  }
}

export function disposeVoiceResources(
  resources: VoiceActiveResources,
  remoteSinks: RemoteAudioSinkManager,
  vadMonitor: VoiceActivityMonitor,
  preserveAudioContext = false,
): void {
  if (resources.meshEngine) {
    resources.meshEngine.destroy();
    resources.meshEngine = null;
  }
  if (resources.signaling) {
    resources.signaling.destroy();
    resources.signaling = null;
  }
  remoteSinks.clearAll();
  if (preserveAudioContext) {
    vadMonitor.clearSources();
  } else {
    vadMonitor.clearAll();
  }
  if (resources.localStream) {
    stopMediaStreamTracks(resources.localStream);
    resources.localStream = null;
  }
  if (resources.screenStream) {
    detachAndStopScreenStream(resources.screenStream, resources.screenEndedHandler);
    resources.screenStream = null;
    resources.screenEndedHandler = null;
  }
}

export async function teardownVoiceSession(
  resources: VoiceActiveResources,
  remoteSinks: RemoteAudioSinkManager,
  vadMonitor: VoiceActivityMonitor,
  presenceService: VoicePresenceService,
  preserveAudioContext = false,
): Promise<void> {
  disposeVoiceResources(resources, remoteSinks, vadMonitor, preserveAudioContext);
  await presenceService.untrack();
}

export async function startVoiceSignalingAndMesh(params: {
  client: AppSupabaseClient;
  channelId: string;
  localUserId: string;
  localUsername: string;
  localAvatarUrl: string | null;
  localStream: MediaStream;
  screenShareProfile: ScreenShareProfile;
  outputDeviceId: string;
  isMuted: boolean;
  isDeafened: boolean;
  resources: VoiceActiveResources;
  remoteSinks: RemoteAudioSinkManager;
  vadMonitor: VoiceActivityMonitor;
  presenceService: VoicePresenceService;
  isCurrentGeneration: () => boolean;
  onPeersUpdated: () => void;
  onRemoteScreenStreamsUpdated: () => void;
}): Promise<void> {
  const { resources } = params;
  const signaling = new VoiceSignalingChannel(
    params.client,
    params.channelId,
    params.localUserId,
    (signal) => {
      if (params.isCurrentGeneration() && resources.meshEngine) {
        void resources.meshEngine.handleSignal(signal);
      }
    },
  );
  resources.signaling = signaling;

  resources.meshEngine = new P2PMeshEngine({
    channelId: params.channelId,
    localUserId: params.localUserId,
    localStream: params.localStream,
    screenShareProfile: params.screenShareProfile,
    outputDeviceId: params.outputDeviceId,
    deafened: params.isDeafened,
    remoteSinks: params.remoteSinks,
    vadMonitor: params.vadMonitor,
    callbacks: {
      sendSignal: (signal) => signaling.sendSignal(signal),
      onPeersUpdated: () => {
        if (params.isCurrentGeneration()) {
          params.onPeersUpdated();
        }
      },
      onRemoteScreenStreamsUpdated: () => {
        if (params.isCurrentGeneration()) {
          params.onRemoteScreenStreamsUpdated();
        }
      },
    },
  });

  await signaling.waitUntilReady();
  if (!params.isCurrentGeneration()) {
    return;
  }

  await params.presenceService.track({
    userId: params.localUserId,
    username: params.localUsername,
    avatarUrl: params.localAvatarUrl,
    channelId: params.channelId,
    isMuted: params.isMuted,
    isDeafened: params.isDeafened,
    isScreenSharing: false,
    joinedAt: new Date().toISOString(),
  });
}

export async function acquireAndStartVoiceSession(params: {
  client: AppSupabaseClient;
  channelId: string;
  localUserId: string;
  localUsername: string;
  localAvatarUrl: string | null;
  inputDeviceId: string;
  screenShareProfile: ScreenShareProfile;
  outputDeviceId: string;
  isMuted: boolean;
  isDeafened: boolean;
  resources: VoiceActiveResources;
  remoteSinks: RemoteAudioSinkManager;
  vadMonitor: VoiceActivityMonitor;
  presenceService: VoicePresenceService;
  isCurrentGeneration: () => boolean;
  onAcquiringDone: () => void;
  onPeersUpdated: () => void;
  onRemoteScreenStreamsUpdated: () => void;
}): Promise<{ ok: true } | { ok: false; cancelled: boolean; errorMessage: string }> {
  let stream: MediaStream;
  try {
    stream = await captureMicrophoneStream(params.inputDeviceId);
  } catch (error) {
    if (!params.isCurrentGeneration()) return { ok: false, cancelled: true, errorMessage: "" };
    return { ok: false, cancelled: false, errorMessage: formatMicrophoneError(error) };
  }
  if (!params.isCurrentGeneration()) {
    stopMediaStreamTracks(stream);
    return { ok: false, cancelled: true, errorMessage: "" };
  }

  params.resources.localStream = stream;
  setMediaStreamAudioEnabled(stream, !params.isMuted);
  params.vadMonitor.setLocalStream(params.localUserId, stream, params.isMuted);
  params.onAcquiringDone();

  try {
    await startVoiceSignalingAndMesh({
      ...params,
      localStream: stream,
    });
  } catch (error) {
    if (!params.isCurrentGeneration()) return { ok: false, cancelled: true, errorMessage: "" };
    await teardownVoiceSession(
      params.resources,
      params.remoteSinks,
      params.vadMonitor,
      params.presenceService,
    );
    return {
      ok: false,
      cancelled: false,
      errorMessage: error instanceof Error ? error.message : "Connexion vocale impossible.",
    };
  }

  if (!params.isCurrentGeneration()) {
    return { ok: false, cancelled: true, errorMessage: "" };
  }
  return { ok: true };
}

export async function swapActiveInputDevice(params: {
  deviceId: string;
  localUserId: string;
  isMuted: boolean;
  resources: VoiceActiveResources;
  vadMonitor: VoiceActivityMonitor;
  isStillValid: () => boolean;
}): Promise<void> {
  const nextStream = await captureMicrophoneStream(params.deviceId);
  if (!params.isStillValid()) {
    stopMediaStreamTracks(nextStream);
    return;
  }
  const oldStream = params.resources.localStream;
  params.resources.localStream = nextStream;
  setMediaStreamAudioEnabled(nextStream, !params.isMuted);
  params.vadMonitor.setLocalStream(params.localUserId, nextStream, params.isMuted);
  await params.resources.meshEngine?.replaceLocalStream(nextStream);
  stopMediaStreamTracks(oldStream);
}
