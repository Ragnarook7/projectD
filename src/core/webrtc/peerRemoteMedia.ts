import type { ScreenShareStream, VoicePresenceMember } from "./types";

export interface RemoteScreenEntry {
  stream: MediaStream;
  videoTrack: MediaStreamTrack;
  audioTracks: MediaStreamTrack[];
  audioStream: MediaStream | null;
  onVideoEnded: () => void;
}

export interface PeerRemoteMediaContext {
  member: VoicePresenceMember;
  pc: RTCPeerConnection;
  micStreamId: string | null;
  remoteScreenStreams: Map<string, RemoteScreenEntry>;
  pendingScreenAudio: Map<string, MediaStreamTrack[]>;
}

function buildAudioOnlyStream(tracks: MediaStreamTrack[]): MediaStream | null {
  const live = tracks.filter((track) => track.readyState !== "ended");
  return live.length > 0 ? new MediaStream(live) : null;
}

function collectAudioTracks(
  stream: MediaStream,
  pending: MediaStreamTrack[] | undefined,
): MediaStreamTrack[] {
  const byId = new Map<string, MediaStreamTrack>();
  for (const track of [...stream.getAudioTracks(), ...(pending ?? [])]) {
    if (track.readyState !== "ended") byId.set(track.id, track);
  }
  return Array.from(byId.values());
}

function bindVideoEnded(
  peer: PeerRemoteMediaContext,
  streamId: string,
  track: MediaStreamTrack,
  onChanged: () => void,
): () => void {
  const onEnded = () => {
    if (removeRemoteScreenEntry(peer, streamId)) onChanged();
  };
  track.addEventListener("ended", onEnded);
  return onEnded;
}

export function registerRemoteScreenTrack(params: {
  peer: PeerRemoteMediaContext;
  stream: MediaStream;
  track: MediaStreamTrack;
  onChanged: () => void;
}): boolean {
  const { peer, stream, track, onChanged } = params;
  const isVideo = track.kind === "video";
  const existing = peer.remoteScreenStreams.get(stream.id);

  if (existing) {
    if (isVideo && existing.videoTrack.id !== track.id) {
      existing.videoTrack.removeEventListener("ended", existing.onVideoEnded);
      existing.onVideoEnded = bindVideoEnded(peer, stream.id, track, onChanged);
      existing.videoTrack = track;
      if (!existing.stream.getTracks().some((item) => item.id === track.id)) {
        existing.stream.addTrack(track);
      }
      return true;
    }
    if (!isVideo && !existing.audioTracks.some((item) => item.id === track.id)) {
      existing.audioTracks.push(track);
      existing.audioStream = buildAudioOnlyStream(existing.audioTracks);
      if (!existing.stream.getTracks().some((item) => item.id === track.id)) {
        existing.stream.addTrack(track);
      }
      return true;
    }
    return false;
  }

  if (!isVideo) {
    const pending = peer.pendingScreenAudio.get(stream.id) ?? [];
    if (!pending.some((item) => item.id === track.id)) {
      pending.push(track);
      peer.pendingScreenAudio.set(stream.id, pending);
    }
    return false;
  }

  const onEnded = bindVideoEnded(peer, stream.id, track, onChanged);
  const pending = peer.pendingScreenAudio.get(stream.id);
  peer.pendingScreenAudio.delete(stream.id);
  const audioTracks = collectAudioTracks(stream, pending);
  peer.remoteScreenStreams.set(stream.id, {
    stream,
    videoTrack: track,
    audioTracks,
    audioStream: buildAudioOnlyStream(audioTracks),
    onVideoEnded: onEnded,
  });
  return true;
}

