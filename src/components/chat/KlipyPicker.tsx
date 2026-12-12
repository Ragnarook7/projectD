import { useEffect, useRef, useState } from "react";
import { fetchKlipyGifs, type KlipyGifItem } from "../../core/media/klipy";

interface KlipyPickerProps {
  klipyApiKey: string;
  userId: string;
  onSelectGif: (gif: KlipyGifItem) => void;
  onClose: () => void;
}

export function KlipyPicker({
  klipyApiKey,
  userId,
  onSelectGif,
  onClose,
}: KlipyPickerProps) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [gifs, setGifs] = useState<KlipyGifItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    function handleMouseDown(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      if (pickerRef.current?.contains(target) || target.closest("[data-klipy-toggle='true']")) {
        return;
      }
      onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handleMouseDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handleMouseDown);
    };
  }, [onClose]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 350);
    return () => {
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);

    void fetchKlipyGifs({
      apiKey: klipyApiKey,
      userId,
      query: debouncedQuery,
      signal: controller.signal,
    })
      .then((results) => {
        if (!controller.signal.aborted) {
          setGifs(results);
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setErrorMessage(
          error instanceof Error ? error.message : "Impossible de charger les GIFs KLIPY.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [klipyApiKey, userId, debouncedQuery]);

  return (
    <div
      ref={pickerRef}
      role="dialog"
      aria-label="Sélecteur de GIFs KLIPY"
      className="absolute right-5 bottom-full z-30 mb-2 flex h-96 w-88 flex-col overflow-hidden rounded-2xl border border-zinc-700/80 bg-zinc-900 shadow-2xl"
    >
      <div className="flex items-center gap-2 border-b border-zinc-800 p-3">
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              onClose();
            }
          }}
          placeholder="Search KLIPY"
          className="min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          title="Fermer"
          className="cursor-pointer rounded-lg px-2 py-1 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
        >
          ✕
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5">
        {isLoading ? (
          <div className="flex h-full items-center justify-center text-xs text-zinc-400">
            Chargement des GIFs...
          </div>
        ) : errorMessage !== null ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/40 p-3 text-xs text-rose-200">
            {errorMessage}
          </div>
        ) : gifs.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-zinc-500">
            Aucun GIF trouvé.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {gifs.map((gif) => (
              <button
                key={gif.id}
                type="button"
                onClick={() => onSelectGif(gif)}
                className="group relative aspect-video cursor-pointer overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 transition hover:border-indigo-500 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              >
                <img
                  src={gif.previewUrl}
                  alt={gif.title}
                  loading="lazy"
                  className="h-full w-full object-cover transition group-hover:scale-105"
                />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-[10px] text-zinc-500">
        <span>{debouncedQuery ? `Résultats : ${debouncedQuery}` : "Tendances"}</span>
        <span>Powered by KLIPY</span>
      </div>
    </div>
  );
}
