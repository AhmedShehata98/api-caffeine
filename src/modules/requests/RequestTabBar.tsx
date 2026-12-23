import { Plus, X } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";

import { askConfirm } from "../../lib/ui/dialogs";
import { MethodPill } from "../../lib/ui/MethodPill";
import { Tooltip } from "../../lib/ui/Tooltip";
import { requestPath } from "./routes";
import { isDirty, type RequestTab } from "./models";
import { useRequestTabs } from "./tabs";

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

/** Open requests in the top bar: method, name, unsaved dot and close. Port of `RequestTabBar`. */
export function RequestTabBar() {
  const tabs = useRequestTabs((s) => s.tabs);
  const activeId = useRequestTabs((s) => s.activeId);
  const navigate = useNavigate();
  const show = () => void navigate({ to: requestPath });

  return (
    <div className="flex min-w-0 flex-1 items-stretch self-stretch">
      <div role="tablist" aria-label="Open requests" className="flex min-w-0 items-stretch overflow-x-auto">
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <div
              key={tab.id}
              className={`group flex max-w-[240px] shrink-0 items-center gap-2 border-t-2 pr-1 pl-3 text-sm ${
                active ? "border-primary bg-surface" : "border-transparent hover:bg-surface-high"
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  useRequestTabs.getState().activate(tab.id);
                  show();
                }}
                className="flex min-w-0 items-center gap-2 self-stretch"
              >
                <MethodPill method={tab.draft.method} />
                <span className="truncate">{tab.name}</span>
                {isDirty(tab) ? <span role="img" aria-label="Unsaved changes" className="size-2 shrink-0 rounded-full bg-primary" /> : null}
              </button>
              <button
                type="button"
                aria-label={`Close ${tab.name}`}
                onClick={() => void closeRequestTab(tab)}
                className="shrink-0 rounded-full p-0.5 text-on-surface-variant hover:bg-surface-highest"
              >
                <X size={14} aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
      <Tooltip text="New request">
        <button
          type="button"
          aria-label="New request"
          onClick={() => {
            useRequestTabs.getState().openNew();
            show();
          }}
          className="my-auto ml-1 shrink-0 rounded-full p-1.5 text-on-surface-variant hover:bg-surface-high"
        >
          <Plus size={20} aria-hidden />
        </button>
      </Tooltip>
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
