import { useCallback, useEffect, useRef, useState } from "react";
import {
  isNativeAudioAvailable,
  listenNativeAudioLevel,
  loadNativeAudioSettings,
  saveOutputGain,
  saveVadThreshold,
  setNativeAudioState,
  startNativeLoopback,
  stopNativeLoopback,
  type NativeAudioLevelEvent,
} from "../../core/audio/nativeAudio";

interface UseNativeAudioLoopbackParams {
  selectedInputDeviceId: string;
  selectedOutputDeviceId: string;
  isMuted: boolean;
  isDeafened: boolean;
}

export function useNativeAudioLoopback({
  selectedInputDeviceId,
  selectedOutputDeviceId,
  isMuted,
  isDeafened,
}: UseNativeAudioLoopbackParams) {
  const isAvailable = isNativeAudioAvailable();
  const initialSettings = useRef(loadNativeAudioSettings());

  const [isRunning, setIsRunning] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<NativeAudioLevelEvent | null>(null);
  const [vadThreshold, setVadThresholdState] = useState<number>(
    initialSettings.current.vadThreshold,
  );
  const [outputGain, setOutputGainState] = useState<number>(
    initialSettings.current.outputGain,
  );

  const isRunningRef = useRef(false);
  isRunningRef.current = isRunning;

  useEffect(() => {
    if (!isAvailable) {
      return;
    }

    let disposed = false;
    let unlisten: (() => void) | null = null;

    void listenNativeAudioLevel((payload) => {
      if (!disposed) {
        setLevel(payload);
      }
    })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (unlisten) {
        unlisten();
      }
      if (isRunningRef.current) {
        void stopNativeLoopback().catch(() => undefined);
      }
    };
  }, [isAvailable]);

  useEffect(() => {
    if (!isAvailable) {
      return;
    }
    void setNativeAudioState({
      muted: isMuted,
      deafened: isDeafened,
      vadThreshold,
      outputGain,
    }).catch(() => undefined);
  }, [isAvailable, isMuted, isDeafened, vadThreshold, outputGain]);

  const setVadThreshold = useCallback((next: number) => {
    const clamped = Math.min(0.25, Math.max(0.002, next));
    setVadThresholdState(clamped);
    saveVadThreshold(clamped);
  }, []);

  const setOutputGain = useCallback((next: number) => {
    const clamped = Math.min(2.0, Math.max(0.0, next));
    setOutputGainState(clamped);
    saveOutputGain(clamped);
  }, []);

  const toggleLoopback = useCallback(async () => {
    if (!isAvailable || isToggling) {
      return;
    }
    setIsToggling(true);
    setError(null);
    try {
      if (isRunningRef.current) {
        await stopNativeLoopback();
        setIsRunning(false);
        setLevel(null);
      } else {
        await startNativeLoopback({
          inputId: selectedInputDeviceId,
          outputId: selectedOutputDeviceId,
          vadThreshold,
          outputGain,
        });
        await setNativeAudioState({
          muted: isMuted,
          deafened: isDeafened,
          vadThreshold,
          outputGain,
        });
        setIsRunning(true);
      }
    } catch (err) {
      setIsRunning(false);
      setError(
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Impossible de démarrer le test micro natif.",
      );
    } finally {
      setIsToggling(false);
    }
  }, [
    isAvailable,
    isToggling,
    selectedInputDeviceId,
    selectedOutputDeviceId,
    vadThreshold,
    outputGain,
    isMuted,
    isDeafened,
  ]);

  return {
    isAvailable,
    isRunning,
    isToggling,
    error,
    level,
    vadThreshold,
    outputGain,
    setVadThreshold,
    setOutputGain,
    toggleLoopback,
  };
}
