import { useEffect, useState } from "react";

interface UserAvatarProps {
  username: string;
  avatarUrl: string | null | undefined;
  sizeClass?: string;
  textSizeClass?: string;
}

export function UserAvatar({
  username,
  avatarUrl,
  sizeClass = "h-9 w-9",
  textSizeClass = "text-sm",
}: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initial = username.trim().charAt(0).toUpperCase() || "?";

  useEffect(() => {
    setFailedUrl(null);
  }, [avatarUrl]);

  if (avatarUrl && failedUrl !== avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={username}
        onError={() => setFailedUrl(avatarUrl)}
        className={`${sizeClass} shrink-0 rounded-full border border-zinc-700/70 bg-zinc-800 object-cover`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${textSizeClass} flex shrink-0 items-center justify-center rounded-full bg-indigo-600/90 font-bold text-white`}
    >
      {initial}
    </div>
  );
}
