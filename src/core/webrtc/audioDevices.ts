import type { VoiceAudioDevice } from "./types";

const INPUT_DEVICE_STORAGE_KEY = "projectd:voice:input-device";
const OUTPUT_DEVICE_STORAGE_KEY = "projectd:voice:output-device";

export interface SavedAudioDeviceIds {
  inputDeviceId: string;
  outputDeviceId: string;
}

export function loadSavedAudioDevices(): SavedAudioDeviceIds {
  try {
    return {
      inputDeviceId: localStorage.getItem(INPUT_DEVICE_STORAGE_KEY) || "default",
      outputDeviceId: localStorage.getItem(OUTPUT_DEVICE_STORAGE_KEY) || "default",
    };
  } catch {
    return { inputDeviceId: "default", outputDeviceId: "default" };
  }
}

export function saveInputDeviceId(deviceId: string): void {
  try {
    localStorage.setItem(INPUT_DEVICE_STORAGE_KEY, deviceId || "default");
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

export function saveOutputDeviceId(deviceId: string): void {
  try {
    localStorage.setItem(OUTPUT_DEVICE_STORAGE_KEY, deviceId || "default");
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

type SinkIdCapableMediaElement = HTMLAudioElement & {
  setSinkId: (sinkId: string) => Promise<void>;
};

export function isSinkIdSupported(): boolean {
  if (typeof HTMLMediaElement === "undefined") {
    return false;
  }
  const proto = HTMLMediaElement.prototype as Partial<SinkIdCapableMediaElement>;
  return typeof proto.setSinkId === "function";
}

export async function listAudioDevices(): Promise<{
  inputs: VoiceAudioDevice[];
  outputs: VoiceAudioDevice[];
}> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== "function") {
    return { inputs: [], outputs: [] };
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs: VoiceAudioDevice[] = [];
  const outputs: VoiceAudioDevice[] = [];
  const seenInputs = new Set<string>();
  const seenOutputs = new Set<string>();

  for (const device of devices) {
    if (device.kind === "audioinput" && device.deviceId && device.deviceId !== "default" && !seenInputs.has(device.deviceId)) {
      seenInputs.add(device.deviceId);
      inputs.push({
        deviceId: device.deviceId,
        label: device.label || `Microphone ${inputs.length + 1}`,
        kind: "audioinput",
      });
    } else if (
      device.kind === "audiooutput" &&
      device.deviceId &&
      device.deviceId !== "default" &&
      !seenOutputs.has(device.deviceId)
    ) {
      seenOutputs.add(device.deviceId);
      outputs.push({
        deviceId: device.deviceId,
        label: device.label || `Sortie audio ${outputs.length + 1}`,
        kind: "audiooutput",
      });
    }
  }

  return { inputs, outputs };
}

export function formatMicrophoneError(error: unknown): string {
  if (error instanceof DOMException) {
    const detail = `${error.name}: ${error.message || "sans message"}`;
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return `Accès au microphone refusé. Autorisez le micro pour rejoindre le salon vocal. (${detail})`;
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return `Aucun microphone détecté sur cet appareil. (${detail})`;
    }
    if (error.name === "NotReadableError" || error.name === "TrackStartError") {
      return `Le microphone est occupé ou inaccessible par le système. (${detail})`;
    }
    if (error.name === "OverconstrainedError") {
      return `Le périphérique microphone sélectionné n'est plus disponible. (${detail})`;
    }
    return detail;
  }
  if (error instanceof Error) {
    return `${error.name}: ${error.message || "sans message"}`;
  }
  return `Impossible d'accéder au microphone (${String(error)}).`;
}

export async function captureMicrophoneStream(deviceId: string): Promise<MediaStream> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    const secure = typeof isSecureContext === "boolean" ? String(isSecureContext) : "unavailable";
    const hasMediaDevices = Boolean(navigator.mediaDevices);
    const hasGetUserMedia = Boolean(navigator.mediaDevices?.getUserMedia);
    const rtcType = typeof RTCPeerConnection;
    throw new Error(
      `Capture audio indisponible [isSecureContext=${secure}, mediaDevices=${hasMediaDevices}, getUserMedia=${hasGetUserMedia}, RTCPeerConnection=${rtcType}].`,
    );
  }

  const baseAudioConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    sampleRate: 48000,
    channelCount: 1,
  };

  if (deviceId && deviceId !== "default") {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          ...baseAudioConstraints,
          deviceId: { exact: deviceId },
        },
        video: false,
      });
    } catch (error) {
      const isMissingDevice =
        error instanceof DOMException &&
        (error.name === "OverconstrainedError" || error.name === "NotFoundError");
      if (!isMissingDevice) {
        throw error;
      }
    }
  }

  return navigator.mediaDevices.getUserMedia({
    audio: baseAudioConstraints,
    video: false,
  });
}

export class RemoteAudioSinkManager {
  private readonly elements = new Map<string, HTMLAudioElement>();
  private container: HTMLDivElement | null = null;

  private ensureContainer(): HTMLDivElement {
    if (this.container && document.body.contains(this.container)) {
      return this.container;
    }
    const div = document.createElement("div");
    div.dataset.projectdVoiceSinks = "true";
    div.style.display = "none";
    document.body.appendChild(div);
    this.container = div;
    return div;
  }

  async attachStream(
    userId: string,
    stream: MediaStream,
    outputDeviceId: string,
    deafened: boolean,
  ): Promise<void> {
    let audio = this.elements.get(userId);
    if (!audio) {
      audio = document.createElement("audio");
      audio.autoplay = true;
      audio.setAttribute("autoplay", "");
      audio.setAttribute("playsinline", "true");
      (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      this.ensureContainer().appendChild(audio);
      this.elements.set(userId, audio);
    }

    audio.srcObject = stream;
    audio.muted = deafened;
    void audio.play().catch((err) => console.warn("[voice-audio] play() failed:", err));
    await this.applySinkId(audio, outputDeviceId);
  }

  setDeafened(deafened: boolean): void {
    for (const audio of this.elements.values()) {
      audio.muted = deafened;
      if (!deafened && audio.paused && audio.srcObject) {
        void audio.play().catch((err) => console.warn("[voice-audio] resume play() failed:", err));
      }
    }
  }

  async setOutputDevice(outputDeviceId: string): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const audio of this.elements.values()) {
      tasks.push(this.applySinkId(audio, outputDeviceId));
    }
    await Promise.all(tasks);
  }

  private async applySinkId(audio: HTMLAudioElement, deviceId: string): Promise<void> {
    if (!isSinkIdSupported()) {
      return;
    }
    const sinkTarget = audio as SinkIdCapableMediaElement;
    try {
      await sinkTarget.setSinkId(deviceId || "default");
    } catch {
      // Ignore unavailable sink errors if device was unplugged
    }
  }

  removeStream(userId: string): void {
    const audio = this.elements.get(userId);
    if (!audio) {
      return;
    }
    audio.pause();
    audio.srcObject = null;
    audio.remove();
    this.elements.delete(userId);
  }

  clearAll(): void {
    for (const userId of Array.from(this.elements.keys())) {
      this.removeStream(userId);
    }
    if (this.container) {
      this.container.remove();
      this.container = null;
    }
  }
}
