import {
  clearRemoteScreenEntries,
  routeIncomingRemoteTrack,
  type PeerRemoteMediaContext,
  type RemoteScreenEntry,
} from "./peerRemoteMedia";
import {
  applyCodecPreferencesToScreenSenders,
  attachLocalScreenTracks,
  collectScreenAudioOpusOptions,
  type PeerLocalScreenContext,
} from "./peerScreenShare";
import { prioritizeOpus48kHz } from "./sdpOpus";
import {
  VOICE_ICE_SERVERS,
  type PeerConnectionStatus,
  type ScreenShareProfile,
  type VoicePresenceMember,
  type VoiceSignalPayload,
} from "./types";

export interface ManagedPeer extends PeerLocalScreenContext, PeerRemoteMediaContext {
  hasRemoteDescription: boolean;
  pendingIceCandidates: RTCIceCandidateInit[];
  connectionState: PeerConnectionStatus;
  rttMs: number | null;
  hasRetriedIce: boolean;
  makingOffer: boolean;
  pendingNegotiation: boolean;
  ignoreOffer: boolean;
  micSender: RTCRtpSender | null;
}

export function isPeerClosed(pc: RTCPeerConnection): boolean {
  return pc.signalingState === "closed";
}

export function mapPeerConnectionState(state: RTCPeerConnectionState): PeerConnectionStatus {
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
  screenStream: MediaStream | null;
  screenShareProfile: ScreenShareProfile;
  queuedIce: RTCIceCandidateInit[];
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onRemoteMicStream: (stream: MediaStream) => void;
  onRemoteScreenChanged: () => void;
  onConnectionStateChange: (state: PeerConnectionStatus) => void;
}): ManagedPeer {
  const pc = new RTCPeerConnection({ iceServers: VOICE_ICE_SERVERS });
  const managed: ManagedPeer = {
    member: params.member,
    pc,
    micStreamId: null,
    micSender: null,
    screenSenders: [],
    screenAudioTrackIds: new Set<string>(),
    remoteScreenStreams: new Map<string, RemoteScreenEntry>(),
    pendingScreenAudio: new Map<string, MediaStreamTrack[]>(),
    hasRemoteDescription: false,
    pendingIceCandidates: params.queuedIce,
    connectionState: "new",
    rttMs: null,
    hasRetriedIce: false,
    makingOffer: false,
    pendingNegotiation: false,
    ignoreOffer: false,
  };

  for (const track of params.localStream.getAudioTracks()) {
    const sender = pc.addTrack(track, params.localStream);
    if (!managed.micSender) managed.micSender = sender;
  }
  if (params.screenStream) {
    attachLocalScreenTracks(managed, params.screenStream, params.screenShareProfile);
  }

  pc.onicecandidate = (event) => {
    if (event.candidate) params.onIceCandidate(event.candidate.toJSON());
  };
  pc.ontrack = (event) => {
    routeIncomingRemoteTrack({
      peer: managed,
      event,
      onRemoteMicStream: params.onRemoteMicStream,
      onRemoteScreenChanged: params.onRemoteScreenChanged,
    });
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
}): Promise<boolean> {
  const { peer, channelId, localUserId, iceRestart, sendSignal } = params;
  if (isPeerClosed(peer.pc) || peer.makingOffer || peer.pc.signalingState !== "stable") {
    return false;
  }
  peer.makingOffer = true;
  try {
    applyCodecPreferencesToScreenSenders(peer);
    const offer = await peer.pc.createOffer({ iceRestart });
    if (isPeerClosed(peer.pc) || peer.pc.signalingState !== "stable") return false;
    const tunedSdp = prioritizeOpus48kHz(
      offer.sdp ?? "",
      collectScreenAudioOpusOptions(peer),
    );
    await peer.pc.setLocalDescription({ type: "offer", sdp: tunedSdp });
    await sendSignal({
      type: "offer",
      fromUserId: localUserId,
      toUserId: peer.member.userId,
      channelId,
      sdp: peer.pc.localDescription?.sdp ?? tunedSdp,
    });
    return true;
  } finally {
    peer.makingOffer = false;
  }
}

export async function handleIncomingOffer(params: {
  peer: ManagedPeer;
  sdp: string;
  polite: boolean;
  channelId: string;
  localUserId: string;
  sendSignal: (signal: VoiceSignalPayload) => Promise<void>;
}): Promise<"answered" | "ignored"> {
  const { peer, sdp, polite, channelId, localUserId, sendSignal } = params;
  if (isPeerClosed(peer.pc)) return "ignored";

  const offerCollision = peer.makingOffer || peer.pc.signalingState !== "stable";
  peer.ignoreOffer = !polite && offerCollision;
  if (peer.ignoreOffer) return "ignored";

  if (offerCollision && peer.pc.signalingState === "have-local-offer") {
    await peer.pc.setLocalDescription({ type: "rollback" });
    peer.pendingNegotiation = true;
  }
  if (isPeerClosed(peer.pc)) return "ignored";

  await peer.pc.setRemoteDescription({ type: "offer", sdp });
  peer.hasRemoteDescription = true;
  await flushPendingIceCandidates(peer);
  if (isPeerClosed(peer.pc)) return "ignored";

  applyCodecPreferencesToScreenSenders(peer);
  const answer = await peer.pc.createAnswer();
  if (isPeerClosed(peer.pc)) return "ignored";
  const tunedSdp = prioritizeOpus48kHz(
    answer.sdp ?? "",
    collectScreenAudioOpusOptions(peer),
  );
  await peer.pc.setLocalDescription({ type: "answer", sdp: tunedSdp });
  await sendSignal({
    type: "answer",
    fromUserId: localUserId,
    toUserId: peer.member.userId,
    channelId,
    sdp: peer.pc.localDescription?.sdp ?? tunedSdp,
  });
  return "answered";
}

export async function handleIncomingAnswer(peer: ManagedPeer, sdp: string): Promise<boolean> {
  if (peer.pc.signalingState !== "have-local-offer") return false;
  await peer.pc.setRemoteDescription({ type: "answer", sdp });
  peer.hasRemoteDescription = true;
  peer.ignoreOffer = false;
  await flushPendingIceCandidates(peer);
  return true;
}

export async function replacePeerAudioTrack(
  peer: ManagedPeer,
  newTrack: MediaStreamTrack,
): Promise<void> {
  if (peer.micSender) {
    await peer.micSender.replaceTrack(newTrack).catch(() => undefined);
  }
}

export function isManagedPeerDead(peer: ManagedPeer): boolean {
  return (
    isPeerClosed(peer.pc) ||
    peer.pc.connectionState === "failed" ||
    peer.pc.connectionState === "closed"
  );
}

export function disposeManagedPeer(peer: ManagedPeer): void {
  peer.pc.onicecandidate = null;
  peer.pc.ontrack = null;
  peer.pc.onconnectionstatechange = null;
  clearRemoteScreenEntries(peer);
  peer.screenSenders.length = 0;
  peer.screenAudioTrackIds.clear();
  peer.micSender = null;
  peer.pc.close();
}
