import type { ManagedPeer } from "./peerNegotiation";
import type { VoicePeerState } from "./types";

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

export function buildPeerStates(peers: Iterable<ManagedPeer>): VoicePeerState[] {
  return Array.from(peers).map((peer) => ({
    userId: peer.member.userId,
    username: peer.member.username,
    avatarUrl: peer.member.avatarUrl,
    connectionState: peer.connectionState,
    rttMs: peer.rttMs,
    isMuted: peer.member.isMuted,
    isDeafened: peer.member.isDeafened,
    isScreenSharing: peer.member.isScreenSharing,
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
