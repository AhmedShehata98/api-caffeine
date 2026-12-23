import { useState } from "react";

const tints = ["#FF6A00", "#F5A524", "#34C759", "#4C9AFF", "#A78BFA", "#F8716D"];

/** Same tint for the same seed, as in the Flutter app (sum of UTF-16 units). */
export function tintFor(seed: string): string {
  let sum = 0;
  for (let i = 0; i < seed.length; i += 1) sum += seed.charCodeAt(i);
  return tints[sum % tints.length] ?? tints[0]!;
}

interface Props {
  name: string;
  seed?: string;
  imageUrl?: string | null;
  /** Radius in pixels. */
  radius?: number;
}

/** Picture, else the initial of the name on a tinted circle. A broken picture falls back to the initial. */
export function PersonAvatar({ name, seed, imageUrl, radius = 18 }: Props) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const tint = tintFor(seed ?? name);
  const trimmed = name.trim();
  const initial = trimmed === "" ? "?" : trimmed.charAt(0).toUpperCase();
  const size = radius * 2;
  const showImage = imageUrl && imageUrl !== failedUrl;
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold"
      style={{
        width: size,
        height: size,
        background: `color-mix(in srgb, ${tint} 22%, var(--c-surface))`,
        // Mixed with the text colour, so the initial stays readable on its own tint in both themes.
        color: `color-mix(in srgb, ${tint} 45%, var(--c-on-surface))`,
        fontSize: radius * 0.8,
      }}
    >
      {initial}
      {showImage ? (
        <img
          src={imageUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : null}
    </span>
  );
}
