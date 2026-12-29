import { ChevronsDown } from "lucide-react";

import { smallFilledButtonClass } from "../../../../components/buttons";

/** Shown while the reader is above the newest messages. */
export function NewButton({ count, onClick }: { count: number; onClick: () => void }) {
  if (count === 0) return null;
  return (
    <button type="button" className={`${smallFilledButtonClass} absolute right-4 bottom-3 shadow-level-2`} onClick={onClick}>
      <ChevronsDown size={16} aria-hidden /> {count} new
    </button>
  );
}
