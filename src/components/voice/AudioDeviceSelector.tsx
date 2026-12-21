import { useState } from "react";
import type { VoiceAudioDevice } from "../../core/webrtc/types";

interface AudioDeviceSelectorProps {
  inputs: VoiceAudioDevice[];
  outputs: VoiceAudioDevice[];
  selectedInputDeviceId: string;
  selectedOutputDeviceId: string;
  sinkIdSupported: boolean;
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
  onSelectInput,
  onSelectOutput,
  onRefreshDevices,
  compact = false,
}: AudioDeviceSelectorProps) {
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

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
          style={{ colorScheme: "dark" }}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
        >
          <option value="default" className="bg-zinc-900 text-zinc-100">
            Microphone par défaut du système
          </option>
          {inputs.map((device) => (
            <option
              key={device.deviceId}
              value={device.deviceId}
              className="bg-zinc-900 text-zinc-100"
            >
              {device.label}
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
        {sinkIdSupported ? (
          <select
            id={compact ? "quick-audio-output" : "settings-audio-output"}
            value={selectedOutputDeviceId}
            onChange={(event) => void handleOutputChange(event.target.value)}
            style={{ colorScheme: "dark" }}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
          >
            <option value="default" className="bg-zinc-900 text-zinc-100">
              Sortie par défaut du système
            </option>
            {outputs.map((device) => (
              <option
                key={device.deviceId}
                value={device.deviceId}
                className="bg-zinc-900 text-zinc-100"
              >
                {device.label}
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

      {deviceError !== null && (
        <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
          {deviceError}
        </p>
      )}
    </div>
  );
}
