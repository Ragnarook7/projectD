import {
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { KlipyGifItem } from "../../core/media/klipy";
import { KlipyPicker } from "./KlipyPicker";

interface MessageComposerProps {
  channelName: string | null;
  klipyApiKey: string;
  userId: string;
  disabled: boolean;
  onSendText: (content: string) => void;
  onSendGif: (gif: KlipyGifItem) => void;
  onSendImage: (file: File) => void;
}

export function MessageComposer({
  channelName,
  klipyApiKey,
  userId,
  disabled,
  onSendText,
  onSendGif,
  onSendImage,
}: MessageComposerProps) {
  const [draft, setDraft] = useState("");
  const [isGifPickerOpen, setIsGifPickerOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function resetTextareaHeight() {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  }

  function submitDraft() {
    const trimmed = draft.trim();
    if (!trimmed || disabled) {
      return;
    }
    onSendText(trimmed);
    setDraft("");
    resetTextareaHeight();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitDraft();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitDraft();
    }
  }

  function handleChange(value: string) {
    setDraft(value);
    const element = textareaRef.current;
    if (element) {
      element.style.height = "auto";
      element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file && !disabled) {
      onSendImage(file);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (disabled) {
      return;
    }
    const items = event.clipboardData.items;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          onSendImage(file);
          return;
        }
      }
    }
  }

  return (
    <div className="relative shrink-0 border-t border-zinc-800/80 px-5 py-3.5">
      {isGifPickerOpen && !disabled && (
        <KlipyPicker
          klipyApiKey={klipyApiKey}
          userId={userId}
          onSelectGif={(gif) => {
            setIsGifPickerOpen(false);
            onSendGif(gif);
          }}
          onClose={() => setIsGifPickerOpen(false)}
        />
      )}

      <form onSubmit={handleSubmit}>
        <div className="flex items-end gap-2 rounded-xl border border-zinc-700/80 bg-zinc-900 px-3 py-2 focus-within:border-indigo-500">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            disabled={disabled}
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
            title="Envoyer une image"
            aria-label="Envoyer une image"
            className="shrink-0 cursor-pointer rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white disabled:opacity-40"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
              <path
                fillRule="evenodd"
                d="M1 5.25A2.25 2.25 0 013.25 3h13.5A2.25 2.25 0 0119 5.25v9.5A2.25 2.25 0 0116.75 17H3.25A2.25 2.25 0 011 14.75v-9.5zm1.5 5.81v3.69c0 .414.336.75.75.75h13.5a.75.75 0 00.75-.75v-2.69l-2.22-2.219a.75.75 0 00-1.06 0l-1.91 1.909.47.47a.75.75 0 11-1.06 1.06L6.53 8.091a.75.75 0 00-1.06 0l-2.97 2.97zM12 7a1 1 0 11-2 0 1 1 0 012 0z"
                clipRule="evenodd"
              />
            </svg>
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            disabled={disabled}
            onChange={(event) => handleChange(event.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={
              channelName ? `Envoyer un message dans #${channelName}` : "Sélectionnez un salon"
            }
            className="max-h-40 min-h-6 flex-1 resize-none bg-transparent py-1 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none disabled:opacity-50"
          />

          <button
            type="button"
            data-klipy-toggle="true"
            disabled={disabled}
            onClick={() => setIsGifPickerOpen((prev) => !prev)}
            title="Envoyer un GIF KLIPY"
            className={`shrink-0 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-bold tracking-wide transition disabled:opacity-40 ${
              isGifPickerOpen
                ? "border-indigo-500 bg-indigo-600/20 text-indigo-300"
                : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:border-zinc-500 hover:text-white"
            }`}
          >
            GIF
          </button>

          <button
            type="submit"
            disabled={disabled || draft.trim().length === 0}
            className="shrink-0 cursor-pointer rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Envoyer
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-zinc-500">
          Entrée pour envoyer · Maj + Entrée pour un retour à la ligne · Ctrl+V ou glisser-déposer pour une image
        </p>
      </form>
    </div>
  );
}
