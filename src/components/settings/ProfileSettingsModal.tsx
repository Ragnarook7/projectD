import { useEffect, useState } from "react";
import type { AppSupabaseClient } from "../../core/supabase/client";
import type { Profile } from "../../core/supabase/types";
import type { VoiceAudioDevice } from "../../core/webrtc/types";
import { AudioDeviceSelector } from "../voice/AudioDeviceSelector";
import { ProfileAppearanceForm } from "./ProfileAppearanceForm";

interface ProfileSettingsModalProps {
  client: AppSupabaseClient;
  profile: Profile;
  inputDevices: VoiceAudioDevice[];
  outputDevices: VoiceAudioDevice[];
  selectedInputDeviceId: string;
  selectedOutputDeviceId: string;
  sinkIdSupported: boolean;
  isMuted?: boolean;
  isDeafened?: boolean;
  onSelectInputDevice: (deviceId: string) => Promise<void>;
  onSelectOutputDevice: (deviceId: string) => Promise<void>;
  onRefreshDevices: () => Promise<void>;
  onClose: () => void;
  onProfileUpdated: (updated: Profile) => void;
}

export function ProfileSettingsModal({
  client,
  profile,
  inputDevices,
  outputDevices,
  selectedInputDeviceId,
  selectedOutputDeviceId,
  sinkIdSupported,
  isMuted = false,
  isDeafened = false,
  onSelectInputDevice,
  onSelectOutputDevice,
  onRefreshDevices,
  onClose,
  onProfileUpdated,
}: ProfileSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"profile" | "audio">("profile");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSaving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSaving, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paramètres"
      onClick={() => !isSaving && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/60 px-4 py-2.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setActiveTab("profile")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "profile"
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              Profil
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setActiveTab("audio")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "audio"
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              Audio &amp; Périphériques
            </button>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Fermer"
            className="cursor-pointer rounded-lg px-2 py-1 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-white disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        {activeTab === "profile" ? (
          <ProfileAppearanceForm
            client={client}
            profile={profile}
            isSaving={isSaving}
            onSavingChange={setIsSaving}
            onClose={onClose}
            onProfileUpdated={onProfileUpdated}
          />
        ) : (
          <div className="p-6">
            <AudioDeviceSelector
              inputs={inputDevices}
              outputs={outputDevices}
              selectedInputDeviceId={selectedInputDeviceId}
              selectedOutputDeviceId={selectedOutputDeviceId}
              sinkIdSupported={sinkIdSupported}
              isMuted={isMuted}
              isDeafened={isDeafened}
              onSelectInput={onSelectInputDevice}
              onSelectOutput={onSelectOutputDevice}
              onRefreshDevices={onRefreshDevices}
            />
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
