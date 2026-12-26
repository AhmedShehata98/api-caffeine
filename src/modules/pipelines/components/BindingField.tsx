import { useQuery } from "@tanstack/react-query";
import { Braces, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { editableBindings, type EditableBinding } from "../../../lib/ipc/pipelines";
import { unwrap } from "../../../lib/query";
import { smallOutlinedButtonClass, smallTextButtonClass } from "../../../components/buttons";
import { IconButton } from "../../../components/IconButton";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { fieldClass } from "./SaveDialog";
import { earlierSteps, environmentExpression, insertVariable } from "../services/variables";
import { useUsableVariables } from "../hooks/useUsableVariables";
import { VariablePicker, type PickerContext } from "./VariablePicker";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  context: PickerContext;
  disabled: boolean;
  /** The field holds JSON, so a variable goes in as a string. */
  json?: boolean;
  rows?: number;
  autoFocus?: boolean;
}

interface Selection {
  start: number;
  end: number;
}

const chipClass = `${smallOutlinedButtonClass} max-w-full shrink! text-xs!`;

/** A text field with variable insertion and binding chips. Port of `PipelineBindingControls`. */
export function BindingField({ label, value, onChange, context, disabled, json = false, rows, autoFocus }: Props) {
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState<Selection>({ start: value.length, end: value.length });
  const [picking, setPicking] = useState<{ range: Selection; binding?: EditableBinding; source?: string } | null>(null);
  const shownPicking = useDialogValue(picking);
  const restore = useRef<number | null>(null);
  const environment = useUsableVariables();
  const bindings = useQuery<EditableBinding[]>({
    queryKey: ["editable-bindings", value, json],
    queryFn: () => unwrap(editableBindings(value, json)),
    gcTime: 0,
    placeholderData: (previous) => previous,
  });

  useLayoutEffect(() => {
    if (restore.current === null) return;
    input.current?.focus();
    input.current?.setSelectionRange(restore.current, restore.current);
    restore.current = null;
  });

  const replace = (range: Selection, expression: string) => {
    const next = insertVariable(value, range, expression, json);
    restore.current = next.cursor;
    setCursor({ start: next.cursor, end: next.cursor });
    onChange(next.text);
  };

  // While `{{partial` is being typed, offer what would complete it.
  const at = Math.min(cursor.end, value.length);
  const open = cursor.start === cursor.end && at >= 2 ? value.lastIndexOf("{{", at - 2) : -1;
  const partial = open < 0 ? null : value.slice(open + 2, at);
  const completing = partial !== null && !/[{}"]/.test(partial);
  const completion = completing ? { start: open, end: value.startsWith("}}", at) ? at + 2 : at } : null;
  const needle = (partial ?? "").trim().toLowerCase();
  const variableQuery = needle.replace(/^env\./, "");
  const stepQuery = needle.replace(/^steps\./, "");

  const chipLabel = (b: EditableBinding) => {
    if (b.environmentKey !== null) return `Environment → ${b.environmentKey}`;
    const name = context.steps.find((s) => s.id === b.stepId)?.name ?? "Missing step";
    return `${name} → ${b.field}${b.suffix}`;
  };

  const shared = {
    ref: input,
    value,
    disabled,
    autoFocus,
    "aria-label": label,
    onChange: (event: { target: { value: string; selectionStart: number | null; selectionEnd: number | null } }) => {
      // Not every edit reports a selection change, so typing moves the cursor here too.
      setCursor({ start: event.target.selectionStart ?? 0, end: event.target.selectionEnd ?? 0 });
      onChange(event.target.value);
    },
    onSelect: (event: { currentTarget: { selectionStart: number | null; selectionEnd: number | null } }) =>
      setCursor({
        start: event.currentTarget.selectionStart ?? 0,
        end: event.currentTarget.selectionEnd ?? 0,
      }),
  };

  return (
    <div>
      <span className="text-on-surface-variant">{label}</span>
      {rows ? (
        <textarea {...shared} rows={rows} spellCheck={false} className={`${fieldClass} font-mono text-xs`} />
      ) : (
        <input {...shared} className={`${fieldClass} font-mono`} />
      )}
      <p className="mt-1 text-xs text-on-surface-variant">Use variables for secret values.</p>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          // The field keeps its selection after losing focus.
          const element = input.current;
          const selected = {
            start: element?.selectionStart ?? value.length,
            end: element?.selectionEnd ?? value.length,
          };
          setPicking({ range: completion ?? selected });
        }}
        className={`${smallTextButtonClass} -ml-3 mt-1`}
      >
        <Braces size={16} aria-hidden /> Insert variable
      </button>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {completion && !disabled ? (
          <>
            {needle.startsWith("steps.")
              ? null
              : environment.variables
                  .filter((v) => v.key.toLowerCase().includes(variableQuery))
                  .slice(0, 4)
                  .map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      className={chipClass}
                      onClick={() => replace(completion, environmentExpression(v.key))}
                    >
                      <span className="truncate">env.{v.key}</span>
                    </button>
                  ))}
            {needle.startsWith("env.")
              ? null
              : earlierSteps(context.steps, context.stepId)
                  .filter((s) => s.name.toLowerCase().includes(stepQuery) || s.id.toLowerCase().includes(stepQuery))
                  .slice(0, 4)
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={chipClass}
                      onClick={() => setPicking({ range: completion, source: s.id })}
                    >
                      <span className="truncate">Step · {s.name}</span>
                    </button>
                  ))}
          </>
        ) : null}
        {(bindings.data ?? []).slice(0, 24).map((b) => (
          <span key={b.start} className="flex max-w-full items-center rounded-full bg-surface-highest">
            <button
              type="button"
              disabled={disabled}
              title={`Edit ${value.slice(b.start, b.end)}`}
              onClick={() => setPicking({ range: b, binding: b })}
              className="min-w-0 truncate py-1.5 pl-3 text-xs"
            >
              {chipLabel(b)}
            </button>
            <IconButton
              icon={X}
              label={`Clear binding ${chipLabel(b)}`}
              tooltip={null}
              size="compact"
              disabled={disabled}
              onClick={() => {
                restore.current = b.start;
                setCursor({ start: b.start, end: b.start });
                onChange(value.slice(0, b.start) + value.slice(b.end));
              }}
              className="mx-1"
            />
          </span>
        ))}
      </div>
      {shownPicking ? (
        <VariablePicker
          context={context}
          initial={{
            stepId: shownPicking.source ?? shownPicking.binding?.stepId ?? null,
            field: shownPicking.binding?.field ?? null,
            suffix: shownPicking.binding?.suffix ?? "",
          }}
          onClose={() => setPicking(null)}
          onPick={(expression) => {
            replace(shownPicking.range, expression);
            setPicking(null);
          }}
        />
      ) : null}
    </div>
  );
}
