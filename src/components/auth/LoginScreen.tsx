import { useState, type FormEvent } from "react";
import { parseInvitationToken, saveStoredConfig } from "../../core/config/token";
import type { ByocConfig } from "../../core/config/types";
import { formatAuthError, joinServer } from "../../core/supabase/auth";
import type { Profile } from "../../core/supabase/types";

interface LoginScreenProps {
  savedConfig: ByocConfig | null;
  onAuthenticated: (config: ByocConfig, profile: Profile) => void;
}

function getHostnameLabel(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function LoginScreen({ savedConfig, onAuthenticated }: LoginScreenProps) {
  const [username, setUsername] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [editingToken, setEditingToken] = useState(savedConfig === null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const needsTokenInput = savedConfig === null || editingToken;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    let resolvedConfig: ByocConfig;
    try {
      resolvedConfig = needsTokenInput ? parseInvitationToken(inviteToken) : savedConfig;
    } catch (tokenError) {
      setErrorMessage(
        tokenError instanceof Error
          ? tokenError.message
          : "Le code d'invitation Base64 est invalide.",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const profile = await joinServer({
        config: resolvedConfig,
        username,
        password,
      });
      saveStoredConfig(resolvedConfig);
      onAuthenticated(resolvedConfig, profile);
    } catch (joinError) {
      setErrorMessage(formatAuthError(joinError));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100">
      <section className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 shadow-2xl">
        <header className="mb-6 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-white">ProjectD</h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Rejoindre un serveur privé via jeton d&apos;invitation
          </p>
        </header>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="username"
              className="mb-1.5 block text-xs font-semibold tracking-wide text-zinc-300 uppercase"
            >
              Pseudo
            </label>
            <input
              id="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="Ex. Alex"
              minLength={2}
              maxLength={32}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 focus:outline-none disabled:opacity-60"
            />
          </div>

          {needsTokenInput ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="invite-token"
                  className="block text-xs font-semibold tracking-wide text-zinc-300 uppercase"
                >
                  Code d&apos;invitation (jeton Base64)
                </label>
                {savedConfig !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingToken(false);
                      setErrorMessage(null);
                    }}
                    className="text-xs text-indigo-400 hover:text-indigo-300"
                  >
                    Annuler
                  </button>
                )}
              </div>
              <textarea
                id="invite-token"
                rows={3}
                value={inviteToken}
                onChange={(event) => setInviteToken(event.target.value)}
                placeholder="Collez ici le jeton Base64 du serveur..."
                spellCheck={false}
                disabled={isSubmitting}
                className="w-full resize-none rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder-zinc-500 transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 focus:outline-none disabled:opacity-60"
              />
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-medium text-emerald-300">
                  Serveur enregistré localement
                </p>
                <p className="truncate font-mono text-xs text-zinc-400">
                  {getHostnameLabel(savedConfig.supabaseUrl)}
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setEditingToken(true);
                  setErrorMessage(null);
                }}
                className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white disabled:opacity-50"
              >
                Changer
              </button>
            </div>
          )}

          <div>
            <label
              htmlFor="server-password"
              className="mb-1.5 block text-xs font-semibold tracking-wide text-zinc-300 uppercase"
            >
              Mot de passe du serveur
            </label>
            <div className="relative">
              <input
                id="server-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                disabled={isSubmitting}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 pr-20 pl-3.5 text-sm text-white placeholder-zinc-500 transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 focus:outline-none disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-2 my-1 rounded-lg px-2 text-xs font-medium text-zinc-400 transition hover:text-zinc-200"
              >
                {showPassword ? "Masquer" : "Afficher"}
              </button>
            </div>
          </div>

          {errorMessage !== null && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-sm text-rose-200"
            >
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full cursor-pointer rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-950/50 transition hover:bg-indigo-500 focus:ring-2 focus:ring-indigo-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Connexion en cours..." : "Rejoindre"}
          </button>
        </form>
      </section>
    </main>
  );
}
