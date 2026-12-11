import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { fetchProfilesMap, fetchSingleProfile } from "../../core/supabase/chat";
import type { AppSupabaseClient } from "../../core/supabase/client";
import { patchMessageAuthor } from "../../core/supabase/messageDeduplication";
import type { ChatMessage, Profile, ProfileSummary } from "../../core/supabase/types";

export function useProfileAuthorCache(
  client: AppSupabaseClient,
  profile: Profile,
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>,
) {
  const cacheRef = useRef<Map<string, ProfileSummary>>(
    new Map([
      [
        profile.id,
        {
          id: profile.id,
          username: profile.username,
          is_admin: profile.is_admin,
          avatar_url: profile.avatar_url,
        },
      ],
    ]),
  );

  const upsertAuthorProfile = useCallback(
    (updated: ProfileSummary) => {
      cacheRef.current.set(updated.id, updated);
      setMessages((prev) => patchMessageAuthor(prev, updated));
    },
    [setMessages],
  );

  useEffect(() => {
    upsertAuthorProfile({
      id: profile.id,
      username: profile.username,
      is_admin: profile.is_admin,
      avatar_url: profile.avatar_url,
    });
  }, [profile.id, profile.username, profile.is_admin, profile.avatar_url, upsertAuthorProfile]);

  useEffect(() => {
    let cancelled = false;
    void fetchProfilesMap(client)
      .then((map) => {
        if (!cancelled) {
          map.forEach((summary, id) => cacheRef.current.set(id, summary));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [client]);

  const resolveAuthor = useCallback(
    (userId: string): ProfileSummary | null => {
      const cached = cacheRef.current.get(userId) ?? null;
      if (!cached) {
        void fetchSingleProfile(client, userId).then((fetched) => {
          if (fetched) upsertAuthorProfile(fetched);
        });
      }
      return cached;
    },
    [client, upsertAuthorProfile],
  );

  const rememberHistoryAuthors = useCallback((history: ChatMessage[]) => {
    for (const msg of history) {
      if (msg.author) cacheRef.current.set(msg.author.id, msg.author);
    }
  }, []);

  return { upsertAuthorProfile, resolveAuthor, rememberHistoryAuthors };
}
