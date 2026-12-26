import { useDeferredValue, useEffect, useLayoutEffect, useState } from "react";

/** The control in focus when a dialog was asked for, until that dialog is on screen. */
let requestedFrom: HTMLElement | null = null;

const isOpen = (value: unknown) => value !== null && value !== undefined && value !== false;

/** What to focus again on close: the focused control, or the button of the menu it was picked from. */
function focusedControl(): HTMLElement | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement)) return null;
  const menuButton = focused.closest("[role=menu]")?.getAttribute("aria-labelledby");
  return menuButton ? document.getElementById(menuButton) : focused;
}

export const dialogOpener = () => requestedFrom ?? focusedControl();

/**
 * The state that decides whether a dialog is mounted (null, undefined or false is closed), one React
 * Transition behind. `<ViewTransition>` only animates a Transition, so a dialog mounted straight from
 * `useState` or a store would appear and vanish without its motion. Read the result where the dialog is
 * mounted, and pass a value that keeps its identity between renders.
 */
export function useDialogValue<T>(value: T): T {
  const [seen, setSeen] = useState(value);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  if (!Object.is(value, seen)) {
    setSeen(value);
    // Read now: a menu has already given up the focus by the time the dialog renders.
    setOpener(isOpen(value) && !isOpen(seen) ? focusedControl() : null);
  }
  const shown = useDeferredValue(value);
  useLayoutEffect(() => {
    if (opener && !Object.is(shown, value)) requestedFrom = opener;
  }, [opener, shown, value]);
  useEffect(() => {
    if (Object.is(shown, value)) requestedFrom = null;
  }, [shown, value]);
  return shown;
}