export function routeIncomingRemoteTrack(params: {
  peer: PeerRemoteMediaContext;
  event: RTCTrackEvent;
  onRemoteMicStream: (stream: MediaStream) => void;
  onRemoteScreenChanged: () => void;
}): void {
  const { peer, event, onRemoteMicStream, onRemoteScreenChanged } = params;
  const primaryStream = event.streams[0] ?? null;

  if (event.track.kind === "video") {
    const screenStream = primaryStream ?? new MediaStream([event.track]);
    if (registerRemoteScreenTrack({ peer, stream: screenStream, track: event.track, onChanged: onRemoteScreenChanged })) {
      onRemoteScreenChanged();
    }
    return;
  }

  const isKnownScreenAudio =
    primaryStream !== null &&
    (peer.remoteScreenStreams.has(primaryStream.id) ||
      (primaryStream.id !== peer.micStreamId && primaryStream.getVideoTracks().length > 0));
  if (isKnownScreenAudio && primaryStream) {
    if (registerRemoteScreenTrack({ peer, stream: primaryStream, track: event.track, onChanged: onRemoteScreenChanged })) {
      onRemoteScreenChanged();
    }
    return;
  }

  const isMicStream =
    !primaryStream && peer.micStreamId === null
      ? true
      : primaryStream !== null &&
        (primaryStream.id === peer.micStreamId ||
          (peer.micStreamId === null && primaryStream.getVideoTracks().length === 0));
  if (isMicStream) {
    const micStream = primaryStream ?? new MediaStream([event.track]);
    peer.micStreamId = micStream.id;
    onRemoteMicStream(micStream);
    return;
  }

  // Audio d'un autre stream (partage d'écran reçu avant la piste vidéo)
  if (primaryStream && primaryStream.id !== peer.micStreamId) {
    registerRemoteScreenTrack({ peer, stream: primaryStream, track: event.track, onChanged: onRemoteScreenChanged });
  }
}

export function removeRemoteScreenEntry(peer: PeerRemoteMediaContext, streamId: string): boolean {
  peer.pendingScreenAudio.delete(streamId);
  const entry = peer.remoteScreenStreams.get(streamId);
  if (!entry) return false;
  entry.videoTrack.removeEventListener("ended", entry.onVideoEnded);
  peer.remoteScreenStreams.delete(streamId);
  return true;
}

export function clearRemoteScreenEntries(peer: PeerRemoteMediaContext): boolean {
  peer.pendingScreenAudio.clear();
  if (peer.remoteScreenStreams.size === 0) return false;
  for (const streamId of Array.from(peer.remoteScreenStreams.keys())) {
    removeRemoteScreenEntry(peer, streamId);
  }
  return true;
}

function isReceiverActivelyReceiving(pc: RTCPeerConnection, trackId: string): boolean {
  const transceiver = pc.getTransceivers().find((item) => item.receiver.track.id === trackId);
  if (!transceiver) return false;
  return transceiver.currentDirection === "recvonly" || transceiver.currentDirection === "sendrecv";
}

export function pruneInactiveRemoteScreenStreams(peer: PeerRemoteMediaContext): boolean {
  if (peer.remoteScreenStreams.size === 0) return false;
  let changed = false;
  for (const [streamId, entry] of Array.from(peer.remoteScreenStreams.entries())) {
    const videoActive =
      entry.videoTrack.readyState !== "ended" &&
      isReceiverActivelyReceiving(peer.pc, entry.videoTrack.id);
    if (!videoActive) {
      removeRemoteScreenEntry(peer, streamId);
      changed = true;
      continue;
    }
    const nextAudio = entry.audioTracks.filter(
      (track) => track.readyState !== "ended" && isReceiverActivelyReceiving(peer.pc, track.id),
    );
    if (nextAudio.length !== entry.audioTracks.length) {
      entry.audioTracks = nextAudio;
      entry.audioStream = buildAudioOnlyStream(nextAudio);
      changed = true;
    }
  }
  return changed;
}

export function buildRemoteScreenShares(peers: Iterable<PeerRemoteMediaContext>): ScreenShareStream[] {
  const shares: ScreenShareStream[] = [];
  for (const peer of peers) {
    for (const [streamId, entry] of peer.remoteScreenStreams.entries()) {
      if (entry.videoTrack.readyState === "ended") continue;
      const liveAudio = entry.audioTracks.filter((track) => track.readyState !== "ended");
      shares.push({
        id: `${peer.member.userId}:${streamId}`,
        userId: peer.member.userId,
        username: peer.member.username,
        avatarUrl: peer.member.avatarUrl,
        stream: entry.stream,
        audioStream: entry.audioStream,
        videoTrackId: entry.videoTrack.id,
        audioTrackId: liveAudio[0]?.id ?? null,
        isLocal: false,
        hasAudio: liveAudio.length > 0,
      });
    }
  }
  return shares;
}
