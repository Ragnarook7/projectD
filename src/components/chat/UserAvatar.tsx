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
  const initial = username.trim().charAt(0).toUpperCase() || "?";

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={username}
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
