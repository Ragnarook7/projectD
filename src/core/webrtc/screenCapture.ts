export const SCREEN_SHARE_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1920 },
  height: { ideal: 1080 },
  frameRate: { ideal: 60, max: 60 },
};

export const MAX_SCREEN_VIDEO_BITRATE_BPS = 5_000_000;
export const MAX_SCREEN_VIDEO_FRAMERATE = 60;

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
  if (error.name === "NotAllowedError" && /audio/i.test(error.message)) {
    return true;
  }
  return false;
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

/**
 * Capture l'écran en 1080p / 60 fps avec contraintes `ideal` uniquement.
 * À appeler directement depuis un clic utilisateur (activation requise sur WKWebView).
 */
export async function captureScreenShareStream(): Promise<MediaStream> {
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
      audio: true,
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

  if ("contentHint" in videoTrack) {
    videoTrack.contentHint = "motion";
  }

  return stream;
}

export async function applyScreenVideoParameters(
  sender: RTCRtpSender,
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
  }
  params.degradationPreference = "maintain-framerate";

  try {
    await sender.setParameters(params);
  } catch {
    // Repli sans degradationPreference si le moteur WebView ne le supporte pas
    const fallbackParams: RTCRtpSendParameters = {
      ...params,
      encodings: params.encodings,
    };
    delete fallbackParams.degradationPreference;
    await sender.setParameters(fallbackParams).catch(() => undefined);
  }
}
