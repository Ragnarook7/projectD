import { prioritizeOpus48kHz } from "./sdpOpus";
import {
  VOICE_ICE_SERVERS,
  type PeerConnectionStatus,
  type VoicePeerState,
  type VoicePresenceMember,
  type VoiceSignalPayload,
} from "./types";

export interface ManagedPeer {
  member: VoicePresenceMember;
  pc: RTCPeerConnection;
  hasRemoteDescription: boolean;
  pendingIceCandidates: RTCIceCandidateInit[];
  connectionState: PeerConnectionStatus;
  rttMs: number | null;
  hasRetriedIce: boolean;
}

export function mapPeerConnectionState(
  state: RTCPeerConnectionState,
): PeerConnectionStatus {
  switch (state) {
    case "new":
    case "connecting":
    case "connected":
    case "disconnected":
    case "failed":
    case "closed":
      return state;
    default:
      return "connecting";
  }
}

export function createManagedPeer(params: {
  member: VoicePresenceMember;
  localStream: MediaStream;
  queuedIce: RTCIceCandidateInit[];
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onConnectionStateChange: (state: PeerConnectionStatus) => void;
}): ManagedPeer {
  const pc = new RTCPeerConnection({ iceServers: VOICE_ICE_SERVERS });
  const managed: ManagedPeer = {
    member: params.member,
    pc,
    hasRemoteDescription: false,
    pendingIceCandidates: params.queuedIce,
    connectionState: "new",
    rttMs: null,
    hasRetriedIce: false,
  };

  for (const track of params.localStream.getAudioTracks()) {
    pc.addTrack(track, params.localStream);
  }

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      params.onIceCandidate(event.candidate.toJSON());
    }
  };

  pc.ontrack = (event) => {
    const stream = event.streams[0] ?? new MediaStream([event.track]);
    params.onRemoteStream(stream);
  };

  pc.onconnectionstatechange = () => {
    const nextState = mapPeerConnectionState(pc.connectionState);
    managed.connectionState = nextState;
    params.onConnectionStateChange(nextState);
  };

  return managed;
}

export async function flushPendingIceCandidates(peer: ManagedPeer): Promise<void> {
  const queued = peer.pendingIceCandidates.splice(0);
  for (const candidate of queued) {
    await peer.pc.addIceCandidate(candidate).catch(() => undefined);
  }
}

export async function sendOfferToPeer(params: {
  peer: ManagedPeer;
  channelId: string;
  localUserId: string;
  iceRestart: boolean;
  sendSignal: (signal: VoiceSignalPayload) => Promise<void>;
}): Promise<void> {
  const { peer, channelId, localUserId, iceRestart, sendSignal } = params;
  if (peer.pc.signalingState === "closed") {
    return;
  }
  const offer = await peer.pc.createOffer({ iceRestart });
  const tunedSdp = prioritizeOpus48kHz(offer.sdp ?? "");
  await peer.pc.setLocalDescription({ type: "offer", sdp: tunedSdp });
  await sendSignal({
    type: "offer",
    fromUserId: localUserId,
    toUserId: peer.member.userId,
    channelId,
    sdp: peer.pc.localDescription?.sdp ?? tunedSdp,
  });
}

function isPeerClosed(pc: RTCPeerConnection): boolean {
  return pc.signalingState === "closed";
}

export async function handleIncomingOffer(params: {
  peer: ManagedPeer;
  sdp: string;
  channelId: string;
  localUserId: string;
  sendSignal: (signal: VoiceSignalPayload) => Promise<void>;
}): Promise<void> {
  const { peer, sdp, channelId, localUserId, sendSignal } = params;
  if (isPeerClosed(peer.pc)) {
    return;
  }
  await peer.pc.setRemoteDescription({ type: "offer", sdp });
  peer.hasRemoteDescription = true;
  await flushPendingIceCandidates(peer);
  if (isPeerClosed(peer.pc)) {
    return;
  }

  const answer = await peer.pc.createAnswer();
  if (isPeerClosed(peer.pc)) {
    return;
  }
  const tunedSdp = prioritizeOpus48kHz(answer.sdp ?? "");
  await peer.pc.setLocalDescription({ type: "answer", sdp: tunedSdp });
  await sendSignal({
    type: "answer",
    fromUserId: localUserId,
    toUserId: peer.member.userId,
    channelId,
    sdp: peer.pc.localDescription?.sdp ?? tunedSdp,
  });
}

export async function readPeerRoundTripTimeMs(
  pc: RTCPeerConnection,
): Promise<number | null> {
  const stats = await pc.getStats();
  let rttMs: number | null = null;
  stats.forEach((report) => {
    if (report.type !== "candidate-pair") {
      return;
    }
    const pair = report as RTCIceCandidatePairStats;
    if (
      pair.state === "succeeded" &&
      typeof pair.currentRoundTripTime === "number"
    ) {
      rttMs = Math.max(1, Math.round(pair.currentRoundTripTime * 1000));
    }
  });
  return rttMs;
}

export async function replacePeerAudioTrack(
  pc: RTCPeerConnection,
  newTrack: MediaStreamTrack,
): Promise<void> {
  const audioSender =
    pc.getSenders().find((sender) => sender.track?.kind === "audio") ??
    pc
      .getTransceivers()
      .find((transceiver) => transceiver.receiver.track.kind === "audio")?.sender;
  if (audioSender) {
    await audioSender.replaceTrack(newTrack).catch(() => undefined);
  }
}

export function isManagedPeerDead(peer: ManagedPeer): boolean {
  return (
    peer.pc.signalingState === "closed" ||
    peer.pc.connectionState === "failed" ||
    peer.pc.connectionState === "closed"
  );
}

export function disposeManagedPeer(peer: ManagedPeer): void {
  peer.pc.onicecandidate = null;
  peer.pc.ontrack = null;
  peer.pc.onconnectionstatechange = null;
  peer.pc.close();
}

export async function refreshManagedPeersRtt(
  peers: Iterable<ManagedPeer>,
): Promise<boolean> {
  let changed = false;
  for (const peer of peers) {
    if (peer.pc.connectionState !== "connected") {
      continue;
    }
    try {
      const nextRtt = await readPeerRoundTripTimeMs(peer.pc);
      if (nextRtt !== null && nextRtt !== peer.rttMs) {
        peer.rttMs = nextRtt;
        changed = true;
      }
    } catch {
      // Ignore stats failures during teardown
    }
  }
  return changed;
}

export async function handleIncomingAnswer(
  peer: ManagedPeer,
  sdp: string,
): Promise<void> {
  if (peer.pc.signalingState !== "have-local-offer") {
    return;
  }
  await peer.pc.setRemoteDescription({ type: "answer", sdp });
  peer.hasRemoteDescription = true;
  await flushPendingIceCandidates(peer);
}

export function buildPeerStates(peers: Iterable<ManagedPeer>): VoicePeerState[] {
  return Array.from(peers).map((peer) => ({
    userId: peer.member.userId,
    username: peer.member.username,
    avatarUrl: peer.member.avatarUrl,
    connectionState: peer.connectionState,
    rttMs: peer.rttMs,
    isMuted: peer.member.isMuted,
    isDeafened: peer.member.isDeafened,
  }));
}

export function computeAverageLatencyMs(
  peers: Iterable<ManagedPeer>,
): number | null {
  const rtts = Array.from(peers)
    .map((peer) => peer.rttMs)
    .filter((rtt): rtt is number => rtt !== null);
  if (rtts.length === 0) {
    return null;
  }
  return Math.round(rtts.reduce((sum, val) => sum + val, 0) / rtts.length);
}
