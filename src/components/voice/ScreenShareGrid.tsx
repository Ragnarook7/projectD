import type {
  ScreenShareStream,
  StreamDiagnosticStats,
} from "../../core/webrtc/types";
import { ScreenShareTile } from "./ScreenShareTile";

export type StreamLayoutMode = "split" | "focus" | "chat";

interface ScreenShareGridProps {
  streams: ScreenShareStream[];
  isDeafened: boolean;
  outputDeviceId: string;
  sinkIdSupported: boolean;
  layout: Exclude<StreamLayoutMode, "chat">;
  onChangeLayout: (next: StreamLayoutMode) => void;
  getStreamStats: (share: ScreenShareStream) => Promise<StreamDiagnosticStats | null>;
}

function getGridColumnsClass(count: number): string {
  if (count <= 1) {
    return "grid-cols-1";
  }
  if (count === 2) {
    return "grid-cols-1 lg:grid-cols-2";
  }
  return "grid-cols-1 md:grid-cols-2 xl:grid-cols-3";
}

export function ScreenShareGrid({
  streams,
  isDeafened,
  outputDeviceId,
  sinkIdSupported,
  layout,
  onChangeLayout,
  getStreamStats,
}: ScreenShareGridProps) {
  return (
    <section
      aria-label="Partages d'écran en direct"
      className={`flex min-h-0 flex-col bg-zinc-950 ${
        layout === "focus"
          ? "flex-1"
          : "min-h-[240px] flex-[3] border-b border-zinc-800"
      }`}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/60 px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
            EN DIRECT
          </span>
          <span className="text-xs font-medium text-zinc-300">
            {streams.length} partage{streams.length > 1 ? "s" : ""} d&apos;écran
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
          <button
            type="button"
            onClick={() => onChangeLayout("split")}
            className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition ${
              layout === "split"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Stream + Chat
          </button>
          <button
            type="button"
            onClick={() => onChangeLayout("focus")}
            className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition ${
              layout === "focus"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Focus
          </button>
          <button
            type="button"
            onClick={() => onChangeLayout("chat")}
            className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 transition hover:text-zinc-200"
          >
            Masquer
          </button>
        </div>
      </div>

      <div
        className={`grid min-h-0 flex-1 gap-3 overflow-y-auto p-3 ${getGridColumnsClass(streams.length)}`}
      >
        {streams.map((share) => (
          <ScreenShareTile
            key={share.id}
            share={share}
            isDeafened={isDeafened}
            outputDeviceId={outputDeviceId}
            sinkIdSupported={sinkIdSupported}
            getStreamStats={getStreamStats}
          />
        ))}
      </div>
    </section>
  );
}
