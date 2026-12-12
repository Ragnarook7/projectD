import { useLayoutEffect, useRef, useState } from "react";
import type { ChatMessage } from "../../core/supabase/types";
import { MediaLightbox } from "./MediaLightbox";
import { UserAvatar } from "./UserAvatar";

interface MessageListProps {
  channelName: string;
  messages: ChatMessage[];
  currentUserId: string;
  isAdmin: boolean;
  isLoading: boolean;
  errorMessage: string | null;
  onDeleteMessage: (message: ChatMessage) => void;
  onRetryMessage: (message: ChatMessage) => void;
}

function formatMessageTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const time = date.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (isSameDay) {
    return time;
  }

  const day = date.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
  });
  return `${day} ${time}`;
}

export function MessageList({
  channelName,
  messages,
  currentUserId,
  isAdmin,
  isLoading,
  errorMessage,
  onDeleteMessage,
  onRetryMessage,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; alt: string } | null>(
    null,
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, channelName]);

  return (
    <div ref={containerRef} className="flex-1 overflow-y-auto px-5 py-4">
      {lightboxMedia && (
        <MediaLightbox
          imageUrl={lightboxMedia.url}
          altText={lightboxMedia.alt}
          onClose={() => setLightboxMedia(null)}
        />
      )}

      {isLoading ? (
        <div className="flex h-full items-center justify-center">
          <p className="text-sm text-zinc-400">Chargement de #{channelName}...</p>
        </div>
      ) : (
        <div className="flex min-h-full flex-col justify-end">
          <div className="mb-6 border-b border-zinc-800/80 pb-4">
            <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-800 text-2xl font-bold text-zinc-300">
              #
            </div>
            <h2 className="text-xl font-bold text-white">Bienvenue dans #{channelName}</h2>
            <p className="mt-1 text-sm text-zinc-400">
              Début de l&apos;historique affiché (50 derniers messages).
            </p>
          </div>

          {errorMessage !== null && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-2.5 text-sm text-rose-200">
              {errorMessage}
            </div>
          )}

          {messages.length === 0 ? (
            <p className="py-4 text-sm text-zinc-500">
              Aucun message pour le moment. Lancez la conversation !
            </p>
          ) : (
            <ul className="space-y-3">
              {messages.map((message) => {
                const username = message.author?.username ?? "Membre";
                const authorIsAdmin = message.author?.is_admin ?? false;
                const canDelete =
                  message.deliveryStatus !== "sending" &&
                  (message.user_id === currentUserId || isAdmin);
                const isSending = message.deliveryStatus === "sending";
                const isFailed = message.deliveryStatus === "failed";

                return (
                  <li
                    key={message.client_nonce ?? message.id}
                    className={`group relative flex items-start gap-3 rounded-xl px-2 py-1.5 transition hover:bg-zinc-900/70 ${
                      isSending ? "opacity-65" : ""
                    }`}
                  >
                    <div className="mt-0.5 shrink-0">
                      <UserAvatar
                        username={username}
                        avatarUrl={message.author?.avatar_url}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-sm font-semibold text-white">{username}</span>
                        {authorIsAdmin && (
                          <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            Admin
                          </span>
                        )}
                        <span className="text-[11px] text-zinc-500">
                          {formatMessageTime(message.created_at)}
                        </span>
                        {isSending && (
                          <span className="text-[11px] text-zinc-400 italic">Envoi...</span>
                        )}
                      </div>

                      {message.content !== null && (
                        <p className="mt-0.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-zinc-200">
                          {message.content}
                        </p>
                      )}

                      {message.media_url && (
                        <div className="mt-1.5">
                          <img
                            src={message.media_url}
                            alt={message.media_type === "gif" ? "GIF KLIPY" : "Image partagée"}
                            onClick={() =>
                              setLightboxMedia({
                                url: message.media_url ?? "",
                                alt:
                                  message.media_type === "gif"
                                    ? "GIF KLIPY"
                                    : "Image partagée",
                              })
                            }
                            className="max-h-80 max-w-md cursor-zoom-in rounded-xl border border-zinc-800 bg-zinc-900 object-contain transition hover:border-zinc-600"
                          />
                        </div>
                      )}

                      {isFailed && (
                        <div className="mt-1 flex items-center gap-3 text-xs text-rose-300">
                          <span>{message.errorMessage ?? "Échec de l'envoi."}</span>
                          <button
                            type="button"
                            onClick={() => onRetryMessage(message)}
                            className="cursor-pointer font-medium text-indigo-300 hover:underline"
                          >
                            Réessayer
                          </button>
                        </div>
                      )}
                    </div>

                    {canDelete && (
                      <button
                        type="button"
                        title="Supprimer ce message"
                        onClick={() => onDeleteMessage(message)}
                        className="shrink-0 cursor-pointer rounded-lg p-1.5 text-zinc-500 opacity-0 transition group-hover:opacity-100 hover:bg-rose-950/60 hover:text-rose-300"
                      >
                        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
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
          )}
        </div>
      )}
    </div>
  );
}
