import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  CircleCheck,
  CircleOff,
  Copy,
  EllipsisVertical,
  GripVertical,
  Pencil,
  Timer,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useRef, useState } from "react";

import type { SavedRequest } from "../../requests/requests";
import type { StepDetails, StepResult } from "../../../lib/ipc/pipelines";
import { IconButton } from "../../../components/IconButton";
import { listRowClass, listRowSelectedClass } from "../../../components/list";
import { menuContentClass, menuDangerClass, menuItemClass } from "../../../components/menu";
import { MethodPill } from "../../../components/MethodPill";
import type { StepSummary } from "../services/models";
import { stepStatusText } from "../services/runText";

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
        const items: { label: string; icon: LucideIcon; action: StepAction; disabled?: boolean }[] = [
          { label: "Move up", icon: ArrowUp, action: { kind: "move", index: index - 1 }, disabled: index === 0 },
          {
            label: "Move down",
            icon: ArrowDown,
            action: { kind: "move", index: index + 1 },
            disabled: index === steps.length - 1,
          },
          {
            label: step.enabled ? "Disable" : "Enable",
            icon: step.enabled ? CircleOff : CircleCheck,
            action: { kind: "toggle" },
          },
          { label: "Rename step", icon: Pencil, action: { kind: "rename" } },
          { label: "Set timeout", icon: Timer, action: { kind: "timeout" } },
          { label: "Duplicate step", icon: Copy, action: { kind: "duplicate" } },
          { label: "Remove step", icon: Trash2, action: { kind: "remove" } },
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
            className={`${listRowClass} gap-2 pl-2 ${dragged === step.id ? "opacity-60" : ""} ${
              step.id === selectedId ? listRowSelectedClass : "bg-surface-container"
            }`}
          >
            <span
              title="Drag to reorder; Alt+Up or Alt+Down"
              className={`flex cursor-grab items-center gap-1 ${step.id === selectedId ? "" : "text-on-surface-variant"}`}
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
              className="min-w-0 flex-1 py-2 text-left focus-visible:-outline-offset-2"
            >
              <span className="block truncate text-sm">{step.name}</span>
              <span
                className={`flex items-center gap-2 text-xs ${step.id === selectedId ? "" : "text-on-surface-variant"}`}
              >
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
                <span className={`block truncate text-xs ${step.id === selectedId ? "" : "text-on-surface-variant"}`}>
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
                <IconButton
                  icon={EllipsisVertical}
                  label={`Actions for step ${step.name}`}
                  tooltip={null}
                  size="dense"
                  disabled={busy}
                  className="text-inherit"
                />
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
                  {items.map((item) => (
                    <DropdownMenu.Item
                      key={item.label}
                      disabled={item.disabled ?? false}
                      className={`${menuItemClass} ${item.action.kind === "remove" ? menuDangerClass : ""}`}
                      onSelect={() => onAction(step, item.action)}
                    >
                      <item.icon size={18} aria-hidden /> {item.label}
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
