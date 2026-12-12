import type { ChatMessage, MediaType, Profile, ProfileSummary } from "./types";

export function createOptimisticMessage(params: {
  channelId: string;
  profile: Profile;
  clientNonce: string;
  content: string | null;
  mediaUrl: string | null;
  mediaType: MediaType | null;
}): ChatMessage {
  return {
    id: `optimistic-${params.clientNonce}`,
    channel_id: params.channelId,
    user_id: params.profile.id,
    content: params.content,
    media_url: params.mediaUrl,
    media_type: params.mediaType,
    client_nonce: params.clientNonce,
    created_at: new Date().toISOString(),
    updated_at: null,
    author: {
      id: params.profile.id,
      username: params.profile.username,
      is_admin: params.profile.is_admin,
      avatar_url: params.profile.avatar_url,
    },
    deliveryStatus: "sending",
  };
}

function compareMessagesChronologically(a: ChatMessage, b: ChatMessage): number {
  const timeDelta = Date.parse(a.created_at) - Date.parse(b.created_at);
  if (Number.isFinite(timeDelta) && timeDelta !== 0) {
    return timeDelta;
  }
  const isoOrder = a.created_at.localeCompare(b.created_at);
  if (isoOrder !== 0) {
    return isoOrder;
  }
  return a.id.localeCompare(b.id);
}

function isSameMessageIdentity(existing: ChatMessage, incoming: ChatMessage): boolean {
  if (existing.id === incoming.id) {
    return true;
  }
  return (
    existing.client_nonce !== null &&
    incoming.client_nonce !== null &&
    existing.client_nonce === incoming.client_nonce
  );
}

function mergeMessageRecords(existing: ChatMessage, incoming: ChatMessage): ChatMessage {
  const preferIncoming =
    incoming.deliveryStatus === "sent" || existing.deliveryStatus !== "sent";
  const base = preferIncoming ? incoming : existing;
  return {
    ...base,
    author: incoming.author ?? existing.author,
  };
}

/**
 * Insère ou fusionne un message en dédupliquant strictement par `id` et `client_nonce`.
 */
export function upsertChatMessage(list: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  let merged = incoming;
  const remaining: ChatMessage[] = [];

  for (const item of list) {
    if (isSameMessageIdentity(item, merged)) {
      merged = mergeMessageRecords(item, merged);
    } else {
      remaining.push(item);
    }
  }

  remaining.push(merged);
  remaining.sort(compareMessagesChronologically);
  return remaining;
}

export function mergeChatMessages(
  list: ChatMessage[],
  incomingBatch: ChatMessage[],
): ChatMessage[] {
  let next = list;
  for (const item of incomingBatch) {
    next = upsertChatMessage(next, item);
  }
  return next;
}

export function removeChatMessage(list: ChatMessage[], messageId: string): ChatMessage[] {
  return list.filter((item) => item.id !== messageId);
}

export function patchMessageByNonce(
  list: ChatMessage[],
  clientNonce: string,
  patch: Partial<Pick<ChatMessage, "deliveryStatus" | "errorMessage" | "media_url">>,
): ChatMessage[] {
  return list.map((item) =>
    item.client_nonce === clientNonce ? { ...item, ...patch } : item,
  );
}

export function patchMessageAuthor(
  list: ChatMessage[],
  profile: ProfileSummary,
): ChatMessage[] {
  let changed = false;
  const next = list.map((item) => {
    if (item.user_id !== profile.id) {
      return item;
    }
    if (
      item.author?.username === profile.username &&
      item.author?.is_admin === profile.is_admin &&
      item.author?.avatar_url === profile.avatar_url
    ) {
      return item;
    }
    changed = true;
    return { ...item, author: profile };
  });
  return changed ? next : list;
}
