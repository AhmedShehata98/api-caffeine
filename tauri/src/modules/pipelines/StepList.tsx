import { CircleAlert, EllipsisVertical, GripVertical } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useRef, useState } from "react";

import type { SavedRequest } from "../requests/requests";
import type { StepDetails, StepResult } from "../../lib/ipc/pipelines";
import { menuContentClass, menuItemClass } from "../../lib/ui/menu";
import { MethodPill } from "../../lib/ui/MethodPill";
import type { StepSummary } from "./models";
import { stepStatusText } from "./RunConsole";

export type StepAction =
  | { kind: "move"; index: number }
  | { kind: "toggle" }
  | { kind: "rename" }
  | { kind: "timeout" }
  | { kind: "duplicate" }
  | { kind: "remove" };

interface Props {
  steps: StepSummary[];
  requests: Map<string, SavedRequest>;
  loading: boolean;
  details: Record<string, StepDetails>;
  destinations: Map<string, string>;
  selectedId: string | null;
  /** A step just added: scrolled to and focused. */
  focusId: string | null;
  busy: boolean;
  issueCounts: Map<string, number>;
  /** This pipeline's latest run, by step ID. */
  results: Record<string, StepResult> | undefined;
  onSelect: (stepId: string) => void;
  onAction: (step: StepSummary, action: StepAction) => void;
}

/** The ordered steps. Drag, Alt+Up / Alt+Down, F2 and Delete work on a row. */
export function StepList(props: Props) {
  const { steps, requests, loading, details, destinations, selectedId, focusId, busy, onSelect, onAction } = props;
  const { issueCounts, results } = props;
  const [dragged, setDragged] = useState<string | null>(null);
  const focusRow = useRef<HTMLButtonElement>(null);
  const present = steps.some((step) => step.id === focusId);

  useEffect(() => {
    if (focusId === null || !present) return;
    focusRow.current?.scrollIntoView?.({ block: "nearest" });
    focusRow.current?.focus();
  }, [focusId, present]);

  const onKeyDown = (event: React.KeyboardEvent, step: StepSummary, index: number) => {
    if (busy) return;
    let action: StepAction | null = null;
    if (event.altKey && event.key === "ArrowUp") {
      if (index > 0) action = { kind: "move", index: index - 1 };
    } else if (event.altKey && event.key === "ArrowDown") {
      if (index < steps.length - 1) action = { kind: "move", index: index + 1 };
    } else if (event.key === "F2" && !event.repeat) action = { kind: "rename" };
    else if (event.key === "Delete" && !event.repeat) action = { kind: "remove" };
    if (!action) return;
    event.preventDefault();
    onAction(step, action);
  };

  return (
    <ol aria-label="Steps" className="min-h-0 flex-1 space-y-2 overflow-y-auto">
      {steps.map((step, index) => {
        const request = requests.get(step.requestId);
        const result = results?.[step.id];
        const items: { label: string; action: StepAction; disabled?: boolean }[] = [
          { label: "Move up", action: { kind: "move", index: index - 1 }, disabled: index === 0 },
          { label: "Move down", action: { kind: "move", index: index + 1 }, disabled: index === steps.length - 1 },
          { label: step.enabled ? "Disable" : "Enable", action: { kind: "toggle" } },
          { label: "Rename step", action: { kind: "rename" } },
          { label: "Set timeout", action: { kind: "timeout" } },
          { label: "Duplicate step", action: { kind: "duplicate" } },
          { label: "Remove step", action: { kind: "remove" } },
        ];
        return (
          <li
            key={step.id}
            draggable={!busy}
            onDragStart={(event) => {
              setDragged(step.id);
              event.dataTransfer?.setData("text/plain", step.id);
            }}
            onDragEnd={() => setDragged(null)}
            onDragOver={(event) => dragged !== null && event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const moved = steps.find((s) => s.id === dragged);
              setDragged(null);
              if (moved && moved.id !== step.id && !busy) onAction(moved, { kind: "move", index });
            }}
            className={`flex items-center gap-2 rounded-card pr-1 pl-2 ${
              step.id === selectedId ? "bg-primary-container/55" : "bg-surface-container hover:bg-surface-high"
            }`}
          >
            <span
              title="Drag to reorder; Alt+Up or Alt+Down"
              className="flex cursor-grab items-center gap-1 text-on-surface-variant"
            >
              <GripVertical size={18} aria-hidden />
              <span className="w-6 font-mono text-xs">{String(index + 1).padStart(2, "0")}</span>
            </span>
            <button
              type="button"
              ref={step.id === focusId ? focusRow : undefined}
              aria-current={step.id === selectedId}
              onClick={() => onSelect(step.id)}
              onKeyDown={(event) => onKeyDown(event, step, index)}
              className="min-w-0 flex-1 py-2 text-left"
            >
              <span className="block truncate text-sm">{step.name}</span>
              <span className="flex items-center gap-2 text-xs text-on-surface-variant">
                {request ? (
                  <>
                    <MethodPill method={request.draft.method} />
                    <span className="truncate font-mono">
                      {details[step.id]?.urlOverridden ? "URL overridden" : destinations.get(request.id)}
                    </span>
                  </>
                ) : (
                  <span className="truncate">{loading ? "Loading request…" : "Request unavailable"}</span>
                )}
              </span>
              {result || !step.enabled ? (
                <span className="block truncate text-xs text-on-surface-variant">
                  {result ? stepStatusText(result) : "Disabled"}
                </span>
              ) : null}
            </button>
            {issueCounts.has(step.id) ? (
              <span
                title={`${issueCounts.get(step.id)} ${issueCounts.get(step.id) === 1 ? "issue" : "issues"} in ${step.name}`}
                className="shrink-0 text-error"
              >
                <CircleAlert size={18} aria-label={`Issues in ${step.name}`} />
              </span>
            ) : null}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label={`Actions for step ${step.name}`}
                  disabled={busy}
                  className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-highest"
                >
                  <EllipsisVertical size={18} aria-hidden />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
                  {items.map((item) => (
                    <DropdownMenu.Item
                      key={item.label}
                      disabled={item.disabled ?? false}
                      className={menuItemClass}
                      onSelect={() => onAction(step, item.action)}
                    >
                      {item.label}
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </li>
        );
      })}
    </ol>
  );
}
