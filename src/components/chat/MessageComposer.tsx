import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";

interface MessageComposerProps {
  channelName: string | null;
  disabled: boolean;
  onSend: (content: string) => void;
}

export function MessageComposer({
  channelName,
  disabled,
  onSend,
}: MessageComposerProps) {
  const [draft, setDraft] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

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
    onSend(trimmed);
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

  return (
    <form onSubmit={handleSubmit} className="shrink-0 border-t border-zinc-800/80 px-5 py-3.5">
      <div className="flex items-end gap-2.5 rounded-xl border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 focus-within:border-indigo-500">
        <textarea
          ref={textareaRef}
          rows={1}
          value={draft}
          disabled={disabled}
          onChange={(event) => handleChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            channelName ? `Envoyer un message dans #${channelName}` : "Sélectionnez un salon"
          }
          className="max-h-40 min-h-6 flex-1 resize-none bg-transparent py-1 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={disabled || draft.trim().length === 0}
          className="shrink-0 cursor-pointer rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Envoyer
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-zinc-500">
        Entrée pour envoyer · Maj + Entrée pour un retour à la ligne
      </p>
    </form>
  );
}
