import { useState } from "react";
import {
  MAX_P2P_PARTICIPANTS,
  type VoiceAudioDevice,
  type VoiceSessionSnapshot,
} from "../../core/webrtc/types";
import { AudioDeviceSelector } from "./AudioDeviceSelector";

interface VoiceControlPanelProps {
  snapshot: VoiceSessionSnapshot;
  inputDevices: VoiceAudioDevice[];
  outputDevices: VoiceAudioDevice[];
  sinkIdSupported: boolean;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleScreenShare: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onSelectInputDevice: (deviceId: string) => Promise<void>;
  onSelectOutputDevice: (deviceId: string) => Promise<void>;
  onRefreshDevices: () => Promise<void>;
  onClearError?: () => void;
}

function getLatencyBadgeClass(latencyMs: number): string {
  if (latencyMs < 80) {
    return "border-emerald-500/35 bg-emerald-500/15 text-emerald-300";
  }
  if (latencyMs < 180) {
    return "border-amber-500/35 bg-amber-500/15 text-amber-300";
  }
  return "border-rose-500/35 bg-rose-500/15 text-rose-300";
}

function getStatusLabel(snapshot: VoiceSessionSnapshot): string {
  if (snapshot.phase === "acquiring_media") {
    return "Accès micro...";
  }
  if (snapshot.phase === "connecting") {
    return "Connexion...";
  }
  if (snapshot.phase === "error") {
    return "Erreur vocale";
  }
  const hasFailedPeer = snapshot.peers.some(
    (peer) => peer.connectionState === "failed" || peer.connectionState === "disconnected",
  );
  if (hasFailedPeer) {
    return "Connexion instable";
  }
  const hasNegotiatingPeer = snapshot.peers.some(
    (peer) => peer.connectionState === "new" || peer.connectionState === "connecting",
  );
  if (hasNegotiatingPeer && snapshot.peers.every((peer) => peer.connectionState !== "connected")) {
    return "Négociation P2P...";
  }
  return "Voix connectée";
}

