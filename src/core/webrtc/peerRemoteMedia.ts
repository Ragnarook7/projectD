import type { ScreenShareStream, VoicePresenceMember } from "./types";

export interface RemoteScreenEntry {
  stream: MediaStream;
  videoTrack: MediaStreamTrack;
  audioTracks: MediaStreamTrack[];
  onVideoEnded: () => void;
}

export interface PeerRemoteMediaContext {
  member: VoicePresenceMember;
  pc: RTCPeerConnection;
  micStreamId: string | null;
  remoteScreenStreams: Map<string, RemoteScreenEntry>;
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
      const onEnded = () => {
        if (removeRemoteScreenEntry(peer, stream.id)) {
          onChanged();
        }
      };
      track.addEventListener("ended", onEnded);
      existing.videoTrack = track;
      existing.onVideoEnded = onEnded;
      if (!existing.stream.getTracks().some((item) => item.id === track.id)) {
        existing.stream.addTrack(track);
      }
      return true;
    }
    if (!isVideo && !existing.audioTracks.some((item) => item.id === track.id)) {
      existing.audioTracks.push(track);
      if (!existing.stream.getTracks().some((item) => item.id === track.id)) {
        existing.stream.addTrack(track);
      }
      return true;
    }
    return false;
  }

  if (!isVideo) {
    return false;
  }

  const onEnded = () => {
    if (removeRemoteScreenEntry(peer, stream.id)) {
      onChanged();
    }
  };
  track.addEventListener("ended", onEnded);

  const audioTracks = stream
    .getAudioTracks()
    .filter((item) => item.readyState !== "ended");
  peer.remoteScreenStreams.set(stream.id, {
    stream,
    videoTrack: track,
    audioTracks,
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
    if (
      registerRemoteScreenTrack({
        peer,
        stream: screenStream,
        track: event.track,
        onChanged: onRemoteScreenChanged,
      })
    ) {
      onRemoteScreenChanged();
    }
    return;
  }

  if (primaryStream && peer.remoteScreenStreams.has(primaryStream.id)) {
    if (
      registerRemoteScreenTrack({
        peer,
        stream: primaryStream,
        track: event.track,
        onChanged: onRemoteScreenChanged,
      })
    ) {
      onRemoteScreenChanged();
    }
    return;
  }

  const isMicStream =
    !primaryStream && peer.micStreamId === null
      ? true
      : primaryStream !== null &&
        (primaryStream.id === peer.micStreamId ||
          (peer.micStreamId === null &&
            primaryStream.getVideoTracks().length === 0));

  if (isMicStream) {
    const micStream = primaryStream ?? new MediaStream([event.track]);
    peer.micStreamId = micStream.id;
    onRemoteMicStream(micStream);
  }
}

export function removeRemoteScreenEntry(
  peer: PeerRemoteMediaContext,
  streamId: string,
): boolean {
  const entry = peer.remoteScreenStreams.get(streamId);
  if (!entry) {
    return false;
  }
  entry.videoTrack.removeEventListener("ended", entry.onVideoEnded);
  peer.remoteScreenStreams.delete(streamId);
  return true;
}

export function clearRemoteScreenEntries(peer: PeerRemoteMediaContext): boolean {
  if (peer.remoteScreenStreams.size === 0) {
    return false;
  }
  for (const streamId of Array.from(peer.remoteScreenStreams.keys())) {
    removeRemoteScreenEntry(peer, streamId);
  }
  return true;
}

function isReceiverActivelyReceiving(
  pc: RTCPeerConnection,
  trackId: string,
): boolean {
  const transceiver = pc
    .getTransceivers()
    .find((item) => item.receiver.track.id === trackId);
  if (!transceiver) {
    return false;
  }
  return (
    transceiver.currentDirection === "recvonly" ||
    transceiver.currentDirection === "sendrecv"
  );
}

export function pruneInactiveRemoteScreenStreams(
  peer: PeerRemoteMediaContext,
): boolean {
  if (peer.remoteScreenStreams.size === 0) {
    return false;
  }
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
    const nextAudioTracks = entry.audioTracks.filter(
      (track) =>
        track.readyState !== "ended" &&
        isReceiverActivelyReceiving(peer.pc, track.id),
    );
    if (nextAudioTracks.length !== entry.audioTracks.length) {
      entry.audioTracks = nextAudioTracks;
      changed = true;
    }
  }
  return changed;
}

export function buildRemoteScreenShares(
  peers: Iterable<PeerRemoteMediaContext>,
): ScreenShareStream[] {
  const shares: ScreenShareStream[] = [];
  for (const peer of peers) {
    for (const [streamId, entry] of peer.remoteScreenStreams.entries()) {
      if (entry.videoTrack.readyState === "ended") {
        continue;
      }
      shares.push({
        id: `${peer.member.userId}:${streamId}`,
        userId: peer.member.userId,
        username: peer.member.username,
        avatarUrl: peer.member.avatarUrl,
        stream: entry.stream,
        isLocal: false,
        hasAudio: entry.audioTracks.some((track) => track.readyState !== "ended"),
      });
    }
  }
  return shares;
}
