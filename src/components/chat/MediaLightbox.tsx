import { useEffect } from "react";

interface MediaLightboxProps {
  imageUrl: string;
  altText?: string;
  onClose: () => void;
}

export function MediaLightbox({ imageUrl, altText, onClose }: MediaLightboxProps) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-xs"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Fermer l'aperçu"
        className="absolute top-5 right-5 cursor-pointer rounded-full border border-zinc-700 bg-zinc-900/90 px-3 py-1.5 text-sm font-medium text-zinc-200 transition hover:bg-zinc-800 hover:text-white"
      >
        ✕ Fermer
      </button>
      <img
        src={imageUrl}
        alt={altText ?? "Image agrandie"}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90vh] max-w-[92vw] rounded-xl border border-zinc-800 bg-zinc-950 object-contain shadow-2xl"
      />
    </div>
  );
}
