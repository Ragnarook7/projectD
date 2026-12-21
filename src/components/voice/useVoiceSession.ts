import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  isNativeAudioAvailable,
  listNativeVoiceAudioDevices,
  selectNativeAudioDevices,
} from "../../core/audio/nativeAudio";
import type { AppSupabaseClient } from "../../core/supabase/client";
import type { Profile } from "../../core/supabase/types";
import {
  isSinkIdSupported,
  listAudioDevices,
  loadSavedAudioDevices,
} from "../../core/webrtc/audioDevices";
import type {
  ScreenShareProfile,
  ScreenShareStream,
  StreamDiagnosticStats,
  VoiceAudioDevice,
  VoicePresenceMember,
  VoiceSessionSnapshot,
} from "../../core/webrtc/types";
import { VoiceStateMachine } from "../../core/webrtc/voiceStateMachine";

function buildInitialSnapshot(): VoiceSessionSnapshot {
  const saved = loadSavedAudioDevices();
  return {
    phase: "disconnected",
    channelId: null,
    channelName: null,
    topology: "p2p",
    isMuted: false,
    isDeafened: false,
    isScreenSharing: false,
    isStartingScreenShare: false,
    screenShareProfile: "motion",
    latencyMs: null,
    errorMessage: null,
    peers: [],
    selectedInputDeviceId: saved.inputDeviceId,
    selectedOutputDeviceId: saved.outputDeviceId,
  };
}

export function useVoiceSession(client: AppSupabaseClient, profile: Profile) {
  const machineRef = useRef<VoiceStateMachine | null>(null);
  const [snapshot, setSnapshot] = useState<VoiceSessionSnapshot>(buildInitialSnapshot);
  const [presenceByChannel, setPresenceByChannel] = useState<
    Map<string, VoicePresenceMember[]>
  >(() => new Map());
  const [speakingUserIds, setSpeakingUserIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [screenStreams, setScreenStreams] = useState<ScreenShareStream[]>([]);
  const [inputDevices, setInputDevices] = useState<VoiceAudioDevice[]>([]);
  const [outputDevices, setOutputDevices] = useState<VoiceAudioDevice[]>([]);
  const isNative = isNativeAudioAvailable();
  const sinkIdSupported = isNative ? true : isSinkIdSupported();

  const refreshDevices = useCallback(async () => {
    try {
      const { inputs, outputs } = isNative
        ? await listNativeVoiceAudioDevices()
        : await listAudioDevices();
      setInputDevices(inputs);
      setOutputDevices(outputs);
    } catch (err) {
      if (isNative) console.warn("[native-audio] list devices failed:", err);
    }
  }, [isNative]);

  useEffect(() => {
    const machine = new VoiceStateMachine({
      client,
      userId: profile.id,
      username: profile.username,
      avatarUrl: profile.avatar_url,
      callbacks: {
        onSnapshotChange: (next) => {
          setSnapshot(next);
          if (next.phase === "connected") {
            void refreshDevices();
          }
        },
        onPresenceByChannelChange: (nextMap) => {
          setPresenceByChannel(new Map(nextMap));
        },
        onSpeakingChange: (nextSpeaking) => {
          setSpeakingUserIds(new Set(nextSpeaking));
        },
        onScreenStreamsChange: (nextStreams) => {
          setScreenStreams(nextStreams);
        },
      },
    });
    machineRef.current = machine;
    setSnapshot(machine.getSnapshot());
    void refreshDevices();

    const handleBeforeUnload = () => {
      machine.destroy();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handleBeforeUnload);

    let unlistenTauriClose: (() => void) | null = null;
    let disposed = false;
    if (isTauri()) {
      void getCurrentWindow()
        .onCloseRequested(() => {
          machine.destroy();
        })
        .then((unlisten) => {
          if (disposed) {
            unlisten();
          } else {
            unlistenTauriClose = unlisten;
          }
        })
        .catch(() => undefined);
    }

    const mediaDevices = isNative ? undefined : navigator.mediaDevices;
    const handleDeviceChange = () => {
      void refreshDevices();
    };
    mediaDevices?.addEventListener?.("devicechange", handleDeviceChange);

    return () => {
      disposed = true;
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handleBeforeUnload);
      mediaDevices?.removeEventListener?.("devicechange", handleDeviceChange);
      if (unlistenTauriClose) {
        unlistenTauriClose();
      }
      machine.destroy();
      if (machineRef.current === machine) {
        machineRef.current = null;
      }
    };
  }, [client, isNative, profile.id, refreshDevices]);

  useEffect(() => {
    machineRef.current?.updateLocalProfile(profile.username, profile.avatar_url);
  }, [profile.username, profile.avatar_url]);

  const joinVoiceChannel = useCallback(async (channelId: string, channelName: string) => {
    await machineRef.current?.joinChannel(channelId, channelName);
  }, []);

  const disconnectVoice = useCallback(async () => {
    await machineRef.current?.disconnect();
  }, []);

  const toggleMute = useCallback(() => {
    machineRef.current?.toggleMute();
  }, []);

  const toggleDeafen = useCallback(() => {
    machineRef.current?.toggleDeafen();
  }, []);

  const toggleScreenShare = useCallback(async () => {
    await machineRef.current?.toggleScreenShare();
  }, []);

  const setScreenShareProfile = useCallback((profile: ScreenShareProfile) => {
    machineRef.current?.setScreenShareProfile(profile);
  }, []);

  const getStreamStats = useCallback(
    async (share: ScreenShareStream): Promise<StreamDiagnosticStats | null> => {
      if (!machineRef.current) {
        return null;
      }
      return machineRef.current.getStreamStats(share);
    },
    [],
  );

  const selectInputDevice = useCallback(async (deviceId: string) => {
    await machineRef.current?.setInputDevice(deviceId);
    if (isNative) await selectNativeAudioDevices({ inputId: deviceId, outputId: machineRef.current?.getSnapshot().selectedOutputDeviceId });
  }, [isNative]);

  const selectOutputDevice = useCallback(async (deviceId: string) => {
    await machineRef.current?.setOutputDevice(deviceId);
    if (isNative) await selectNativeAudioDevices({ inputId: machineRef.current?.getSnapshot().selectedInputDeviceId, outputId: deviceId });
  }, [isNative]);

  const handleVoiceChannelDeleted = useCallback(async (channelId: string) => {
    await machineRef.current?.handleChannelDeleted(channelId);
  }, []);

  const clearVoiceError = useCallback(() => {
    machineRef.current?.clearError();
  }, []);

  const teardownVoice = useCallback(async () => {
    await machineRef.current?.disconnect();
    machineRef.current?.destroy();
  }, []);

  return {
    snapshot,
    presenceByChannel,
    speakingUserIds,
    screenStreams,
    inputDevices,
    outputDevices,
    sinkIdSupported,
    refreshDevices,
    joinVoiceChannel,
    disconnectVoice,
    toggleMute,
    toggleDeafen,
    toggleScreenShare,
    setScreenShareProfile,
    getStreamStats,
    selectInputDevice,
    selectOutputDevice,
    handleVoiceChannelDeleted,
    clearVoiceError,
    teardownVoice,
  };
}

export type VoiceSessionController = ReturnType<typeof useVoiceSession>;
