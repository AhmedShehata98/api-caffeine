import { Video } from "lucide-react";

import { useCameraOn } from "../../store/call";

/** Stays in view while the camera or microphone is on. */
export function CameraSign() {
  const on = useCameraOn((s) => s.on);
  if (!on) return null;
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-label-l whitespace-nowrap">
      <span aria-hidden className="size-2 rounded-full bg-status-5xx" />
      <Video aria-hidden className="size-4" />
      <span className="sr-only @3xl:not-sr-only">Camera or mic on</span>
    </span>
  );
}
