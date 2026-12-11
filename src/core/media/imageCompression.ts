export interface CompressedImageResult {
  blob: Blob;
  contentType: "image/webp" | "image/gif";
  extension: "webp" | "gif";
}

export function isGifFile(file: File): boolean {
  return file.type === "image/gif" || file.name.toLowerCase().endsWith(".gif");
}

export async function isAnimatedWebP(file: File): Promise<boolean> {
  const isWebp = file.type === "image/webp" || file.name.toLowerCase().endsWith(".webp");
  if (!isWebp) {
    return false;
  }

  const buffer = await file.slice(0, 64).arrayBuffer();
  if (buffer.byteLength < 21) {
    return false;
  }

  const bytes = new Uint8Array(buffer);
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...bytes.slice(start, start + len));

  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WEBP") {
    return false;
  }

  // Chunk VP8X porte le flag d'animation sur le bit 1 (0x02) de l'octet 20.
  if (ascii(12, 4) === "VP8X") {
    return (bytes[20] & 0x02) !== 0;
  }
  return false;
}

async function loadDrawableSource(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, targetWidth: number, targetHeight: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback HTMLImageElement si createImageBitmap échoue sur ce format.
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Impossible de décoder cette image."));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

/**
 * Redimensionne et compresse une image statique en WebP côté client via un <canvas> HTML5.
 */
export async function compressImageToWebP(
  file: File,
  maxDimension: number,
  quality = 0.8,
  maxHeight?: number,
): Promise<Blob> {
  const source = await loadDrawableSource(file);
  try {
    const heightLimit = maxHeight ?? maxDimension;
    const scale = Math.min(
      1,
      maxDimension / Math.max(1, source.width),
      heightLimit / Math.max(1, source.height),
    );
    const targetWidth = Math.max(1, Math.round(source.width * scale));
    const targetHeight = Math.max(1, Math.round(source.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Contexte canvas 2D indisponible pour la compression.");
    }

    source.draw(ctx, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/webp", quality);
    });
    if (!blob) {
      throw new Error("Échec de la conversion de l'image en WebP.");
    }
    return blob;
  } finally {
    source.cleanup();
  }
}
