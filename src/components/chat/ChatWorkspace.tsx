import { useMemo, useState } from "react";
import type { ByocConfig } from "../../core/config/types";
import { signOutServer } from "../../core/supabase/auth";
import { getSupabaseClient } from "../../core/supabase/client";
import type { Profile } from "../../core/supabase/types";
import { ChannelSidebar } from "./ChannelSidebar";
import { MessageComposer } from "./MessageComposer";
import { MessageList } from "./MessageList";
import { useChannelsState } from "./useChannelsState";
import { useMessagesState } from "./useMessagesState";

interface ChatWorkspaceProps {
  config: ByocConfig;
  profile: Profile;
  onDisconnected: () => void;
}

export function ChatWorkspace({
  config,
  profile,
  onDisconnected,
}: ChatWorkspaceProps) {
  const client = useMemo(() => getSupabaseClient(config), [config]);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const {
    textChannels,
    voiceChannels,
    activeChannel,
    activeChannelId,
    channelError,
    setActiveChannelId,
    createChannel,
    deleteChannel,
  } = useChannelsState(client, profile.id);

  const {
    messages,
    isLoadingMessages,
    chatError,
    isRealtimeConnected,
    sendMessage,
    retryMessage,
    deleteMessage,
  } = useMessagesState(client, profile, activeChannelId);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await signOutServer(config);
      onDisconnected();
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100">
      <ChannelSidebar
        config={config}
        profile={profile}
        textChannels={textChannels}
        voiceChannels={voiceChannels}
        activeChannelId={activeChannelId}
        channelError={channelError}
        isSigningOut={isSigningOut}
        onSelectChannel={setActiveChannelId}
        onCreateChannel={createChannel}
        onDeleteChannel={deleteChannel}
        onSignOut={handleSignOut}
      />

      <main className="flex min-w-0 flex-1 flex-col bg-zinc-950">
        <header className="flex h-13 shrink-0 items-center justify-between border-b border-zinc-800 px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-lg font-semibold text-zinc-500">#</span>
            <h2 className="truncate text-sm font-bold text-white">
              {activeChannel ? activeChannel.name : "Aucun salon"}
            </h2>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300">
            <span
              className={`h-2 w-2 rounded-full ${
                isRealtimeConnected ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {isRealtimeConnected ? "En direct" : "Connexion..."}
          </span>
        </header>

        {activeChannel ? (
          <>
            <MessageList
              channelName={activeChannel.name}
              messages={messages}
              currentUserId={profile.id}
              isAdmin={profile.is_admin}
              isLoading={isLoadingMessages}
              errorMessage={chatError}
              onDeleteMessage={(msg) => void deleteMessage(msg)}
              onRetryMessage={retryMessage}
            />
            <MessageComposer
              channelName={activeChannel.name}
              disabled={!activeChannel}
              onSend={sendMessage}
            />
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-zinc-500">
            Aucun salon textuel disponible.
          </div>
        )}
      </main>
    </div>
  );
}
