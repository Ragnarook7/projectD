import { useState, type FormEvent } from "react";
import { getHostnameLabel } from "../../core/config/clipboard";
import type { ByocConfig } from "../../core/config/types";
import { isProtectedDefaultChannel } from "../../core/supabase/channels";
import type { Channel, Profile } from "../../core/supabase/types";
import type { VoiceSessionController } from "../voice/useVoiceSession";
import { VoiceChannelSection } from "../voice/VoiceChannelSection";
import { VoiceControlPanel } from "../voice/VoiceControlPanel";
import { UserProfileCard } from "./UserProfileCard";

interface ChannelSidebarProps {
  config: ByocConfig;
  profile: Profile;
  textChannels: Channel[];
  voiceChannels: Channel[];
  activeChannelId: string | null;
  channelError: string | null;
  isSigningOut: boolean;
  voice: VoiceSessionController;
  onSelectChannel: (channelId: string) => void;
  onCreateChannel: (name: string) => Promise<void>;
  onCreateVoiceChannel: (name: string) => Promise<void>;
  onDeleteChannel: (channel: Channel) => Promise<void>;
  onOpenSettings: () => void;
  onSignOut: () => Promise<void>;
  onToggleScreenShare: () => Promise<void>;
}

export function ChannelSidebar({
  config,
  profile,
  textChannels,
  voiceChannels,
  activeChannelId,
  channelError,
  isSigningOut,
  voice,
  onSelectChannel,
  onCreateChannel,
  onCreateVoiceChannel,
  onDeleteChannel,
  onOpenSettings,
  onSignOut,
  onToggleScreenShare,
}: ChannelSidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [isSubmittingChannel, setIsSubmittingChannel] = useState(false);
  const [deletingChannelId, setDeletingChannelId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newChannelName.trim();
    if (!trimmed) {
      setFormError("Saisissez un nom de salon.");
      return;
    }

    setFormError(null);
    setIsSubmittingChannel(true);
    try {
      await onCreateChannel(trimmed);
      setNewChannelName("");
      setIsCreating(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Impossible de créer le salon.",
      );
    } finally {
      setIsSubmittingChannel(false);
    }
  }

  async function handleDeleteClick(channel: Channel) {
    setFormError(null);
    setDeletingChannelId(channel.id);
    try {
      await onDeleteChannel(channel);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Impossible de supprimer le salon.",
      );
    } finally {
      setDeletingChannelId(null);
    }
  }

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900 select-none">
      <div className="flex h-13 shrink-0 items-center justify-between border-b border-zinc-800 px-4">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold tracking-tight text-white">ProjectD</h1>
          <p className="truncate font-mono text-[11px] text-zinc-500">
            {getHostnameLabel(config.supabaseUrl)}
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3">
        <div className="mb-1 flex items-center justify-between px-2">
          <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            Salons textuels
          </span>
          {profile.is_admin && (
            <button
              type="button"
              title="Créer un salon textuel"
              onClick={() => {
                setIsCreating((prev) => !prev);
                setFormError(null);
              }}
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-base leading-none text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
            >
              +
            </button>
          )}
        </div>

        {isCreating && profile.is_admin && (
          <form onSubmit={handleCreateSubmit} className="mb-2 px-1">
            <div className="flex gap-1">
              <input
                type="text"
                autoFocus
                maxLength={50}
                value={newChannelName}
                onChange={(event) => setNewChannelName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setIsCreating(false);
                    setNewChannelName("");
                    setFormError(null);
                  }
                }}
                placeholder="nouveau-salon"
                disabled={isSubmittingChannel}
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSubmittingChannel}
                className="cursor-pointer rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                OK
              </button>
            </div>
          </form>
        )}

        {(formError !== null || channelError !== null) && (
          <p className="mx-1 mb-2 rounded-lg border border-rose-500/30 bg-rose-950/40 px-2.5 py-1.5 text-xs text-rose-200">
            {formError ?? channelError}
          </p>
        )}

        <ul className="space-y-0.5">
          {textChannels.map((channel) => {
            const isActive = channel.id === activeChannelId;
            const isProtected = isProtectedDefaultChannel(channel);
            const isDeleting = deletingChannelId === channel.id;

            return (
              <li key={channel.id} className="group flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelectChannel(channel.id)}
                  className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition ${
                    isActive
                      ? "bg-zinc-800 font-medium text-white"
                      : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                  }`}
                >
                  <span className="shrink-0 font-semibold text-zinc-500">#</span>
                  <span className="truncate">{channel.name}</span>
                </button>

                {profile.is_admin && !isProtected && (
                  <button
                    type="button"
                    title={`Supprimer #${channel.name}`}
                    disabled={isDeleting}
                    onClick={() => void handleDeleteClick(channel)}
                    className="shrink-0 cursor-pointer rounded p-1 text-zinc-500 opacity-0 transition group-hover:opacity-100 hover:bg-rose-950/50 hover:text-rose-300 disabled:opacity-40"
                  >
                    <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                      <path
                        fillRule="evenodd"
                        d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.52.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        <VoiceChannelSection
          voiceChannels={voiceChannels}
          isAdmin={profile.is_admin}
          activeVoiceChannelId={
            voice.snapshot.phase === "disconnected" || voice.snapshot.phase === "error"
              ? null
              : voice.snapshot.channelId
          }
          presenceByChannel={voice.presenceByChannel}
          speakingUserIds={voice.speakingUserIds}
          onJoinVoiceChannel={voice.joinVoiceChannel}
          onCreateVoiceChannel={onCreateVoiceChannel}
          onDeleteChannel={onDeleteChannel}
        />
      </div>

      <VoiceControlPanel
        snapshot={voice.snapshot}
        inputDevices={voice.inputDevices}
        outputDevices={voice.outputDevices}
        sinkIdSupported={voice.sinkIdSupported}
        onToggleMute={voice.toggleMute}
        onToggleDeafen={voice.toggleDeafen}
        onToggleScreenShare={onToggleScreenShare}
        onChangeScreenShareProfile={voice.setScreenShareProfile}
        onDisconnect={voice.disconnectVoice}
        onSelectInputDevice={voice.selectInputDevice}
        onSelectOutputDevice={voice.selectOutputDevice}
        onRefreshDevices={voice.refreshDevices}
        onClearError={voice.clearVoiceError}
      />

      <UserProfileCard
        config={config}
        profile={profile}
        isSigningOut={isSigningOut}
        onOpenSettings={onOpenSettings}
        onSignOut={onSignOut}
      />
    </aside>
  );
}
