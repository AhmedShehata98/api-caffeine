import { Dialog as Radix } from "radix-ui";
import type { ReactNode } from "react";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  /** Buttons at the bottom right. */
  actions?: ReactNode;
  width?: number;
}

/** A modal with a title, content and action row; Esc and the backdrop close it. */
export function Dialog({ open, onOpenChange, title, children, actions, width = 400 }: Props) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Radix.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 rounded-dialog bg-surface-high p-6 shadow-xl"
          style={{ width }}
        >
          <Radix.Title className="font-headline text-xl">{title}</Radix.Title>
          <div className="mt-4">{children}</div>
          {actions ? <div className="mt-6 flex justify-end gap-2">{actions}</div> : null}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

const base =
  "inline-flex h-10 items-center justify-center rounded-full px-5 text-sm font-medium disabled:opacity-50";

export const textButtonClass = `${base} text-primary hover:bg-surface-highest`;
export const filledButtonClass = `${base} bg-primary text-on-primary hover:opacity-90`;
export const dangerButtonClass = `${base} bg-error text-on-error hover:opacity-90`;
export const outlinedButtonClass = `${base} border border-outline text-on-surface hover:bg-surface-highest`;
