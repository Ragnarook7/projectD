import { useEffect, useRef, useState } from "react";
import { copyTextToClipboard } from "../../core/config/clipboard";
import { encodeInvitationToken } from "../../core/config/token";
import type { ByocConfig } from "../../core/config/types";
import type { Profile } from "../../core/supabase/types";

interface UserProfileCardProps {
  config: ByocConfig;
  profile: Profile;
  isSigningOut: boolean;
  onSignOut: () => Promise<void>;
}

export function UserProfileCard({
  config,
  profile,
  isSigningOut,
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

  const initial = profile.username.trim().charAt(0).toUpperCase() || "?";

  return (
    <div className="border-t border-zinc-800 bg-zinc-950/60 p-3">
      <div className="flex items-center gap-2.5">
        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">
          {initial}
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
