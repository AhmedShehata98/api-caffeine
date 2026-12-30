import type { ReactNode } from "react";

const tones = {
  neutral: "bg-stream-top",
  warning: "bg-status-4xx/20",
};

/** A short message above the preview, with one way to act on it. */
export function Banner({ tone = "neutral", children, action }: { tone?: keyof typeof tones; children: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" className={`flex min-h-12 items-center gap-2 rounded-2xl py-2 pr-2 pl-3.5 text-[13px] leading-4.5 ${tones[tone]}`}>
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  );
}
