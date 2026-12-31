/** An image being written into a question. It is stored on the device when sent. */
export interface PendingImage {
  key: string;
  name: string;
  /** `image/png`, `image/jpeg` or `image/webp`. */
  mediaType: string;
  /** Base64, without the `data:` prefix. */
  data: string;
  /** In bytes. */
  size: number;
  /** The app made it smaller. */
  resized: boolean;
}

export const maxImages = 10;
/** 5 MB as Base64, the smallest limit among the providers. */
const maxBytes = 3.75 * 1024 * 1024;
const maxSide = 2576;
const scaledSide = 2048;
const types = ["image/png", "image/jpeg", "image/webp"];

export const dataUrl = ({ mediaType, data }: { mediaType: string; data: string }) => `data:${mediaType};base64,${data}`;

export function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text = "";
  // In pieces: one call cannot take millions of arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

const readBytes = (blob: Blob): Promise<ArrayBuffer> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("The file could not be read."));
    reader.readAsArrayBuffer(blob);
  });

/** `null` where the webview cannot decode images, so nothing is scaled. */
const decode = (file: File): Promise<ImageBitmap> | null =>
  typeof createImageBitmap === "function" ? createImageBitmap(file) : null;

async function scaled(bitmap: ImageBitmap): Promise<Blob> {
  const factor = Math.min(1, scaledSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * factor);
  canvas.height = Math.round(bitmap.height * factor);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The image could not be made smaller.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The image could not be made smaller."))), "image/jpeg", 0.85),
  );
}

/** Reads a chosen file, made smaller when it is too large to send. */
export async function prepareImage(file: File): Promise<PendingImage> {
  if (!types.includes(file.type)) throw new Error("Only PNG, JPEG and WebP images can be attached.");
  const bitmap = await decode(file);
  const tooLarge = file.size > maxBytes || (bitmap !== null && Math.max(bitmap.width, bitmap.height) > maxSide);
  const blob = tooLarge && bitmap ? await scaled(bitmap) : file;
  bitmap?.close();
  if (blob.size > maxBytes) throw new Error("The image is larger than 3.75 MB.");
  return {
    key: crypto.randomUUID(),
    name: file.name || "Pasted image",
    mediaType: blob.type,
    data: toBase64(await readBytes(blob)),
    size: blob.size,
    resized: blob !== file,
  };
}
