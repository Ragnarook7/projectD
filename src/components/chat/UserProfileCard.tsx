import { useEffect, useRef, useState } from "react";
import { copyTextToClipboard } from "../../core/config/clipboard";
import { encodeInvitationToken } from "../../core/config/token";
import type { ByocConfig } from "../../core/config/types";
import type { Profile } from "../../core/supabase/types";
import { UserAvatar } from "./UserAvatar";

interface UserProfileCardProps {
  config: ByocConfig;
  profile: Profile;
  isSigningOut: boolean;
  onOpenSettings: () => void;
  onSignOut: () => Promise<void>;
}

export function UserProfileCard({
  config,
  profile,
  isSigningOut,
  onOpenSettings,
  onSignOut,
}: UserProfileCardProps) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopyToken() {
    try {
      await copyTextToClipboard(encodeInvitationToken(config));
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyStatus("idle");
      copyTimerRef.current = null;
    }, 2000);
  }

  return (
    <div className="border-t border-zinc-800 bg-zinc-950/60 p-3">
      {profile.banner_url && (
        <div className="-mx-3 -mt-3 mb-2.5 h-10 overflow-hidden border-b border-zinc-800">
          <img
            src={profile.banner_url}
            alt="Bannière"
            className="h-full w-full object-cover opacity-85"
          />
        </div>
      )}

      <div className="flex items-center gap-2.5">
        <div className="relative shrink-0">
          <UserAvatar username={profile.username} avatarUrl={profile.avatar_url} />
          <span className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-zinc-950 bg-emerald-400" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold text-white">{profile.username}</p>
            {profile.is_admin && (
              <span className="shrink-0 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                Admin
              </span>
            )}
          </div>
          <p className="text-[11px] text-emerald-400">En ligne</p>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Paramètres du profil"
          aria-label="Paramètres du profil"
          className="shrink-0 cursor-pointer rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
            <path
              fillRule="evenodd"
              d="M7.84 1.804A1 1 0 018.82 1h2.36a1 1 0 01.98.804l.331 1.652a6.993 6.993 0 011.929 1.115l1.598-.54a1 1 0 011.186.447l1.18 2.044a1 1 0 01-.205 1.251l-1.267 1.113a7.047 7.047 0 010 2.228l1.267 1.113a1 1 0 01.206 1.25l-1.18 2.045a1 1 0 01-1.187.447l-1.598-.54a6.993 6.993 0 01-1.929 1.115l-.33 1.652a1 1 0 01-.98.804H8.82a1 1 0 01-.98-.804l-.331-1.652a6.993 6.993 0 01-1.929-1.115l-1.598.54a1 1 0 01-1.186-.447l-1.18-2.044a1 1 0 01.205-1.251l1.267-1.114a7.05 7.05 0 010-2.227L1.821 7.773a1 1 0 01-.206-1.25l1.18-2.045a1 1 0 011.187-.447l1.598.54A6.993 6.993 0 017.51 3.456l.33-1.652zM10 13a3 3 0 100-6 3 3 0 000 6z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </div>

      <div className="mt-2.5 flex gap-1.5">
        <button
          type="button"
          onClick={() => void handleCopyToken()}
          className="flex-1 cursor-pointer rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-indigo-500/50 hover:text-white"
        >
          {copyStatus === "copied"
            ? "Jeton copié !"
            : copyStatus === "error"
              ? "Échec copie"
              : "Copier le jeton"}
        </button>
        <button
          type="button"
          disabled={isSigningOut}
          onClick={() => void onSignOut()}
          title="Se déconnecter"
          className="cursor-pointer rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-rose-500/50 hover:bg-rose-950/30 hover:text-rose-200 disabled:opacity-50"
        >
          {isSigningOut ? "..." : "Quitter"}
        </button>
      </div>
    </div>
  );
}
