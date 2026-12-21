import { useState } from "react";
import { isNativeAudioAvailable } from "../../core/audio/nativeAudio";
import type { VoiceAudioDevice } from "../../core/webrtc/types";
import { NativeAudioDiagnostics } from "./NativeAudioDiagnostics";
import { useNativeAudioLoopback } from "./useNativeAudioLoopback";

const SELECT_DARK_STYLE = {
  colorScheme: "dark" as const,
  backgroundColor: "#09090b",
  color: "#f4f4f5",
};

const OPTION_DARK_STYLE = {
  backgroundColor: "#18181b",
  color: "#f4f4f5",
};

interface AudioDeviceSelectorProps {
  inputs: VoiceAudioDevice[];
  outputs: VoiceAudioDevice[];
  selectedInputDeviceId: string;
  selectedOutputDeviceId: string;
  sinkIdSupported: boolean;
  isMuted?: boolean;
  isDeafened?: boolean;
  onSelectInput: (deviceId: string) => Promise<void>;
  onSelectOutput: (deviceId: string) => Promise<void>;
  onRefreshDevices: () => Promise<void>;
  compact?: boolean;
}

export function AudioDeviceSelector({
  inputs,
  outputs,
  selectedInputDeviceId,
  selectedOutputDeviceId,
  sinkIdSupported,
  isMuted = false,
  isDeafened = false,
  onSelectInput,
  onSelectOutput,
  onRefreshDevices,
  compact = false,
}: AudioDeviceSelectorProps) {
  const isNative = isNativeAudioAvailable();
  const showOutputSelect = isNative || sinkIdSupported;
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loopback = useNativeAudioLoopback({
    selectedInputDeviceId,
    selectedOutputDeviceId,
    isMuted,
    isDeafened,
  });

  async function handleInputChange(nextId: string) {
    setDeviceError(null);
    try {
      await onSelectInput(nextId);
    } catch (error) {
      setDeviceError(
        error instanceof Error
          ? error.message
          : "Impossible de changer de microphone.",
      );
    }
  }

  async function handleOutputChange(nextId: string) {
    setDeviceError(null);
    try {
      await onSelectOutput(nextId);
    } catch (error) {
      setDeviceError(
        error instanceof Error
          ? error.message
          : "Impossible de changer la sortie audio.",
      );
    }
  }

  async function handleRefresh() {
    setIsRefreshing(true);
    setDeviceError(null);
    try {
      await onRefreshDevices();
    } catch (error) {
      setDeviceError(
        error instanceof Error
          ? error.message
          : "Impossible d'actualiser la liste des périphériques audio.",
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  return (
    <div className={compact ? "space-y-2.5" : "space-y-4"}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
          Périphériques audio
        </span>
        <button
          type="button"
          disabled={isRefreshing}
          onClick={() => void handleRefresh()}
          className="cursor-pointer rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 transition hover:border-indigo-500/60 hover:text-white disabled:opacity-50"
        >
          {isRefreshing ? "..." : "Actualiser"}
        </button>
      </div>

      <div>
        <label
          htmlFor={compact ? "quick-audio-input" : "settings-audio-input"}
          className="mb-1 block text-xs font-medium text-zinc-300"
        >
          Microphone (entrée)
        </label>
        <select
          id={compact ? "quick-audio-input" : "settings-audio-input"}
          value={selectedInputDeviceId}
          onChange={(event) => void handleInputChange(event.target.value)}
          style={SELECT_DARK_STYLE}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
        >
          <option value="default" style={OPTION_DARK_STYLE} className="bg-zinc-900 text-zinc-100">
            Microphone par défaut du système
          </option>
          {inputs.map((device) => (
            <option
              key={device.deviceId}
              value={device.deviceId}
              style={OPTION_DARK_STYLE}
              className="bg-zinc-900 text-zinc-100"
            >
              {device.label}
              {device.isDefault ? " (défaut système)" : ""}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={compact ? "quick-audio-output" : "settings-audio-output"}
          className="mb-1 block text-xs font-medium text-zinc-300"
        >
          Casque / haut-parleurs (sortie)
        </label>
        {showOutputSelect ? (
          <select
            id={compact ? "quick-audio-output" : "settings-audio-output"}
            value={selectedOutputDeviceId}
            onChange={(event) => void handleOutputChange(event.target.value)}
            style={SELECT_DARK_STYLE}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
          >
            <option value="default" style={OPTION_DARK_STYLE} className="bg-zinc-900 text-zinc-100">
              Sortie par défaut du système
            </option>
            {outputs.map((device) => (
              <option
                key={device.deviceId}
                value={device.deviceId}
                style={OPTION_DARK_STYLE}
                className="bg-zinc-900 text-zinc-100"
              >
                {device.label}
                {device.isDefault ? " (défaut système)" : ""}
              </option>
            ))}
          </select>
        ) : (
          <p className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-[11px] text-zinc-400">
            Le choix de sortie audio (<code className="text-zinc-300">setSinkId</code>)
            n&apos;est pas supporté par ce moteur WebView ; la sortie système est utilisée.
          </p>
        )}
      </div>

      {isNative && (
        <NativeAudioDiagnostics
          compact={compact}
          isRunning={loopback.isRunning}
          isToggling={loopback.isToggling}
          error={loopback.error}
          level={loopback.level}
          vadThreshold={loopback.vadThreshold}
          outputGain={loopback.outputGain}
          isMuted={isMuted}
          isDeafened={isDeafened}
          onToggleLoopback={loopback.toggleLoopback}
          onChangeVadThreshold={loopback.setVadThreshold}
          onChangeOutputGain={loopback.setOutputGain}
        />
      )}

      {deviceError !== null && (
        <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
          {deviceError}
        </p>
      )}
    </div>
  );
}
