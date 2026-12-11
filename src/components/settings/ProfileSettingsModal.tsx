import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { uploadProfileAvatar, uploadProfileBanner } from "../../core/media/profileMediaUpload";
import type { AppSupabaseClient } from "../../core/supabase/client";
import { updateMyProfile } from "../../core/supabase/profiles";
import type { Profile } from "../../core/supabase/types";
import { UserAvatar } from "../chat/UserAvatar";

interface ProfileSettingsModalProps {
  client: AppSupabaseClient;
  profile: Profile;
  onClose: () => void;
  onProfileUpdated: (updated: Profile) => void;
}

export function ProfileSettingsModal({
  client,
  profile,
  onClose,
  onProfileUpdated,
}: ProfileSettingsModalProps) {
  const [username, setUsername] = useState(profile.username);
  const [pendingAvatar, setPendingAvatar] = useState<File | null>(null);
  const [pendingBanner, setPendingBanner] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(profile.avatar_url);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState<string | null>(profile.banner_url);
  const [clearAvatar, setClearAvatar] = useState(false);
  const [clearBanner, setClearBanner] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSaving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSaving, onClose]);

  useEffect(() => {
    return () => {
      if (avatarPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(avatarPreviewUrl);
      if (bannerPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(bannerPreviewUrl);
    };
  }, [avatarPreviewUrl, bannerPreviewUrl]);

  function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setErrorMessage(null);
    if (avatarPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(avatarPreviewUrl);
    setPendingAvatar(file);
    setClearAvatar(false);
    setAvatarPreviewUrl(URL.createObjectURL(file));
  }

  function handleBannerChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setErrorMessage(null);
    if (bannerPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(bannerPreviewUrl);
    setPendingBanner(file);
    setClearBanner(false);
    setBannerPreviewUrl(URL.createObjectURL(file));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSaving(true);

    try {
      let nextAvatarUrl = clearAvatar ? null : profile.avatar_url;
      let nextBannerUrl = clearBanner ? null : profile.banner_url;

      if (pendingAvatar) {
        nextAvatarUrl = await uploadProfileAvatar(client, profile.id, pendingAvatar);
      }
      if (pendingBanner) {
        nextBannerUrl = await uploadProfileBanner(client, profile.id, pendingBanner);
      }

      const updated = await updateMyProfile(client, profile.id, {
        username,
        avatarUrl: nextAvatarUrl,
        bannerUrl: nextBannerUrl,
      });

      onProfileUpdated(updated);
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Impossible de mettre à jour le profil.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paramètres du profil"
      onClick={() => !isSaving && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
      >
        <div className="relative h-32 bg-gradient-to-r from-indigo-900/70 via-zinc-800 to-zinc-900">
          {bannerPreviewUrl && (
            <img
              src={bannerPreviewUrl}
              alt="Bannière de profil"
              className="h-full w-full object-cover"
            />
          )}
          <div className="absolute top-3 right-3 flex gap-1.5">
            <label className="cursor-pointer rounded-lg bg-zinc-950/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:bg-zinc-900">
              Changer bannière
              <input
                type="file"
                accept="image/*"
                disabled={isSaving}
                onChange={handleBannerChange}
                className="hidden"
              />
            </label>
            {bannerPreviewUrl && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  setPendingBanner(null);
                  setBannerPreviewUrl(null);
                  setClearBanner(true);
                }}
                className="cursor-pointer rounded-lg bg-zinc-950/80 px-2 py-1 text-xs text-rose-300 hover:bg-zinc-900"
              >
                Retirer
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="px-6 pb-6">
          <div className="-mt-10 mb-5 flex items-end justify-between gap-4">
            <div className="rounded-full border-4 border-zinc-900 bg-zinc-900">
              <UserAvatar
                username={username || profile.username}
                avatarUrl={avatarPreviewUrl}
                sizeClass="h-20 w-20"
                textSizeClass="text-2xl"
              />
            </div>

            <div className="flex gap-2">
              <label className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-700">
                Changer avatar
                <input
                  type="file"
                  accept="image/*"
                  disabled={isSaving}
                  onChange={handleAvatarChange}
                  className="hidden"
                />
              </label>
              {avatarPreviewUrl && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    setPendingAvatar(null);
                    setAvatarPreviewUrl(null);
                    setClearAvatar(true);
                  }}
                  className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-zinc-800"
                >
                  Retirer
                </button>
              )}
            </div>
          </div>

          <div className="mb-4">
            <label
              htmlFor="profile-username"
              className="mb-1.5 block text-xs font-semibold tracking-wide text-zinc-300 uppercase"
            >
              Pseudo
            </label>
            <input
              id="profile-username"
              type="text"
              value={username}
              minLength={2}
              maxLength={32}
              disabled={isSaving}
              onChange={(event) => setUsername(event.target.value)}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Avatar : WebP 512×512 max ou GIF/WebP animé &lt; 2 Mo · Bannière : WebP 1200×400 max.
            </p>
          </div>

          {errorMessage !== null && (
            <p className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-200">
              {errorMessage}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="cursor-pointer rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {isSaving ? "Enregistrement..." : "Enregistrer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
