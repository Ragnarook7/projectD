import { useEffect, useRef, useState } from "react";
import type {
  ScreenShareStream,
  StreamDiagnosticStats,
} from "../../core/webrtc/types";
import { UserAvatar } from "../chat/UserAvatar";
import { StreamStatsBadge } from "./StreamStatsBadge";

interface ScreenShareTileProps {
  share: ScreenShareStream;
  isDeafened: boolean;
  outputDeviceId: string;
  sinkIdSupported: boolean;
  getStreamStats: (share: ScreenShareStream) => Promise<StreamDiagnosticStats | null>;
}

type FullscreenCapableElement = HTMLDivElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenCapableDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type SinkIdCapableAudioElement = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

export function ScreenShareTile({
  share,
  isDeafened,
  outputDeviceId,
  sinkIdSupported,
  getStreamStats,
}: ScreenShareTileProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [volumePercent, setVolumePercent] = useState(100);
  const [isStreamMuted, setIsStreamMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const effectiveAudioMuted =
    share.isLocal || isDeafened || isStreamMuted || volumePercent === 0;

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) {
      return;
    }
    videoEl.srcObject = share.stream;
    void videoEl.play().catch((err) => console.warn("[screen-video] play() failed:", err));
    return () => {
      videoEl.pause();
      if (videoEl.srcObject === share.stream) {
        videoEl.srcObject = null;
      }
    };
  }, [share.stream, share.videoTrackId]);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) {
      return;
    }
    const streamAudio = share.isLocal ? null : share.audioStream;
    if (!streamAudio) {
      audioEl.pause();
      audioEl.srcObject = null;
      return;
    }
    audioEl.srcObject = streamAudio;
    audioEl.volume = Math.min(1, Math.max(0, volumePercent / 100));
    audioEl.muted = effectiveAudioMuted;
    void audioEl.play().catch((err) => console.warn("[screen-audio] play() failed:", err));
    return () => {
      audioEl.pause();
      if (audioEl.srcObject === streamAudio) {
        audioEl.srcObject = null;
      }
    };
  }, [share.isLocal, share.audioStream, share.audioTrackId]);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) {
      return;
    }
    audioEl.volume = Math.min(1, Math.max(0, volumePercent / 100));
    audioEl.muted = effectiveAudioMuted;
    if (!effectiveAudioMuted && audioEl.paused && audioEl.srcObject) {
      void audioEl.play().catch((err) => console.warn("[screen-audio] resume play() failed:", err));
    }
  }, [volumePercent, effectiveAudioMuted]);

  useEffect(() => {
    if (share.isLocal || !sinkIdSupported) {
      return;
    }
    const audioEl = audioRef.current as SinkIdCapableAudioElement | null;
    if (!audioEl || typeof audioEl.setSinkId !== "function") {
      return;
    }
    void audioEl.setSinkId(outputDeviceId || "default").catch(() => undefined);
  }, [share.isLocal, share.audioStream, sinkIdSupported, outputDeviceId]);

  useEffect(() => {
    const doc = document as FullscreenCapableDocument;
    const handleFullscreenChange = () => {
      const current = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
      setIsFullscreen(current !== null && current === containerRef.current);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
    };
  }, []);

  async function handleToggleFullscreen() {
    const doc = document as FullscreenCapableDocument;
    const target = containerRef.current as FullscreenCapableElement | null;
    if (!target) {
      return;
    }
    const current = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
    try {
      if (current === target) {
        if (typeof doc.exitFullscreen === "function") await doc.exitFullscreen();
        else if (typeof doc.webkitExitFullscreen === "function") await doc.webkitExitFullscreen();
      } else if (typeof target.requestFullscreen === "function") {
        await target.requestFullscreen();
      } else if (typeof target.webkitRequestFullscreen === "function") {
        await target.webkitRequestFullscreen();
      }
    } catch {
      // Ignore les refus plein écran liés au moteur WebView
    }
  }

  return (
    <div
      ref={containerRef}
      className="group relative flex min-h-0 w-full flex-col overflow-hidden rounded-xl border border-zinc-800 bg-black shadow-lg"
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="h-full w-full flex-1 bg-black object-contain"
      />
      {!share.isLocal && (
        <audio
          ref={audioRef}
          autoPlay
          playsInline
          muted={effectiveAudioMuted}
        />
      )}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <UserAvatar username={share.username} avatarUrl={share.avatarUrl} sizeClass="h-6 w-6" textSizeClass="text-[11px]" />
          <span className="truncate text-xs font-semibold text-white drop-shadow">
            {share.username}
            {share.isLocal ? " (Vous)" : ""}
          </span>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase shadow">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
            EN DIRECT
          </span>
          <StreamStatsBadge share={share} getStreamStats={getStreamStats} />
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {share.isLocal ? (
            <span className="text-[11px] font-medium text-zinc-300">Aperçu local (muet)</span>
          ) : !share.hasAudio ? (
            <span className="text-[11px] font-medium text-zinc-400">Sans audio de partage</span>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setIsStreamMuted((prev) => !prev)}
                title={isStreamMuted ? "Activer le son du stream" : "Couper le son du stream"}
                aria-label={isStreamMuted ? "Activer le son du stream" : "Couper le son du stream"}
                className="cursor-pointer rounded p-1 text-zinc-200 transition hover:bg-white/10 hover:text-white"
              >
                {effectiveAudioMuted ? (
                  <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 text-rose-400">
                    <path d="M9.547 3.062A.75.75 0 0110 3.75v12.5a.75.75 0 01-1.264.546L4.703 13H3.167a.75.75 0 01-.7-.48A6.985 6.985 0 012 10c0-.887.165-1.737.468-2.52a.75.75 0 01.7-.48h1.535l4.033-3.796a.75.75 0 01.811-.142zM13.28 7.22a.75.75 0 10-1.06 1.06L13.94 10l-1.72 1.72a.75.75 0 101.06 1.06L15 11.06l1.72 1.72a.75.75 0 101.06-1.06L16.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L15 8.94l-1.72-1.72z" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                    <path d="M10 3.75a.75.75 0 00-1.264-.546L4.703 7H3.167a.75.75 0 00-.7.48A6.985 6.985 0 002 10c0 .887.165 1.737.468 2.52.111.29.39.48.7.48h1.535l4.033 3.796A.75.75 0 0010 16.25V3.75z" />
                    <path d="M13.28 6.22a.75.75 0 011.06 0 5.34 5.34 0 010 7.56.75.75 0 11-1.06-1.06 3.84 3.84 0 000-5.44.75.75 0 010-1.06z" />
                  </svg>
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={isStreamMuted ? 0 : volumePercent}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setVolumePercent(next);
                  if (next > 0 && isStreamMuted) setIsStreamMuted(false);
                }}
                aria-label={`Volume du stream de ${share.username}`}
                className="h-1.5 w-24 cursor-pointer accent-indigo-500"
              />
              <span className="w-8 text-[10px] font-medium text-zinc-300 tabular-nums">
                {isDeafened ? "Sourd" : `${isStreamMuted ? 0 : volumePercent}%`}
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleToggleFullscreen()}
          title={isFullscreen ? "Quitter le plein écran" : "Plein écran"}
          aria-label={isFullscreen ? "Quitter le plein écran" : "Plein écran"}
          className="cursor-pointer rounded-md border border-white/15 bg-black/50 p-1.5 text-zinc-200 transition hover:bg-white/15 hover:text-white"
        >
          {isFullscreen ? (
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
              <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L7.44 8.5H5a.75.75 0 000 1.5h4.25A.75.75 0 0010 9.25V5a.75.75 0 00-1.5 0v2.44L6.28 5.22zM13.72 14.78a.75.75 0 001.06-1.06L12.56 11.5H15a.75.75 0 000-1.5h-4.25a.75.75 0 00-.75.75V15a.75.75 0 001.5 0v-2.44l2.22 2.22z" />
            </svg>
          ) : (
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
              <path d="M13.28 7.78l3.22-3.22v2.69a.75.75 0 001.5 0v-4.5a.75.75 0 00-.75-.75h-4.5a.75.75 0 000 1.5h2.69l-3.22 3.22a.75.75 0 001.06 1.06zM2 17.25v-4.5a.75.75 0 011.5 0v2.69l3.22-3.22a.75.75 0 011.06 1.06L4.56 16.5h2.69a.75.75 0 010 1.5h-4.5a.75.75 0 01-.75-.75z" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}
