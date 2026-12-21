import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

const VAD_THRESHOLD_STORAGE_KEY = "projectd:voice:vad-threshold";
const OUTPUT_GAIN_STORAGE_KEY = "projectd:voice:output-gain";

export const DEFAULT_VAD_THRESHOLD = 0.022;
export const DEFAULT_OUTPUT_GAIN = 1.0;
export const MIN_OUTPUT_GAIN = 0.0;
export const MAX_OUTPUT_GAIN = 2.0;

export interface NativeAudioDevice {
  id: string;
  name: string;
  isDefault: boolean;
  kind: "input" | "output";
}

export interface NativeAudioDevicesResponse {
  inputs: NativeAudioDevice[];
  outputs: NativeAudioDevice[];
}

export interface NativeAudioLevelEvent {
  rms: number;
  dbfs: number;
  isSpeaking: boolean;
  sampleRate: number;
  channels: number;
  framesEncoded: number;
  framesDecoded: number;
}

export interface SavedNativeAudioSettings {
  vadThreshold: number;
  outputGain: number;
}

export function isNativeAudioAvailable(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

export function loadNativeAudioSettings(): SavedNativeAudioSettings {
  try {
    const rawThreshold = Number(localStorage.getItem(VAD_THRESHOLD_STORAGE_KEY));
    const rawGain = Number(localStorage.getItem(OUTPUT_GAIN_STORAGE_KEY));
    const vadThreshold =
      Number.isFinite(rawThreshold) && rawThreshold >= 0.0005 && rawThreshold <= 0.5
        ? rawThreshold
        : DEFAULT_VAD_THRESHOLD;
    const outputGain =
      Number.isFinite(rawGain) && rawGain >= MIN_OUTPUT_GAIN && rawGain <= MAX_OUTPUT_GAIN
        ? rawGain
        : DEFAULT_OUTPUT_GAIN;
    return { vadThreshold, outputGain };
  } catch {
    return {
      vadThreshold: DEFAULT_VAD_THRESHOLD,
      outputGain: DEFAULT_OUTPUT_GAIN,
    };
  }
}

export function saveVadThreshold(threshold: number): void {
  try {
    localStorage.setItem(VAD_THRESHOLD_STORAGE_KEY, String(threshold));
  } catch {
    // Ignore storage restrictions
  }
}

export function saveOutputGain(gain: number): void {
  try {
    localStorage.setItem(OUTPUT_GAIN_STORAGE_KEY, String(gain));
  } catch {
    // Ignore storage restrictions
  }
}

function normalizeDeviceId(deviceId?: string | null): string | null {
  if (!deviceId || deviceId === "default") {
    return null;
  }
  return deviceId;
}

export function listNativeAudioDevices(): Promise<NativeAudioDevicesResponse> {
  return invoke<NativeAudioDevicesResponse>("audio_list_devices");
}

export async function listNativeVoiceAudioDevices(): Promise<{
  inputs: { deviceId: string; label: string; kind: "audioinput"; isDefault: boolean }[];
  outputs: { deviceId: string; label: string; kind: "audiooutput"; isDefault: boolean }[];
}> {
  const { inputs, outputs } = await listNativeAudioDevices();
  return {
    inputs: inputs.map((d) => ({ deviceId: d.id, label: d.name, kind: "audioinput", isDefault: d.isDefault })),
    outputs: outputs.map((d) => ({ deviceId: d.id, label: d.name, kind: "audiooutput", isDefault: d.isDefault })),
  };
}

export function startNativeLoopback(params: {
  inputId?: string | null;
  outputId?: string | null;
  vadThreshold: number;
  outputGain: number;
}): Promise<void> {
  return invoke<void>("audio_start_loopback", {
    inputId: normalizeDeviceId(params.inputId),
    outputId: normalizeDeviceId(params.outputId),
    vadThreshold: params.vadThreshold,
    outputGain: params.outputGain,
  });
}

export function stopNativeLoopback(): Promise<void> {
  return invoke<void>("audio_stop_loopback");
}

export function setNativeAudioState(params: {
  muted: boolean;
  deafened: boolean;
  vadThreshold: number;
  outputGain: number;
}): Promise<void> {
  return invoke<void>("audio_set_state", params);
}

export function selectNativeAudioDevices(params: {
  inputId?: string | null;
  outputId?: string | null;
}): Promise<void> {
  return invoke<void>("audio_select_devices", {
    inputId: normalizeDeviceId(params.inputId),
    outputId: normalizeDeviceId(params.outputId),
  });
}

export function listenNativeAudioLevel(
  handler: (event: NativeAudioLevelEvent) => void,
): Promise<UnlistenFn> {
  return listen<NativeAudioLevelEvent>("audio-level", (event) => {
    handler(event.payload);
  });
}
