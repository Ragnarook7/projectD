import { useEffect, useRef, useState } from "react";
import { encodeInvitationToken } from "../../core/config/token";
import type { ByocConfig } from "../../core/config/types";
import { signOutServer } from "../../core/supabase/auth";
import type { Profile } from "../../core/supabase/types";

interface ConnectedHomeProps {
  config: ByocConfig;
  profile: Profile;
  onDisconnected: () => void;
}

function getHostnameLabel(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  document.body.removeChild(textarea);
  if (!copied) {
    throw new Error("Impossible de copier dans le presse-papiers.");
  }
}

export function ConnectedHome({ config, profile, onDisconnected }: ConnectedHomeProps) {
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopyInviteToken() {
    setCopyError(null);
    try {
      const token = encodeInvitationToken(config);
      await copyTextToClipboard(token);
      setCopyFeedback("Jeton d'invitation copié !");
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopyFeedback(null);
        copyTimerRef.current = null;
      }, 2500);
    } catch {
      setCopyError("Échec de la copie dans le presse-papiers.");
    }
  }

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await signOutServer(config);
      onDisconnected();
    } finally {
      setIsSigningOut(false);
    }
  }

  const initial = profile.username.trim().charAt(0).toUpperCase() || "?";

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100">
      <section className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 shadow-2xl">
        <header className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <h1 className="text-2xl font-bold tracking-tight text-white">ProjectD</h1>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Connecté
          </span>
        </header>

        <div className="my-6 flex items-center gap-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-lg font-bold text-white">
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-base font-semibold text-white">
                {profile.username}
              </p>
              {profile.is_admin && (
                <span className="inline-flex items-center rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
                  Administrateur
                </span>
              )}
            </div>
            <p className="mt-1 truncate font-mono text-xs text-zinc-400">
              {getHostnameLabel(config.supabaseUrl)}
            </p>
          </div>
        </div>

        {copyFeedback !== null && (
          <p className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-3.5 py-2 text-center text-xs font-medium text-emerald-300">
            {copyFeedback}
          </p>
        )}

        {copyError !== null && (
          <p className="mb-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2 text-center text-xs font-medium text-rose-200">
            {copyError}
          </p>
        )}

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={handleCopyInviteToken}
            className="w-full cursor-pointer rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 focus:ring-2 focus:ring-indigo-400 focus:outline-none"
          >
            Copier le jeton d&apos;invitation
          </button>

          <button
            type="button"
            disabled={isSigningOut}
            onClick={handleSignOut}
            className="w-full cursor-pointer rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-rose-500/50 hover:bg-rose-950/30 hover:text-rose-200 focus:ring-2 focus:ring-zinc-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSigningOut ? "Déconnexion..." : "Se déconnecter"}
          </button>
        </div>
      </section>
    </main>
  );
}
