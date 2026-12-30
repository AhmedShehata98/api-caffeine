import { X } from "lucide-react";
import { useEffect, useState, type ReactNode, type Ref } from "react";

import { IconButton } from "../../../../components/IconButton";

interface Props {
  title: string;
  /** Given when the sheet can be closed; `Esc` closes it too. */
  onClose?: (() => void) | undefined;
  footer?: ReactNode;
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}

/** What opens beside the messages: a title, a body that scrolls, and a footer. */
export function Sheet({ title, onClose, footer, ref, children }: Props) {
  // Taken while rendering: an effect would already find the focus moved into the sheet.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(
    () => () => {
      // Only when closing took the focused element with it.
      if (document.activeElement === document.body) opener?.focus();
    },
    [opener],
  );

  return (
    <section
      ref={ref}
      aria-label={title}
      className="flex h-full min-h-0 flex-col"
      onKeyDown={(event) => {
        // A list or menu inside takes its own Escape and marks it handled.
        if (event.key === "Escape" && !event.defaultPrevented) onClose?.();
      }}
    >
      <div className="flex min-h-13 shrink-0 items-center gap-2 pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate font-headline text-[1.25rem] leading-7">{title}</h2>
        {onClose ? <IconButton icon={X} label={`Close ${title.toLowerCase()}`} size="dense" onClick={onClose} /> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      {footer}
    </section>
  );
}
