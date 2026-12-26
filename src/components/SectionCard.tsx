import type { ReactNode } from "react";

interface Props {
  title: string;
  count?: number;
  action?: ReactNode;
  footer?: string;
  children: ReactNode;
}

/** A titled card with a count, an action in the header and an optional footnote. */
export function SectionCard({ title, count, action, footer, children }: Props) {
  return (
    <section className="overflow-hidden rounded-card border border-outline-variant bg-surface-container">
      <header className="flex items-center gap-2 border-b border-outline-variant p-4">
        <h2 className="min-w-0 truncate text-title-m">{title}</h2>
        {count === undefined ? null : (
          <span className="rounded-tag bg-surface-highest px-2 py-0.5 text-xs">{count}</span>
        )}
        <div className="ml-auto">{action}</div>
      </header>
      <div>{children}</div>
      {footer ? (
        <footer className="truncate border-t border-outline-variant p-4 text-xs text-on-surface-variant">{footer}</footer>
      ) : null}
    </section>
  );
}

/** A small role label; the owner's is highlighted. */
export function RolePill({ children, highlight = false }: { children: ReactNode; highlight?: boolean }) {
  return (
    <span
      className={`rounded-tag px-2 py-0.5 text-xs ${
        highlight ? "bg-primary-container text-on-primary-container" : "bg-surface-highest text-on-surface-variant"
      }`}
    >
      {children}
    </span>
  );
}
