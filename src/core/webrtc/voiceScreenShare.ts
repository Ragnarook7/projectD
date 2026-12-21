import {
  applyScreenTrackProfile,
  captureScreenShareStream,
  detachAndStopScreenStream,
  formatScreenShareError,
} from "./screenCapture";
import type { ScreenShareProfile, ScreenShareStream } from "./types";
import type { VoicePresenceService } from "./voicePresence";
import type { VoiceActiveResources } from "./voiceSessionResources";

export function buildAllScreenStreams(params: {
  localUserId: string;
  localUsername: string;
  localAvatarUrl: string | null;
  resources: VoiceActiveResources;
}): ScreenShareStream[] {
  const streams: ScreenShareStream[] = [];
  const localScreen = params.resources.screenStream;
  const localVideoTrack = localScreen?.getVideoTracks().find((t) => t.readyState !== "ended");
  if (localScreen && localVideoTrack) {
    const localAudioTracks = localScreen.getAudioTracks().filter((t) => t.readyState !== "ended");
    streams.push({
      id: `local:${localScreen.id}`,
      userId: params.localUserId,
      username: params.localUsername,
      avatarUrl: params.localAvatarUrl,
      stream: localScreen,
      audioStream: localAudioTracks.length > 0 ? new MediaStream(localAudioTracks) : null,
      videoTrackId: localVideoTrack.id,
      audioTrackId: localAudioTracks[0]?.id ?? null,
      isLocal: true,
      hasAudio: localAudioTracks.length > 0,
    });
  }
  if (params.resources.meshEngine) {
    streams.push(...params.resources.meshEngine.getRemoteScreenStreams());
  }
  return streams;
}

export function stopLocalScreenShare(params: {
  resources: VoiceActiveResources;
  presenceService: VoicePresenceService;
}): boolean {
  const stream = params.resources.screenStream;
  if (!stream) {
    return false;
  }
  const onEnded = params.resources.screenEndedHandler;
  params.resources.screenStream = null;
  params.resources.screenEndedHandler = null;
  params.resources.meshEngine?.setScreenStream(null);
  detachAndStopScreenStream(stream, onEnded);
  void params.presenceService.updateTracked({ isScreenSharing: false });
  return true;
}

export function applyScreenProfileLive(
  resources: VoiceActiveResources,
  profile: ScreenShareProfile,
): void {
  applyScreenTrackProfile(resources.screenStream, profile);
  resources.meshEngine?.setScreenShareProfile(profile);
}

/**
 * Lance la capture écran sans await préalable afin de préserver l'activation utilisateur.
 */
export async function acquireAndAttachScreenShare(params: {
  profile: ScreenShareProfile;
  resources: VoiceActiveResources;
  presenceService: VoicePresenceService;
  isStillActive: () => boolean;
  onTrackEnded: (endedStream: MediaStream) => void;
}): Promise<{ ok: true } | { ok: false; cancelled: boolean; errorMessage: string }> {
  let stream: MediaStream;
  try {
    stream = await captureScreenShareStream(params.profile);
  } catch (error) {
    if (!params.isStillActive()) {
      return { ok: false, cancelled: true, errorMessage: "" };
    }
    return { ok: false, cancelled: false, errorMessage: formatScreenShareError(error) };
  }

  if (!params.isStillActive()) {
    detachAndStopScreenStream(stream, null);
    return { ok: false, cancelled: true, errorMessage: "" };
  }

  const onEnded = () => params.onTrackEnded(stream);
  for (const track of stream.getVideoTracks()) {
    track.addEventListener("ended", onEnded);
  }
  params.resources.screenStream = stream;
  params.resources.screenEndedHandler = onEnded;
  params.resources.meshEngine?.setScreenStream(stream);
  void params.presenceService.updateTracked({ isScreenSharing: true });
  return { ok: true };
}
