import { useEffect, useState } from "react";
import { LoginScreen } from "./components/auth/LoginScreen";
import { ChatWorkspace } from "./components/chat/ChatWorkspace";
import { loadDevFallbackConfig, loadStoredConfig } from "./core/config/token";
import type { ByocConfig } from "./core/config/types";
import { restoreSession } from "./core/supabase/auth";
import type { Profile } from "./core/supabase/types";

type AppViewState =
  | { status: "checking" }
  | { status: "unauthenticated"; savedConfig: ByocConfig | null }
  | { status: "authenticated"; config: ByocConfig; profile: Profile };

function App() {
  const [viewState, setViewState] = useState<AppViewState>({ status: "checking" });

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const initialConfig = loadStoredConfig() ?? loadDevFallbackConfig();
      if (!initialConfig) {
        if (!cancelled) {
          setViewState({ status: "unauthenticated", savedConfig: null });
        }
        return;
      }

      const existingProfile = await restoreSession(initialConfig);
      if (cancelled) {
        return;
      }

      if (existingProfile) {
        setViewState({
          status: "authenticated",
          config: initialConfig,
          profile: existingProfile,
        });
      } else {
        setViewState({ status: "unauthenticated", savedConfig: initialConfig });
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  if (viewState.status === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100 select-none">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 px-10 py-8 text-center shadow-xl">
          <h1 className="text-3xl font-bold tracking-tight text-white">ProjectD</h1>
          <p className="mt-2 text-sm text-zinc-400">Vérification de la session...</p>
        </div>
      </main>
    );
  }

  if (viewState.status === "authenticated") {
    return (
      <ChatWorkspace
        config={viewState.config}
        profile={viewState.profile}
        onProfileUpdated={(updatedProfile) => {
          setViewState((prev) =>
            prev.status === "authenticated"
              ? { ...prev, profile: updatedProfile }
              : prev,
          );
        }}
        onDisconnected={() => {
          setViewState({
            status: "unauthenticated",
            savedConfig: loadStoredConfig() ?? loadDevFallbackConfig(),
          });
        }}
      />
    );
  }

  return (
    <LoginScreen
      savedConfig={viewState.savedConfig}
      onAuthenticated={(config, profile) => {
        setViewState({ status: "authenticated", config, profile });
      }}
    />
  );
}

export default App;
