export const MAX_P2P_PARTICIPANTS = 3;

export const VOICE_PRESENCE_CHANNEL = "voice-presence";

export const VOICE_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export type VoiceConnectionPhase =
  | "disconnected"
  | "acquiring_media"
  | "connecting"
  | "connected"
  | "error";

export type PeerConnectionStatus =
  | "new"
  | "connecting"
  | "connected"
  | "disconnected"
  | "failed"
  | "closed";

export interface VoicePresenceMember {
  userId: string;
  username: string;
  avatarUrl: string | null;
  channelId: string;
  isMuted: boolean;
  isDeafened: boolean;
  isScreenSharing: boolean;
  joinedAt: string;
}

export interface VoicePeerState {
  userId: string;
  username: string;
  avatarUrl: string | null;
  connectionState: PeerConnectionStatus;
  rttMs: number | null;
  isMuted: boolean;
  isDeafened: boolean;
  isScreenSharing: boolean;
}

export type ScreenShareProfile = "motion" | "detail";

export interface StreamDiagnosticStats {
  width: number | null;
  height: number | null;
  fps: number | null;
  bitrateMbps: number | null;
  videoCodec: string | null;
  packetLossPercent: number | null;
  packetsLost: number | null;
  audioState: "actif" | "absent";
}

export interface ScreenShareStream {
  id: string;
  userId: string;
  username: string;
  avatarUrl: string | null;
  stream: MediaStream;
  audioStream: MediaStream | null;
  videoTrackId: string | null;
  audioTrackId: string | null;
  isLocal: boolean;
  hasAudio: boolean;
}

export interface VoiceSessionSnapshot {
  phase: VoiceConnectionPhase;
  channelId: string | null;
  channelName: string | null;
  topology: "p2p" | "sfu";
  isMuted: boolean;
  isDeafened: boolean;
  isScreenSharing: boolean;
  isStartingScreenShare: boolean;
  screenShareProfile: ScreenShareProfile;
  latencyMs: number | null;
  errorMessage: string | null;
  peers: VoicePeerState[];
  selectedInputDeviceId: string;
  selectedOutputDeviceId: string;
}

export interface VoiceAudioDevice {
  deviceId: string;
  label: string;
  kind: "audioinput" | "audiooutput";
  isDefault?: boolean;
}

export interface VoiceOfferSignal {
  type: "offer";
  fromUserId: string;
  toUserId: string;
  channelId: string;
  sdp: string;
}

export interface VoiceAnswerSignal {
  type: "answer";
  fromUserId: string;
  toUserId: string;
  channelId: string;
  sdp: string;
}

export interface VoiceIceCandidateSignal {
  type: "ice-candidate";
  fromUserId: string;
  toUserId: string;
  channelId: string;
  candidate: RTCIceCandidateInit;
}

export type VoiceSignalPayload =
  | VoiceOfferSignal
  | VoiceAnswerSignal
  | VoiceIceCandidateSignal;

export interface VoiceMachineCallbacks {
  onSnapshotChange: (snapshot: VoiceSessionSnapshot) => void;
  onPresenceByChannelChange: (byChannel: Map<string, VoicePresenceMember[]>) => void;
  onSpeakingChange: (speakingUserIds: ReadonlySet<string>) => void;
  onScreenStreamsChange: (streams: ScreenShareStream[]) => void;
}
