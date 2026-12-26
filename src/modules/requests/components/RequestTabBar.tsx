import { Plus, X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";

import { askConfirm } from "../../../components/dialog/dialogs";
import { MethodPill } from "../../../components/MethodPill";
import { IconButton } from "../../../components/IconButton";
import { requestPath } from "../screens/routes";
import { isDirty, type RequestTab } from "../services/models";
import { useRequestTabs } from "../store/tabs";

/** Closes a tab; one with unsaved edits asks first. */
export async function closeRequestTab(tab: RequestTab): Promise<void> {
  if (isDirty(tab)) {
    const discard = await askConfirm({
      title: `Close "${tab.name}"?`,
      message: "This request has unsaved changes that will be lost.",
      confirmLabel: "Discard",
      destructive: true,
    });
    if (!discard) return;
  }
  useRequestTabs.getState().close(tab.id);
}

const tabElementId = (id: string) => `request-tab-${id}`;

/** Open requests in the top bar: method, name, unsaved dot and close. Port of `RequestTabBar`. */
export function RequestTabBar() {
  const tabs = useRequestTabs((s) => s.tabs);
  const activeId = useRequestTabs((s) => s.activeId);
  const navigate = useNavigate();
  const strip = useRef<HTMLDivElement>(null);
  const show = () => void navigate({ to: requestPath });
  const activate = (id: string) => {
    useRequestTabs.getState().activate(id);
    show();
  };

  // The strip has no scrollbar, so the active tab is brought into view when it changes.
  useEffect(() => {
    if (activeId) document.getElementById(tabElementId(activeId))?.parentElement?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeId, tabs.length]);

  // Arrows, Home and End move between tabs and Delete closes one, as in any tab list.
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const targets: Record<string, number> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const next = tabs[targets[event.key] ?? -1];
    if (next) {
      event.preventDefault();
      activate(next.id);
      document.getElementById(tabElementId(next.id))?.focus();
    } else if (event.key === "Delete") {
      const tab = tabs[index];
      if (tab) void closeRequestTab(tab);
    }
  };

  return (
    <div className="flex min-w-0 flex-1 items-stretch self-stretch">
      {/* Owns the tabs by id: a tab list may hold only tabs, and each one here sits next to a close button. */}
      {tabs.length > 0 ? (
        <div role="tablist" aria-label="Open requests" aria-owns={tabs.map((t) => tabElementId(t.id)).join(" ")} className="sr-only" />
      ) : null}
      <div
        ref={strip}
        onWheel={(event) => strip.current && (strip.current.scrollLeft += event.deltaY)}
        className="scrollbar-none flex min-w-0 items-stretch overflow-x-auto"
      >
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          return (
            <div
              key={tab.id}
              className={`state-layer flex max-w-[240px] shrink-0 items-center gap-1 border-t-2 pr-2 text-sm ${
                active ? "border-primary bg-surface" : "border-transparent text-on-surface-variant"
              }`}
            >
              <button
                type="button"
                role="tab"
                id={tabElementId(tab.id)}
                aria-selected={active}
                tabIndex={active || (activeId === null && index === 0) ? 0 : -1}
                onClick={() => activate(tab.id)}
                onKeyDown={(event) => onKeyDown(event, index)}
                className="flex min-w-0 items-center gap-2 self-stretch pr-1 pl-3 focus-visible:-outline-offset-2"
              >
                <MethodPill method={tab.draft.method} />
                <span className="truncate">{tab.name}</span>
                {isDirty(tab) ? <span role="img" aria-label="Unsaved changes" className="size-2 shrink-0 rounded-full bg-primary" /> : null}
              </button>
              <IconButton
                icon={X}
                label={`Close ${tab.name}`}
                tooltip={null}
                size="compact"
                onClick={() => void closeRequestTab(tab)}
              />
            </div>
          );
        })}
      </div>
      <IconButton
        icon={Plus}
        label="New request"
        size="dense"
        className="my-auto ml-1"
        onClick={() => {
          useRequestTabs.getState().openNew();
          show();
        }}
      />
    </div>
  );
}

/** Closes every tab; with unsaved edits it asks once for all of them. */
export async function closeAllRequestTabs(): Promise<void> {
  const unsaved = useRequestTabs.getState().tabs.filter(isDirty).length;
  if (unsaved > 0) {
    const discard = await askConfirm({
      title: "Close all requests?",
      message: `${unsaved} ${unsaved === 1 ? "request has" : "requests have"} unsaved changes that will be lost.`,
      confirmLabel: "Discard",
      destructive: true,
    });
    if (!discard) return;
  }
  useRequestTabs.getState().closeAll();
}
