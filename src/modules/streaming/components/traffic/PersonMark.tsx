import { Circle, Diamond, Square, Triangle } from "lucide-react";

/** A shape as well as a colour for each participant; the name is always beside it. */
const marks = [
  { Icon: Circle, className: "text-method-put" },
  { Icon: Square, className: "text-method-patch" },
  { Icon: Triangle, className: "text-method-post" },
  { Icon: Diamond, className: "text-method-other" },
];

export function PersonMark({ index }: { index: number }) {
  const mark = marks[index % marks.length];
  if (!mark) return null;
  return <mark.Icon size={10} fill="currentColor" aria-hidden className={`shrink-0 ${mark.className}`} />;
}
