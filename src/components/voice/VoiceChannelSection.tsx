import { useState, type FormEvent } from "react";
import { isProtectedDefaultChannel } from "../../core/supabase/channels";
import type { Channel } from "../../core/supabase/types";
import { MAX_P2P_PARTICIPANTS, type VoicePresenceMember } from "../../core/webrtc/types";
import { UserAvatar } from "../chat/UserAvatar";

interface VoiceChannelSectionProps {
  voiceChannels: Channel[];
  isAdmin: boolean;
  activeVoiceChannelId: string | null;
  presenceByChannel: Map<string, VoicePresenceMember[]>;
  speakingUserIds: ReadonlySet<string>;
  onJoinVoiceChannel: (channelId: string, channelName: string) => Promise<void>;
  onCreateVoiceChannel: (name: string) => Promise<void>;
  onDeleteChannel: (channel: Channel) => Promise<void>;
}

export function VoiceChannelSection({
  voiceChannels,
  isAdmin,
  activeVoiceChannelId,
  presenceByChannel,
  speakingUserIds,
  onJoinVoiceChannel,
  onCreateVoiceChannel,
  onDeleteChannel,
}: VoiceChannelSectionProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setFormError("Saisissez un nom de salon vocal.");
      return;
    }

    setFormError(null);
    setIsSubmitting(true);
    try {
      await onCreateVoiceChannel(trimmed);
      setNewName("");
      setIsCreating(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Impossible de créer le salon vocal.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete(channel: Channel) {
    setFormError(null);
    setDeletingId(channel.id);
    try {
      await onDeleteChannel(channel);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Impossible de supprimer le salon vocal.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="mt-6 border-t border-zinc-800/70 pt-3">
      <div className="mb-1.5 flex items-center justify-between px-2">
        <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
          Salons vocaux
        </span>
        {isAdmin && (
          <button
            type="button"
            title="Créer un salon vocal"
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

      {isCreating && isAdmin && (
        <form onSubmit={handleCreateSubmit} className="mb-2 px-1">
          <div className="flex gap-1">
            <input
              type="text"
              autoFocus
              maxLength={50}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setIsCreating(false);
                  setNewName("");
                  setFormError(null);
                }
              }}
              placeholder="nouveau-vocal"
              disabled={isSubmitting}
              className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSubmitting}
              className="cursor-pointer rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              OK
            </button>
          </div>
        </form>
      )}

      {formError !== null && (
        <p className="mx-1 mb-2 rounded-lg border border-rose-500/30 bg-rose-950/40 px-2.5 py-1.5 text-xs text-rose-200">
          {formError}
        </p>
      )}

      {voiceChannels.length > 0 ? (
        <ul className="space-y-1">
          {voiceChannels.map((channel) => {
            const members = presenceByChannel.get(channel.id) ?? [];
            const isConnectedHere = activeVoiceChannelId === channel.id;
            const isProtected = isProtectedDefaultChannel(channel);
            const isDeleting = deletingId === channel.id;

            return (
              <li key={channel.id}>
                <div className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void onJoinVoiceChannel(channel.id, channel.name)}
                    className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition ${
                      isConnectedHere
                        ? "bg-emerald-950/45 font-medium text-emerald-200 ring-1 ring-emerald-500/35"
                        : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                    }`}
                  >
                    <svg
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      className={`h-4 w-4 shrink-0 ${
                        isConnectedHere ? "text-emerald-400" : "text-zinc-500"
                      }`}
                    >
                      <path d="M10 3.75a.75.75 0 00-1.264-.546L4.703 7H3.167a.75.75 0 00-.7.48A6.985 6.985 0 002 10c0 .887.165 1.737.468 2.52.111.29.39.48.7.48h1.535l4.033 3.796A.75.75 0 0010 16.25V3.75z" />
                      <path d="M13.28 6.22a.75.75 0 011.06 0 5.34 5.34 0 010 7.56.75.75 0 11-1.06-1.06 3.84 3.84 0 000-5.44.75.75 0 010-1.06z" />
                    </svg>
                    <span className="min-w-0 flex-1 truncate">{channel.name}</span>
                    {members.length > 0 && (
                      <span className="shrink-0 rounded bg-zinc-800/90 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                        {members.length}/{MAX_P2P_PARTICIPANTS}
                      </span>
                    )}
                  </button>

                  {isAdmin && !isProtected && (
                    <button
                      type="button"
                      title={`Supprimer ${channel.name}`}
                      disabled={isDeleting}
                      onClick={() => void handleDelete(channel)}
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
                </div>

                {members.length > 0 && (
                  <ul className="mt-1 ml-5 space-y-1 border-l border-zinc-800/80 pl-2.5">
                    {members.map((member) => {
                      const isSpeaking =
                        !member.isMuted &&
                        !member.isDeafened &&
                        speakingUserIds.has(member.userId);
                      return (
                        <li
                          key={member.userId}
                          className="flex items-center gap-2 rounded-md px-1.5 py-0.5"
                        >
                          <div
                            className={`rounded-full transition-shadow duration-150 ${
                              isSpeaking
                                ? "ring-2 ring-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
                                : ""
                            }`}
                          >
                            <UserAvatar
                              username={member.username}
                              avatarUrl={member.avatarUrl}
                              sizeClass="h-5 w-5"
                              textSizeClass="text-[10px]"
                            />
                          </div>
                          <span className={`min-w-0 flex-1 truncate text-xs transition-colors ${isSpeaking ? "font-medium text-emerald-200" : "text-zinc-300"}`}>
                            {member.username}
                          </span>
                          {member.isScreenSharing && (
                            <span title="Partage d'écran en direct" className="shrink-0 rounded bg-rose-600 px-1 py-0.5 text-[9px] leading-none font-bold tracking-wide text-white uppercase">
                              EN DIRECT
                            </span>
                          )}
                          {(member.isMuted || member.isDeafened) && (
                            <span title={member.isDeafened ? "Casque coupé" : "Micro coupé"} className="shrink-0 text-[10px] font-medium text-rose-400">
                              {member.isDeafened ? "🔇" : "🎙✕"}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-2.5 py-1 text-xs text-zinc-600">Aucun salon vocal</p>
      )}
    </div>
  );
}
