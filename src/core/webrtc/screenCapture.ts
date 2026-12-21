import type { ScreenShareProfile } from "./types";

export const SCREEN_SHARE_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1920 },
  height: { ideal: 1080 },
  frameRate: { ideal: 60, max: 60 },
};

type ScreenAudioConstraintsWithSuppress = MediaTrackConstraints & {
  suppressLocalAudioPlayback?: boolean;
};

export const SCREEN_SHARE_AUDIO_CONSTRAINTS: ScreenAudioConstraintsWithSuppress = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 2,
  sampleRate: 48000,
  suppressLocalAudioPlayback: true,
};

export const MAX_SCREEN_VIDEO_BITRATE_BPS = 8_000_000;
export const MAX_SCREEN_VIDEO_FRAMERATE = 60;
export const SCREEN_SHARE_AUDIO_BITRATE_BPS = 160_000;

export function formatScreenShareError(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message || "sans message"}`;
  }
  return `Error: ${String(error)}`;
}

function shouldRetryWithoutAudio(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (
    error.name === "TypeError" ||
    error.name === "NotSupportedError" ||
    error.name === "OverconstrainedError" ||
    error.name === "NotReadableError" ||
    error.name === "NotFoundError" ||
    error.name === "InvalidStateError"
  ) {
    return true;
  }
  return error.name === "NotAllowedError" && /audio/i.test(error.message);
}

export function stopTracks(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export function detachAndStopScreenStream(
  stream: MediaStream | null,
  onEnded: (() => void) | null,
): void {
  if (!stream) {
    return;
  }
  if (onEnded) {
    for (const track of stream.getVideoTracks()) {
      track.removeEventListener("ended", onEnded);
    }
  }
  stopTracks(stream);
}

export function applyScreenTrackProfile(
  stream: MediaStream | null,
  profile: ScreenShareProfile,
): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getVideoTracks()) {
    if ("contentHint" in track) {
      try {
        track.contentHint = profile;
      } catch {
        // Ignore si contentHint est en lecture seule sur ce moteur
      }
    }
  }
  for (const track of stream.getAudioTracks()) {
    if ("contentHint" in track) {
      try {
        track.contentHint = "music";
      } catch {
        // Ignore si contentHint est en lecture seule sur ce moteur
      }
    }
  }
}

/**
 * Capture l'écran en 1080p / 60 fps avec audio système jeu/musique (stéréo 48 kHz).
 * Repli sur audio: false uniquement si le moteur refuse la capture audio.
 */
export async function captureScreenShareStream(
  profile: ScreenShareProfile = "motion",
): Promise<MediaStream> {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.getDisplayMedia !== "function") {
    const err = new Error(
      "Le partage d'écran (getDisplayMedia) n'est pas disponible sur cette plateforme ou ce moteur WebView.",
    );
    err.name = "NotSupportedError";
    throw err;
  }

  let stream: MediaStream;
  try {
    stream = await mediaDevices.getDisplayMedia({
      video: SCREEN_SHARE_VIDEO_CONSTRAINTS,
      audio: SCREEN_SHARE_AUDIO_CONSTRAINTS,
    });
  } catch (error) {
    if (!shouldRetryWithoutAudio(error)) {
      throw error;
    }
    stream = await mediaDevices.getDisplayMedia({
      video: SCREEN_SHARE_VIDEO_CONSTRAINTS,
      audio: false,
    });
  }

  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack) {
    stopTracks(stream);
    const err = new Error("Aucune piste vidéo n'a été retournée par getDisplayMedia.");
    err.name = "InvalidStateError";
    throw err;
  }

  applyScreenTrackProfile(stream, profile);
  return stream;
}

function getVideoCodecRank(mimeType: string): number {
  const normalized = mimeType.toLowerCase();
  if (normalized === "video/h264") return 0;
  if (normalized === "video/vp9") return 1;
  if (normalized === "video/vp8") return 2;
  return 3;
}

export function applyScreenVideoCodecPreferences(
  pc: RTCPeerConnection,
  sender: RTCRtpSender,
): void {
  if (sender.track?.kind !== "video") {
    return;
  }
  try {
    const transceiver = pc.getTransceivers().find((item) => item.sender === sender);
    if (!transceiver || typeof transceiver.setCodecPreferences !== "function") {
      return;
    }
    if (typeof RTCRtpSender.getCapabilities !== "function") {
      return;
    }
    const capabilities = RTCRtpSender.getCapabilities("video");
    if (!capabilities || capabilities.codecs.length === 0) {
      return;
    }
    const ordered = capabilities.codecs
      .map((codec, index) => ({ codec, index, rank: getVideoCodecRank(codec.mimeType) }))
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.index - b.index))
      .map((entry) => entry.codec);
    transceiver.setCodecPreferences(ordered);
  } catch {
    // Ignore si setCodecPreferences n'est pas supporté par WebKit / WebView
  }
}

export async function applyScreenVideoParameters(
  sender: RTCRtpSender,
  profile: ScreenShareProfile = "motion",
): Promise<void> {
  if (sender.track?.kind !== "video") {
    return;
  }

  let params: RTCRtpSendParameters;
  try {
    params = sender.getParameters();
  } catch {
    return;
  }

  if (!params.encodings || params.encodings.length === 0) {
    params.encodings = [{}];
  }
  const firstEncoding = params.encodings[0];
  if (firstEncoding) {
    firstEncoding.maxBitrate = MAX_SCREEN_VIDEO_BITRATE_BPS;
    firstEncoding.maxFramerate = MAX_SCREEN_VIDEO_FRAMERATE;
    firstEncoding.scaleResolutionDownBy = 1;
  }
  params.degradationPreference =
    profile === "detail" ? "maintain-resolution" : "maintain-framerate";

  try {
    await sender.setParameters(params);
  } catch {
    const fallbackParams: RTCRtpSendParameters = {
      ...params,
      encodings: params.encodings.map((enc) => ({ ...enc })),
    };
    delete fallbackParams.degradationPreference;
    await sender.setParameters(fallbackParams).catch(() => undefined);
  }
}

export async function applyScreenAudioParameters(
  sender: RTCRtpSender,
): Promise<void> {
  if (sender.track?.kind !== "audio") {
    return;
  }
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    const firstEncoding = params.encodings[0];
    if (firstEncoding) {
      firstEncoding.maxBitrate = SCREEN_SHARE_AUDIO_BITRATE_BPS;
    }
    await sender.setParameters(params);
  } catch {
    // Ignore si le moteur ne permet pas d'ajuster le bitrate audio
  }
}
