import type { PeerRemoteMediaContext } from "./peerRemoteMedia";
import {
  applyScreenAudioParameters,
  applyScreenVideoCodecPreferences,
  applyScreenVideoParameters,
} from "./screenCapture";
import type { OpusSdpOptions } from "./sdpOpus";
import type { ScreenShareProfile } from "./types";

export interface PeerLocalScreenContext {
  pc: RTCPeerConnection;
  screenSenders: RTCRtpSender[];
  screenAudioTrackIds: Set<string>;
}

export function attachLocalScreenTracks(
  peer: PeerLocalScreenContext,
  screenStream: MediaStream,
  profile: ScreenShareProfile,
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
      applyScreenVideoCodecPreferences(peer.pc, sender);
      void applyScreenVideoParameters(sender, profile);
    } else if (track.kind === "audio") {
      peer.screenAudioTrackIds.add(track.id);
      if ("contentHint" in track) {
        try {
          track.contentHint = "music";
        } catch {
          // Ignore si non supporté
        }
      }
      void applyScreenAudioParameters(sender);
    }
    changed = true;
  }
  return changed;
}

export function detachLocalScreenTracks(peer: PeerLocalScreenContext): boolean {
  if (peer.screenSenders.length === 0) {
    peer.screenAudioTrackIds.clear();
    return false;
  }
  const senders = peer.screenSenders.splice(0);
  peer.screenAudioTrackIds.clear();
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

export function applyCodecPreferencesToScreenSenders(
  peer: PeerLocalScreenContext,
): void {
  if (peer.pc.signalingState === "closed") {
    return;
  }
  for (const sender of peer.screenSenders) {
    if (sender.track?.kind === "video") {
      applyScreenVideoCodecPreferences(peer.pc, sender);
    }
  }
}

export function applyProfileToScreenSenders(
  peer: PeerLocalScreenContext,
  profile: ScreenShareProfile,
): void {
  if (peer.pc.signalingState === "closed") {
    return;
  }
  for (const sender of peer.screenSenders) {
    if (sender.track?.kind === "video") {
      void applyScreenVideoParameters(sender, profile);
    } else if (sender.track?.kind === "audio") {
      void applyScreenAudioParameters(sender);
    }
  }
}

export function collectScreenAudioOpusOptions(
  peer: PeerLocalScreenContext & PeerRemoteMediaContext,
): OpusSdpOptions {
  const mids = new Set<string>();
  const trackIds = new Set<string>(peer.screenAudioTrackIds);

  for (const entry of peer.remoteScreenStreams.values()) {
    for (const track of entry.audioTracks) {
      trackIds.add(track.id);
    }
  }
  for (const pendingTracks of peer.pendingScreenAudio.values()) {
    for (const track of pendingTracks) {
      trackIds.add(track.id);
    }
  }

  if (peer.pc.signalingState !== "closed") {
    const localAudioSenders = new Set(
      peer.screenSenders.filter((sender) => sender.track?.kind === "audio"),
    );
    for (const transceiver of peer.pc.getTransceivers()) {
      if (transceiver.mid === null) {
        continue;
      }
      if (
        localAudioSenders.has(transceiver.sender) ||
        trackIds.has(transceiver.receiver.track.id)
      ) {
        mids.add(transceiver.mid);
      }
    }
  }

  return { screenAudioMids: mids, screenAudioTrackIds: trackIds };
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
