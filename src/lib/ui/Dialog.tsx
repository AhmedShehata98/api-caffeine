import { Dialog as Radix } from "radix-ui";
import { useState, type ReactNode } from "react";

export {
  dangerButtonClass,
  filledButtonClass,
  outlinedButtonClass,
  smallDangerButtonClass,
  smallFilledButtonClass,
  smallOutlinedButtonClass,
  smallTextButtonClass,
  textButtonClass,
} from "./buttons";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Text under the title that screen readers read when the dialog opens. */
  description?: string;
  children?: ReactNode;
  /** Buttons at the bottom right. */
  actions?: ReactNode;
  width?: number;
}

/** What to focus again on close: the focused control, or the button of the menu it was picked from. */
function focusSource(): HTMLElement | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement)) return null;
  const menuButton = focused.closest("[role=menu]")?.getAttribute("aria-labelledby");
  return menuButton ? document.getElementById(menuButton) : focused;
}

/**
 * A modal with a title, content and action row; Esc and the backdrop close it. Long content
 * scrolls between the title and the actions, so both stay in view in a small window.
 */
export function Dialog({ open, onOpenChange, title, description, children, actions, width = 400 }: Props) {
  // Read while opening: a field with autoFocus takes the focus before any effect runs.
  const [wasOpen, setWasOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpener(focusSource());
  }
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 bg-scrim/50 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Radix.Content
          {...(description === undefined ? { "aria-describedby": undefined } : {})}
          onCloseAutoFocus={(event) => {
            // Radix only knows its own trigger, and these dialogs open from state.
            event.preventDefault();
            opener?.focus();
          }}
          onInteractOutside={(event) => {
            // Dismissing a message must not also close the dialog under it.
            if ((event.target as HTMLElement).closest("[data-toasts]")) event.preventDefault();
          }}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-48px)] max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-dialog bg-surface-high py-6 shadow-level-3 outline-none data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in"
          style={{ width }}
        >
          <Radix.Title className="shrink-0 px-6 font-headline text-headline-s">{title}</Radix.Title>
          <div className="mt-3 min-h-0 overflow-y-auto px-6 py-1">
            {description === undefined ? null : (
              <Radix.Description className="text-sm text-on-surface-variant">{description}</Radix.Description>
            )}
            {children}
          </div>
          {actions ? <div className="mt-5 flex shrink-0 flex-wrap justify-end gap-2 px-6">{actions}</div> : null}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
