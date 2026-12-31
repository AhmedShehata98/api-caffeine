import { useEffect, useRef } from "react";

interface Props {
  title: string;
  stream: MediaStream | null;
  /** Your own picture is shown as in a mirror while only you see it. */
  mirrored?: boolean;
  muted?: boolean;
  /** Said instead of a picture. */
  empty?: string;
}

export function VideoTile({ title, stream, mirrored = false, muted = true, empty }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);

  return (
    <figure className="flex max-h-80 min-h-0 min-w-0 flex-1 flex-col gap-1">
      <figcaption className="truncate px-1 text-label-l">{title}</figcaption>
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl bg-stream-well">
        <video
          ref={video}
          autoPlay
          playsInline
          muted={muted}
          aria-label={title}
          className={`absolute inset-0 h-full w-full object-contain ${mirrored ? "-scale-x-100" : ""} ${empty ? "invisible" : ""}`}
        />
        {empty ? (
          <p className="absolute inset-0 grid place-items-center px-3 text-center text-sm text-on-surface-variant">{empty}</p>
        ) : null}
      </div>
    </figure>
  );
}
