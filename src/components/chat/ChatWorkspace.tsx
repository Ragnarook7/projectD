import { useMemo, useRef, useState, type DragEvent } from "react";
import type { ByocConfig } from "../../core/config/types";
import { signOutServer } from "../../core/supabase/auth";
import { getSupabaseClient } from "../../core/supabase/client";
import type { Profile } from "../../core/supabase/types";
import { ProfileSettingsModal } from "../settings/ProfileSettingsModal";
import { ScreenShareGrid, type StreamLayoutMode } from "../voice/ScreenShareGrid";
import { useVoiceSession } from "../voice/useVoiceSession";
import { ChannelSidebar } from "./ChannelSidebar";
import { MessageComposer } from "./MessageComposer";
import { MessageList } from "./MessageList";
import { useChannelsState } from "./useChannelsState";
import { useMessagesState } from "./useMessagesState";

interface ChatWorkspaceProps {
  config: ByocConfig;
  profile: Profile;
  onProfileUpdated: (profile: Profile) => void;
  onDisconnected: () => void;
}

export function ChatWorkspace({
  config,
  profile,
  onProfileUpdated,
  onDisconnected,
}: ChatWorkspaceProps) {
  const client = useMemo(() => getSupabaseClient(config), [config]);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [streamLayout, setStreamLayout] = useState<StreamLayoutMode>("split");
  const dragDepthRef = useRef(0);

  const voice = useVoiceSession(client, profile);
  const hasScreenStreams = voice.screenStreams.length > 0;
  const showVideoGrid = hasScreenStreams && streamLayout !== "chat";
  const showChatArea = !hasScreenStreams || streamLayout !== "focus";

  function handleToggleScreenShare(): Promise<void> {
    if (!voice.snapshot.isScreenSharing) {
      setStreamLayout((prev) => (prev === "chat" ? "split" : prev));
    }
    return voice.toggleScreenShare();
  }

  const {
    textChannels,
    voiceChannels,
    activeChannel,
    activeChannelId,
    channelError,
    setActiveChannelId,
    createChannel,
    createVoiceChannel,
    deleteChannel,
  } = useChannelsState(client, profile.id, (deletedId) => {
    void voice.handleVoiceChannelDeleted(deletedId);
  });

  const {
    messages,
    isLoadingMessages,
    chatError,
    isRealtimeConnected,
    sendTextMessage,
    sendGifMessage,
    sendImageMessage,
    retryMessage,
    deleteMessage,
  } = useMessagesState(client, profile, activeChannelId);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await voice.teardownVoice();
      await signOutServer(config);
      onDisconnected();
    } finally {
      setIsSigningOut(false);
    }
  }

  function isImageFileCandidate(file: File): boolean {
    return file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name);
  }
  function hasImageFile(dataTransfer: DataTransfer): boolean {
    return Array.from(dataTransfer.items).some((i) => i.kind === "file" && (i.type.startsWith("image/") || i.type === ""));
  }
  function handleDragEnter(event: DragEvent<HTMLElement>) {
    if (!activeChannel || !hasImageFile(event.dataTransfer)) return;
    event.preventDefault(); dragDepthRef.current += 1; setIsDraggingImage(true);
  }
  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (!activeChannel || !hasImageFile(event.dataTransfer)) return;
    event.preventDefault();
  }
  function handleDragLeave(event: DragEvent<HTMLElement>) {
    if (!isDraggingImage) return;
    event.preventDefault(); dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingImage(false);
  }
  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault(); dragDepthRef.current = 0; setIsDraggingImage(false);
    if (!activeChannel) return;
    const imageFile = Array.from(event.dataTransfer.files).find(isImageFileCandidate);
    if (imageFile) sendImageMessage(imageFile);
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
        voice={voice}
        onSelectChannel={setActiveChannelId}
        onCreateChannel={createChannel}
        onCreateVoiceChannel={createVoiceChannel}
        onDeleteChannel={deleteChannel}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onSignOut={handleSignOut}
        onToggleScreenShare={handleToggleScreenShare}
      />

      <main
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative flex min-w-0 flex-1 flex-col bg-zinc-950"
      >
        <header className="flex h-13 shrink-0 items-center justify-between border-b border-zinc-800 px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-lg font-semibold text-zinc-500">#</span>
            <h2 className="truncate text-sm font-bold text-white">
              {activeChannel ? activeChannel.name : "Aucun salon"}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hasScreenStreams && streamLayout === "chat" && (
              <button
                type="button"
                onClick={() => setStreamLayout("split")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-500/50 bg-rose-950/60 px-2.5 py-1 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-900/70"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
                Voir le stream ({voice.screenStreams.length})
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300">
              <span
                className={`h-2 w-2 rounded-full ${
                  isRealtimeConnected ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              {isRealtimeConnected ? "En direct" : "Connexion..."}
            </span>
          </div>
        </header>

        {showVideoGrid && (
          <ScreenShareGrid
            streams={voice.screenStreams}
            isDeafened={voice.snapshot.isDeafened}
            outputDeviceId={voice.snapshot.selectedOutputDeviceId}
            sinkIdSupported={voice.sinkIdSupported}
            layout={streamLayout === "focus" ? "focus" : "split"}
            onChangeLayout={setStreamLayout}
            getStreamStats={voice.getStreamStats}
          />
        )}

        {showChatArea && (
          <div className={`flex min-h-0 flex-col ${showVideoGrid ? "min-h-[200px] flex-[2]" : "flex-1"}`}>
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
                  klipyApiKey={config.klipyApiKey}
                  userId={profile.id}
                  disabled={!activeChannel}
                  onSendText={sendTextMessage}
                  onSendGif={sendGifMessage}
                  onSendImage={sendImageMessage}
                />
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-sm text-zinc-500">
                Aucun salon textuel disponible.
              </div>
            )}
          </div>
        )}

        {isDraggingImage && activeChannel && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-indigo-400 bg-indigo-950/60 backdrop-blur-xs">
            <div className="rounded-2xl border border-indigo-400/50 bg-zinc-900/90 px-6 py-4 text-center shadow-2xl">
              <p className="text-sm font-semibold text-white">
                Déposez l&apos;image dans #{activeChannel.name}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Compression WebP automatique (ou GIF animé jusqu&apos;à 3 Mo)
              </p>
            </div>
          </div>
        )}
      </main>

      {isSettingsOpen && (
        <ProfileSettingsModal
          client={client}
          profile={profile}
          inputDevices={voice.inputDevices}
          outputDevices={voice.outputDevices}
          selectedInputDeviceId={voice.snapshot.selectedInputDeviceId}
          selectedOutputDeviceId={voice.snapshot.selectedOutputDeviceId}
          sinkIdSupported={voice.sinkIdSupported}
          isMuted={voice.snapshot.isMuted}
          isDeafened={voice.snapshot.isDeafened}
          onSelectInputDevice={voice.selectInputDevice}
          onSelectOutputDevice={voice.selectOutputDevice}
          onRefreshDevices={voice.refreshDevices}
          onClose={() => setIsSettingsOpen(false)}
          onProfileUpdated={onProfileUpdated}
        />
      )}
    </div>
  );
}
