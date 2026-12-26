import { Dialog as Radix } from "radix-ui";
import { useState, ViewTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { dialogOpener, useDialogValue } from "./useDialogValue";

export {
  dangerButtonClass,
  filledButtonClass,
  outlinedButtonClass,
  smallDangerButtonClass,
  smallFilledButtonClass,
  smallOutlinedButtonClass,
  smallTextButtonClass,
  textButtonClass,
} from "../buttons";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Text under the title that screen readers read when the dialog opens. */
  description?: string;
  /** Shown in a circle beside the title; the description then sits under the title and does not scroll. */
  icon?: ReactNode;
  children?: ReactNode;
  /** Buttons at the bottom right. */
  actions?: ReactNode;
  width?: number;
}

/**
 * A modal with a title, content and action row; Esc and the backdrop close it. Long content
 * scrolls between the title and the actions, so both stay in view in a small window.
 *
 * A parent that mounts and unmounts a dialog decides that with `useDialogValue`, or it will not animate.
 */
export function Dialog({ open: requested, onOpenChange, title, description, icon, children, actions, width = 400 }: Props) {
  const open = useDialogValue(requested);
  // Read while opening: a field with autoFocus takes the focus before any effect runs.
  const [wasOpen, setWasOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpener(dialogOpener());
  }
  if (!open) return null;
  const about =
    description === undefined ? null : (
      <Radix.Description className="text-sm text-on-surface-variant">{description}</Radix.Description>
    );
  // Radix.Portal adds its content in a second, synchronous render, which would skip the enter animation.
  return createPortal(
    <Radix.Root open onOpenChange={onOpenChange}>
      <ViewTransition default="none" enter="scrim" exit="scrim">
        <Radix.Overlay className="fixed inset-0 z-40 bg-scrim/50" />
      </ViewTransition>
      <ViewTransition default="none" enter="dialog" exit="dialog">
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
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-48px)] max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-dialog bg-surface-high py-6 shadow-level-3 outline-none"
          style={{ width }}
        >
          {icon === undefined ? (
            <Radix.Title className="shrink-0 px-6 font-headline text-headline-s">{title}</Radix.Title>
          ) : (
            <div className="flex shrink-0 items-start gap-4 px-6">
              <span
                aria-hidden
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container"
              >
                {icon}
              </span>
              <div className="min-w-0">
                <Radix.Title className="font-headline text-headline-s">{title}</Radix.Title>
                {about}
              </div>
            </div>
          )}
          <div className="mt-3 min-h-0 overflow-y-auto px-6 py-1">
            {icon === undefined ? about : null}
            {children}
          </div>
          {actions ? <div className="mt-5 flex shrink-0 flex-wrap justify-end gap-2 px-6">{actions}</div> : null}
        </Radix.Content>
      </ViewTransition>
    </Radix.Root>,
    document.body,
  );
}
