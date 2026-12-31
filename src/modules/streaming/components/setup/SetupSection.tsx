import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/** A closed section says its present value, so most questions need no opening. */
interface Props {
  title: string;
  value: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** One segment of the setup list; put the sections in a `ul` with `segmentedListClass`. */
export function SetupSection({ title, value, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <li>
      <section className="overflow-hidden">
        <h3>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onClick={() => setOpen(!open)}
            className="state-layer flex min-h-13 w-full items-center gap-2 px-3.5 py-1.5 text-left focus-visible:-outline-offset-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{title}</span>
              <span className="block truncate text-xs text-on-surface-variant">{value}</span>
            </span>
            <ChevronDown
              size={20}
              aria-hidden
              className={`shrink-0 text-on-surface-variant transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>
        </h3>
        {open ? (
          <div id={id} className="px-0.5 pb-1">
            {children}
          </div>
        ) : null}
      </section>
    </li>
  );
}
