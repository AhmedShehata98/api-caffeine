import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/** A closed section says its present value, so most questions need no opening. */
interface Props {
  title: string;
  value: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function SetupSection({ title, value, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section className="border-b border-outline-variant">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
          className="state-layer flex min-h-12 w-full items-center gap-2 px-3 text-left text-sm focus-visible:-outline-offset-2"
        >
          <Chevron size={18} aria-hidden className="shrink-0 text-on-surface-variant" />
          <span className="shrink-0 font-semibold">{title}</span>
          <span className="min-w-0 flex-1 truncate text-right text-xs text-on-surface-variant">{value}</span>
        </button>
      </h3>
      {open ? <div id={id}>{children}</div> : null}
    </section>
  );
}
