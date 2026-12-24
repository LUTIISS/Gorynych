import type { Extent } from "@/api/types";

export interface Order {
  file: File;
  /** The longer side of what is wanted, in pixels. A smaller picture stays as large as it is. */
  longest: number;
}

/** A picture drawn anew. */
export interface Drawing {
  /** How large the picture itself is. */
  whole: Extent;
  picture: Blob;
  /** How large it is now. */
  drawn: Extent;
}

const FINE = 0.85;
/** A larger one is worth being drawn less exactly. */
const LARGEST_PNG = 1_200_000;

/** Rejects when this browser cannot open the picture. */
export async function drawAnew({ file, longest }: Order): Promise<Drawing> {
  // A photo may lie on its side and say so in words. Drawn anew it has no words any more.
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
  const { width, height } = picture;
  const part = Math.min(1, longest / Math.max(width, height));
  const drawn = { width: Math.max(1, Math.round(width * part)), height: Math.max(1, Math.round(height * part)) };

  const canvas = new OffscreenCanvas(drawn.width, drawn.height);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, drawn.width, drawn.height);
  picture.close();
  if (file.type === "image/png") {
    const exact = await canvas.convertToBlob({ type: "image/png" });
    if (exact.size <= LARGEST_PNG) return { whole: { width, height }, picture: exact, drawn };
  }
  // A JPEG knows nothing transparent and would show black there.
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "white";
  context.fillRect(0, 0, drawn.width, drawn.height);
  return { whole: { width, height }, picture: await canvas.convertToBlob({ type: "image/jpeg", quality: FINE }), drawn };
}