export function VoiceControlPanel({
  snapshot,
  inputDevices,
  outputDevices,
  sinkIdSupported,
  onToggleMute,
  onToggleDeafen,
  onToggleScreenShare,
  onDisconnect,
  onSelectInputDevice,
  onSelectOutputDevice,
  onRefreshDevices,
  onClearError,
}: VoiceControlPanelProps) {
  const [isDeviceMenuOpen, setIsDeviceMenuOpen] = useState(false);

  if (snapshot.phase === "disconnected") {
    return null;
  }

  if (snapshot.phase === "error") {
    return (
      <div className="border-t border-rose-500/30 bg-rose-950/35 px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-rose-300">
              {snapshot.channelName ?? "Salon vocal"}
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-rose-200/90">
              {snapshot.errorMessage ?? "Connexion vocale impossible."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onDisconnect()}
            className="shrink-0 cursor-pointer rounded-md border border-rose-500/40 bg-rose-950/60 px-2 py-1 text-[11px] font-medium text-rose-200 transition hover:bg-rose-900/70"
          >
            Fermer
          </button>
        </div>
      </div>
    );
  }

  const statusLabel = getStatusLabel(snapshot);
  const statusDotClass =
    snapshot.phase === "connected" ? "bg-emerald-400" : "bg-amber-400 animate-pulse";
  const participantCount = snapshot.peers.length + 1;

  return (
    <div className="relative border-t border-zinc-800 bg-zinc-950/85 px-3 py-2.5">
      {isDeviceMenuOpen && (
        <div className="absolute right-2 bottom-full left-2 z-30 mb-1.5 rounded-xl border border-zinc-700 bg-zinc-900 p-3 shadow-2xl">
          <AudioDeviceSelector
            compact
            inputs={inputDevices}
            outputs={outputDevices}
            selectedInputDeviceId={snapshot.selectedInputDeviceId}
            selectedOutputDeviceId={snapshot.selectedOutputDeviceId}
            sinkIdSupported={sinkIdSupported}
            onSelectInput={onSelectInputDevice}
            onSelectOutput={onSelectOutputDevice}
            onRefreshDevices={onRefreshDevices}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`} />
          <span className="truncate text-xs font-semibold text-emerald-300">
            {statusLabel}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {snapshot.latencyMs !== null ? (
            <span
              title="Latence P2P moyenne"
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getLatencyBadgeClass(snapshot.latencyMs)}`}
            >
              {snapshot.latencyMs} ms
            </span>
          ) : (
            <span className="rounded border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
              P2P {participantCount}/{MAX_P2P_PARTICIPANTS}
            </span>
          )}
        </div>
      </div>

      <p className="mt-0.5 truncate text-[11px] text-zinc-400">
        {snapshot.channelName ?? "Salon vocal"} · Opus 48 kHz
      </p>

      {snapshot.errorMessage !== null && (
        <div className="mt-1.5 flex items-start justify-between gap-1.5 rounded-lg border border-rose-500/35 bg-rose-950/40 px-2 py-1 text-[11px] text-rose-200">
          <span className="min-w-0 break-words">{snapshot.errorMessage}</span>
          {onClearError && (
            <button type="button" onClick={onClearError} className="shrink-0 cursor-pointer text-rose-300 hover:text-white">
              ✕
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        disabled={snapshot.phase !== "connected" || snapshot.isStartingScreenShare}
        onClick={() => void onToggleScreenShare()}
        className={`mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
          snapshot.isScreenSharing
            ? "border-rose-500/60 bg-rose-950/60 text-rose-200 hover:bg-rose-900/70"
            : "border-indigo-500/40 bg-indigo-950/40 text-indigo-200 hover:bg-indigo-900/50 hover:text-white"
        }`}
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 shrink-0">
          <path d="M2 4.25A2.25 2.25 0 014.25 2h11.5A2.25 2.25 0 0118 4.25v8.5A2.25 2.25 0 0115.75 15h-3.105a3.501 3.501 0 001.1 1.677A.75.75 0 0113.26 18H6.74a.75.75 0 01-.484-1.323A3.501 3.501 0 007.355 15H4.25A2.25 2.25 0 012 12.75v-8.5z" />
        </svg>
        <span>
          {snapshot.isStartingScreenShare
            ? "Ouverture du sélecteur..."
            : snapshot.isScreenSharing
              ? "Arrêter le partage"
              : "Partager l'écran"}
        </span>
      </button>

      <div className="mt-1.5 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleMute}
          title={snapshot.isMuted ? "Activer le microphone" : "Couper le microphone"}
          aria-label={snapshot.isMuted ? "Activer le micro" : "Couper le micro"}
          className={`flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
            snapshot.isMuted
              ? "border-rose-500/50 bg-rose-950/60 text-rose-200 hover:bg-rose-900/60"
              : "border-zinc-700/80 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white"
          }`}
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 shrink-0">
            <path d="M7 4a3 3 0 016 0v6a3 3 0 11-6 0V4z" />
            <path d="M5.5 9.643a.75.75 0 00-1.5 0V10c0 3.06 2.29 5.585 5.25 5.954V17.5h-1.5a.75.75 0 000 1.5h4.5a.75.75 0 000-1.5h-1.5v-1.546A6.001 6.001 0 0016 10v-.357a.75.75 0 00-1.5 0V10a4.5 4.5 0 01-9 0v-.357z" />
          </svg>
          <span>{snapshot.isMuted ? "Muet" : "Micro"}</span>
        </button>

        <button
          type="button"
          onClick={onToggleDeafen}
          title={snapshot.isDeafened ? "Activer le casque" : "Couper le casque"}
          aria-label={snapshot.isDeafened ? "Activer le casque" : "Couper le casque"}
          className={`flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
            snapshot.isDeafened
              ? "border-rose-500/50 bg-rose-950/60 text-rose-200 hover:bg-rose-900/60"
              : "border-zinc-700/80 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white"
          }`}
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 shrink-0">
            <path d="M10 3a7 7 0 00-7 7v3.25A2.75 2.75 0 005.75 16h.5A1.75 1.75 0 008 14.25v-2.5A1.75 1.75 0 006.25 10H4.5a5.5 5.5 0 0111 0h-1.75A1.75 1.75 0 0012 11.75v2.5A1.75 1.75 0 0013.75 16h.5A2.75 2.75 0 0017 13.25V10a7 7 0 00-7-7z" />
          </svg>
          <span>{snapshot.isDeafened ? "Sourd" : "Casque"}</span>
        </button>

        <button
          type="button"
          onClick={() => setIsDeviceMenuOpen((prev) => !prev)}
          title="Périphériques audio"
          aria-label="Périphériques audio"
          className={`cursor-pointer rounded-lg border p-1.5 transition ${isDeviceMenuOpen ? "border-indigo-500/60 bg-indigo-950/60 text-indigo-200" : "border-zinc-700/80 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"}`}
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
            <path d="M10 3.75a2 2 0 10-4 0 2 2 0 004 0zM17.25 4.5a.75.75 0 000-1.5h-5.5a.75.75 0 000 1.5h5.5zM5 3.75a.75.75 0 01-.75.75h-1.5a.75.75 0 010-1.5h1.5a.75.75 0 01.75.75zM4.25 17a.75.75 0 000-1.5h-1.5a.75.75 0 000 1.5h1.5zM17.25 17a.75.75 0 000-1.5h-5.5a.75.75 0 000 1.5h5.5zM9 10a.75.75 0 01-.75.75h-5.5a.75.75 0 010-1.5h5.5A.75.75 0 019 10zM17.25 10.75a.75.75 0 000-1.5h-1.5a.75.75 0 000 1.5h1.5zM14 10a2 2 0 10-4 0 2 2 0 004 0zM10 16.25a2 2 0 10-4 0 2 2 0 004 0z" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => void onDisconnect()}
          title="Déconnecter du salon vocal"
          aria-label="Déconnecter"
          className="cursor-pointer rounded-lg border border-rose-500/40 bg-rose-950/50 p-1.5 text-rose-300 transition hover:bg-rose-600 hover:text-white"
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
            <path fillRule="evenodd" d="M3.28 2.22a.75.75 0 00-1.06 1.06l14.5 14.5a.75.75 0 101.06-1.06L14.5 13.44V13a1 1 0 00-1-1h-2.19l-.72-.72H13a2.5 2.5 0 012.5 2.5v1.69l-3.06-3.06-.06-.06-4.94-4.94L3.28 2.22zM10 4.5a7.96 7.96 0 00-3.36.74l1.18 1.18A6.5 6.5 0 0116.5 10c0 .7-.11 1.38-.31 2.02l1.2 1.2A7.96 7.96 0 0018 10a8 8 0 00-8-5.5zM3.5 10c0-.96.21-1.88.58-2.7l-1.15-1.15A7.97 7.97 0 002 10c0 1.98.72 3.8 1.91 5.2a.75.75 0 001.13-.98A6.47 6.47 0 013.5 10z" clipRule="evenodd" />
          </svg>
        </button>
      </div>
    </div>
  );
}
