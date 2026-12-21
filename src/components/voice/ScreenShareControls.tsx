import type { ScreenShareProfile } from "../../core/webrtc/types";

interface ScreenShareControlsProps {
  disabled: boolean;
  isScreenSharing: boolean;
  isStartingScreenShare: boolean;
  screenShareProfile: ScreenShareProfile;
  onToggleScreenShare: () => Promise<void>;
  onChangeProfile: (profile: ScreenShareProfile) => void;
}

export function ScreenShareControls({
  disabled,
  isScreenSharing,
  isStartingScreenShare,
  screenShareProfile,
  onToggleScreenShare,
  onChangeProfile,
}: ScreenShareControlsProps) {
  return (
    <div className="mt-2 space-y-1.5">
      <button
        type="button"
        disabled={disabled}
        onClick={() => void onToggleScreenShare()}
        className={`flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
          isScreenSharing
            ? "border-rose-500/60 bg-rose-950/60 text-rose-200 hover:bg-rose-900/70"
            : "border-indigo-500/40 bg-indigo-950/40 text-indigo-200 hover:bg-indigo-900/50 hover:text-white"
        }`}
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 shrink-0">
          <path d="M2 4.25A2.25 2.25 0 014.25 2h11.5A2.25 2.25 0 0118 4.25v8.5A2.25 2.25 0 0115.75 15h-3.105a3.501 3.501 0 001.1 1.677A.75.75 0 0113.26 18H6.74a.75.75 0 01-.484-1.323A3.501 3.501 0 007.355 15H4.25A2.25 2.25 0 012 12.75v-8.5z" />
        </svg>
        <span>
          {isStartingScreenShare
            ? "Ouverture du sélecteur..."
            : isScreenSharing
              ? "Arrêter le partage"
              : "Partager l'écran"}
        </span>
      </button>

      <div
        role="group"
        aria-label="Profil de partage d'écran"
        className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 p-0.5"
      >
        <button
          type="button"
          onClick={() => onChangeProfile("motion")}
          className={`cursor-pointer rounded-md px-1.5 py-1 text-[10px] font-medium transition ${
            screenShareProfile === "motion"
              ? "bg-indigo-600 text-white"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          Jeu (60 fps)
        </button>
        <button
          type="button"
          onClick={() => onChangeProfile("detail")}
          className={`cursor-pointer rounded-md px-1.5 py-1 text-[10px] font-medium transition ${
            screenShareProfile === "detail"
              ? "bg-indigo-600 text-white"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          Texte (net)
        </button>
      </div>
    </div>
  );
}
