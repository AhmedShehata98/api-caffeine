import { useRef } from "react";

import { PersonAvatar } from "../../../components/PersonAvatar";
import { AuthLink } from "./AuthFields";
import type { AvatarImage } from "../services/models";

interface Props {
  image: AvatarImage | null;
  error: string | null;
  /** Null disables the picker. */
  onPick: ((image: AvatarImage) => void) | null;
  onRemove: () => void;
}

export async function readAvatarFile(file: File): Promise<AvatarImage> {
  return {
    bytes: new Uint8Array(await file.arrayBuffer()),
    extension: (file.name.split(".").pop() ?? "").toLowerCase(),
  };
}

/** Optional profile picture for sign-up. Validation happens in the screen. */
export function AvatarPicker({ image, error, onPick, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const preview = image ? URL.createObjectURL(new Blob([image.bytes.slice().buffer])) : null;
  return (
    <div className="flex items-center gap-4">
      <PersonAvatar name="" imageUrl={preview} radius={28} />
      <div className="flex min-w-0 flex-col items-start gap-1">
        <div className="flex gap-3">
          <AuthLink
            label={image === null ? "Add a picture" : "Change picture"}
            onClick={onPick ? () => input.current?.click() : undefined}
          />
          {image ? <AuthLink label="Remove" onClick={onRemove} /> : null}
        </div>
        <p role={error ? "alert" : undefined} className={`truncate text-xs ${error ? "text-error" : "text-on-surface-variant"}`}>
          {error ?? "Optional. PNG, JPEG or WebP, up to 2 MB"}
        </p>
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept=".png,.jpg,.jpeg,.webp"
        data-testid="avatar-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file && onPick) void readAvatarFile(file).then(onPick);
        }}
      />
    </div>
  );
}
