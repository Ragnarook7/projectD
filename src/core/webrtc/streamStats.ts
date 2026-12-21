import type { ScreenShareStream, StreamDiagnosticStats } from "./types";

interface PreviousVideoSample {
  timestampMs: number;
  bytes: number;
  frames: number;
  packetsLost: number;
  packetsCount: number;
}

type VideoRtpReport = RTCStats & {
  kind?: string;
  mediaType?: string;
  codecId?: string;
  ssrc?: number;
  trackIdentifier?: string;
  frameWidth?: number;
  frameHeight?: number;
  framesPerSecond?: number;
  framesDecoded?: number;
  framesEncoded?: number;
  bytesReceived?: number;
  bytesSent?: number;
  packetsLost?: number;
  packetsReceived?: number;
  packetsSent?: number;
};

type RemoteInboundReport = RTCStats & {
  localId?: string;
  ssrc?: number;
  packetsLost?: number;
  fractionLost?: number;
};

type CodecReport = RTCStats & { mimeType?: string };

function formatCodecLabel(mimeType: string | undefined): string | null {
  if (!mimeType) return null;
  const slashIdx = mimeType.indexOf("/");
  return (slashIdx >= 0 ? mimeType.slice(slashIdx + 1) : mimeType).trim().toUpperCase() || null;
}

function findCodecLabel(stats: RTCStatsReport, codecId: string | undefined): string | null {
  if (!codecId) return null;
  const codec = stats.get(codecId) as CodecReport | undefined;
  return codec ? formatCodecLabel(codec.mimeType) : null;
}

function readTrackDimensions(stream: MediaStream) {
  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack || typeof videoTrack.getSettings !== "function") {
    return { width: null, height: null, fps: null };
  }
  const settings = videoTrack.getSettings();
  return {
    width: typeof settings.width === "number" ? settings.width : null,
    height: typeof settings.height === "number" ? settings.height : null,
    fps: typeof settings.frameRate === "number" ? Math.round(settings.frameRate) : null,
  };
}

function pickVideoReport(
  stats: RTCStatsReport,
  reportType: "inbound-rtp" | "outbound-rtp",
  videoTrackId: string | null,
): VideoRtpReport | null {
  let fallback: VideoRtpReport | null = null;
  for (const raw of stats.values()) {
    if (raw.type !== reportType) continue;
    const candidate = raw as VideoRtpReport;
    if (candidate.kind !== "video" && candidate.mediaType !== "video") continue;
    if (videoTrackId && candidate.trackIdentifier === videoTrackId) return candidate;
    if (!fallback) fallback = candidate;
  }
  return fallback;
}

function findRemoteInboundLoss(stats: RTCStatsReport, outbound: VideoRtpReport) {
  for (const raw of stats.values()) {
    if (raw.type !== "remote-inbound-rtp") continue;
    const report = raw as RemoteInboundReport;
    if (report.localId === outbound.id || (outbound.ssrc !== undefined && report.ssrc === outbound.ssrc)) {
      return {
        packetsLost: typeof report.packetsLost === "number" ? Math.max(0, report.packetsLost) : null,
        fractionLost: typeof report.fractionLost === "number" ? Math.max(0, report.fractionLost) : null,
      };
    }
  }
  return { packetsLost: null, fractionLost: null };
}

function computeIntervalRates(
  prev: PreviousVideoSample | undefined,
  nowMs: number,
  bytes: number,
  frames: number,
  reportedFps: number | undefined,
): { bitrateMbps: number | null; fps: number | null } {
  const fpsBase = typeof reportedFps === "number" ? Math.round(reportedFps) : null;
  if (!prev || nowMs <= prev.timestampMs) return { bitrateMbps: null, fps: fpsBase };
  const dtSec = (nowMs - prev.timestampMs) / 1000;
  if (dtSec <= 0) return { bitrateMbps: null, fps: fpsBase };
  const rawMbps = Math.max(0, ((bytes - prev.bytes) * 8) / (dtSec * 1_000_000));
  return {
    bitrateMbps: Math.round(rawMbps * 100) / 100,
    fps: fpsBase ?? Math.max(0, Math.round((frames - prev.frames) / dtSec)),
  };
}

export class StreamStatsCollector {
  private readonly previousSamples = new Map<string, PreviousVideoSample>();

  clearAll(): void {
    this.previousSamples.clear();
  }

  async readStats(params: {
    share: ScreenShareStream;
    pc: RTCPeerConnection | null;
  }): Promise<StreamDiagnosticStats> {
    const { share, pc } = params;
    const audioTracks = share.audioStream ? share.audioStream.getAudioTracks() : share.stream.getAudioTracks();
    const audioState: "actif" | "absent" = audioTracks.some((t) => t.readyState === "live") ? "actif" : "absent";
    const fallbackDims = readTrackDimensions(share.stream);
    const empty: StreamDiagnosticStats = {
      width: fallbackDims.width,
      height: fallbackDims.height,
      fps: fallbackDims.fps,
      bitrateMbps: null,
      videoCodec: null,
      packetLossPercent: null,
      packetsLost: null,
      audioState,
    };
    if (!pc || pc.signalingState === "closed") return empty;

    const stats = await pc.getStats();
    const video = pickVideoReport(stats, share.isLocal ? "outbound-rtp" : "inbound-rtp", share.videoTrackId);
    if (!video) return empty;

    const bytes = share.isLocal ? (video.bytesSent ?? 0) : (video.bytesReceived ?? 0);
    const frames = share.isLocal ? (video.framesEncoded ?? 0) : (video.framesDecoded ?? 0);
    const prev = this.previousSamples.get(share.id);
    const { bitrateMbps, fps } = computeIntervalRates(prev, video.timestamp, bytes, frames, video.framesPerSecond);

    let packetsLost: number | null = null;
    let packetLossPercent: number | null = null;
    let packetsCount = video.packetsSent ?? 0;

    if (share.isLocal) {
      const remoteLoss = findRemoteInboundLoss(stats, video);
      packetsLost = remoteLoss.packetsLost;
      if (remoteLoss.fractionLost !== null) {
        packetLossPercent = Math.round(remoteLoss.fractionLost * 1000) / 10;
      }
    } else {
      const totalLost = Math.max(0, video.packetsLost ?? 0);
      const totalRecv = Math.max(0, video.packetsReceived ?? 0);
      packetsLost = totalLost;
      packetsCount = totalRecv;
      if (prev && video.timestamp > prev.timestampMs) {
        const lostDelta = Math.max(0, totalLost - prev.packetsLost);
        const totalDelta = lostDelta + Math.max(0, totalRecv - prev.packetsCount);
        packetLossPercent = totalDelta > 0 ? Math.round((lostDelta / totalDelta) * 1000) / 10 : 0;
      }
    }

    this.previousSamples.set(share.id, {
      timestampMs: video.timestamp,
      bytes,
      frames,
      packetsLost: packetsLost ?? 0,
      packetsCount,
    });

    return {
      width: typeof video.frameWidth === "number" ? video.frameWidth : fallbackDims.width,
      height: typeof video.frameHeight === "number" ? video.frameHeight : fallbackDims.height,
      fps: fps ?? fallbackDims.fps,
      bitrateMbps,
      videoCodec: findCodecLabel(stats, video.codecId),
      packetLossPercent,
      packetsLost,
      audioState,
    };
  }
}
