import { applyScreenVideoParameters } from "./screenCapture";

export interface PeerLocalScreenContext {
  pc: RTCPeerConnection;
  screenSenders: RTCRtpSender[];
}

export function attachLocalScreenTracks(
  peer: PeerLocalScreenContext,
  screenStream: MediaStream,
): boolean {
  if (peer.pc.signalingState === "closed") {
    return false;
  }

  const existingTrackIds = new Set(
    peer.screenSenders
      .map((sender) => sender.track?.id)
      .filter((id): id is string => Boolean(id)),
  );

  let changed = false;
  for (const track of screenStream.getTracks()) {
    if (existingTrackIds.has(track.id)) {
      continue;
    }
    const sender = peer.pc.addTrack(track, screenStream);
    peer.screenSenders.push(sender);
    if (track.kind === "video") {
      void applyScreenVideoParameters(sender);
    }
    changed = true;
  }
  return changed;
}

export function detachLocalScreenTracks(peer: PeerLocalScreenContext): boolean {
  if (peer.screenSenders.length === 0) {
    return false;
  }
  const senders = peer.screenSenders.splice(0);
  if (peer.pc.signalingState === "closed") {
    return false;
  }
  for (const sender of senders) {
    try {
      peer.pc.removeTrack(sender);
    } catch {
      // Ignore si la piste est déjà détachée ou la connexion fermée
    }
  }
  return true;
}

export function applyBitrateToScreenSenders(peer: PeerLocalScreenContext): void {
  if (peer.pc.signalingState === "closed") {
    return;
  }
  for (const sender of peer.screenSenders) {
    if (sender.track?.kind === "video") {
      void applyScreenVideoParameters(sender);
    }
  }
}

export function hasUnnegotiatedLocalScreenTracks(
  peer: PeerLocalScreenContext,
  screenStream: MediaStream | null,
): boolean {
  if (!screenStream || peer.pc.signalingState === "closed") {
    return false;
  }
  const transceivers = peer.pc.getTransceivers();
  for (const sender of peer.screenSenders) {
    if (!sender.track) {
      continue;
    }
    const transceiver = transceivers.find((item) => item.sender === sender);
    if (!transceiver || transceiver.mid === null) {
      return true;
    }
    if (
      transceiver.currentDirection !== "sendonly" &&
      transceiver.currentDirection !== "sendrecv"
    ) {
      return true;
    }
  }
  return false;
}
