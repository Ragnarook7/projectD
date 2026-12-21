import { useEffect, useState } from "react";
import type {
  ScreenShareStream,
  StreamDiagnosticStats,
} from "../../core/webrtc/types";

interface StreamStatsBadgeProps {
  share: ScreenShareStream;
  getStreamStats: (share: ScreenShareStream) => Promise<StreamDiagnosticStats | null>;
}

const STATS_POLL_INTERVAL_MS = 1000;

function formatResolution(stats: StreamDiagnosticStats | null): string {
  if (!stats || stats.width === null || stats.height === null) {
    return "—";
  }
  return `${stats.width}×${stats.height}`;
}

function formatFps(stats: StreamDiagnosticStats | null): string {
  if (!stats || stats.fps === null) {
    return "— fps";
  }
  return `${stats.fps} fps`;
}

function formatBitrate(stats: StreamDiagnosticStats | null): string {
  if (!stats || stats.bitrateMbps === null) {
    return "— Mbps";
  }
  return `${stats.bitrateMbps.toFixed(2)} Mbps`;
}

function formatLoss(stats: StreamDiagnosticStats | null): string {
  if (!stats || (stats.packetLossPercent === null && stats.packetsLost === null)) {
    return "—";
  }
  const pct = stats.packetLossPercent !== null ? `${stats.packetLossPercent.toFixed(1)}%` : "—";
  const count = stats.packetsLost !== null ? ` (${stats.packetsLost})` : "";
  return `${pct}${count}`;
}

export function StreamStatsBadge({ share, getStreamStats }: StreamStatsBadgeProps) {
  const [isOpen, setIsOpen] = useState(true);
  const [stats, setStats] = useState<StreamDiagnosticStats | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      const next = await getStreamStats(share);
      if (!cancelled) {
        setStats(next);
      }
    };
    void poll();
    const timerId = window.setInterval(() => {
      void poll();
    }, STATS_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [isOpen, share, getStreamStats]);

  const audioState: "actif" | "absent" =
    stats?.audioState ?? (share.hasAudio ? "actif" : "absent");

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        title="Afficher les diagnostics du stream"
        className="pointer-events-auto cursor-pointer rounded-md border border-white/15 bg-black/60 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-200 backdrop-blur-xs transition hover:bg-black/80 hover:text-white"
      >
        Stats
      </button>
    );
  }

  return (
    <div className="pointer-events-auto rounded-lg border border-white/15 bg-black/75 px-2 py-1.5 font-mono text-[10px] leading-tight text-zinc-200 shadow-lg backdrop-blur-xs">
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className="font-semibold tracking-wide text-zinc-300 uppercase">
          {share.isLocal ? "TX" : "RX"} · {stats?.videoCodec ?? "—"}
        </span>
        <button
          type="button"
          onClick={() => setIsOpen(false)}
          title="Replier les diagnostics"
          aria-label="Replier les diagnostics"
          className="cursor-pointer rounded px-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          ×
        </button>
      </div>
      <div className="space-y-0.5 tabular-nums">
        <div>
          {formatResolution(stats)} · {formatFps(stats)}
        </div>
        <div>
          {formatBitrate(stats)} · pertes {formatLoss(stats)}
        </div>
        <div className={audioState === "actif" ? "text-emerald-300" : "text-zinc-400"}>
          audio: {audioState}
        </div>
      </div>
    </div>
  );
}
