import { CircleCheck, CircleX, Clock, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { denseFieldClass, selectClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import {
  checkKinds,
  checkTitle,
  newRule,
  type CheckOutcome,
  type CheckRule,
  type ConnectionCheck,
} from "../../services/checks";
import { segmentedListClass } from "../styles";

interface Props {
  checks: ConnectionCheck[];
  outcomes: Map<string, CheckOutcome>;
  webSocket: boolean;
  onChange: (change: (checks: ConnectionCheck[]) => ConnectionCheck[]) => void;
}

const marks = {
  passed: { icon: CircleCheck, word: "Passed", tone: "text-status-2xx" },
  failed: { icon: CircleX, word: "Failed", tone: "text-error" },
  waiting: { icon: Clock, word: "Waiting", tone: "text-on-surface-variant" },
};

const waiting: CheckOutcome = { state: "waiting", note: "" };

function Field({ label, value, onChange, numeric = false }: { label: string; value: string; onChange: (value: string) => void; numeric?: boolean }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-on-surface-variant">
      {label}
      <input
        value={value}
        inputMode={numeric ? "decimal" : undefined}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        className={`${denseFieldClass} font-mono`}
      />
    </label>
  );
}

/** A time in seconds, kept as typed until it reads as a number. */
function Seconds({ label, ms, onChange }: { label: string; ms: number; onChange: (ms: number) => void }) {
  const [typed, setTyped] = useState(() => String(ms / 1000));
  return (
    <Field
      label={label}
      numeric
      value={typed}
      onChange={(value) => {
        setTyped(value);
        const seconds = Number(value);
        if (value.trim() !== "" && seconds >= 0 && Number.isFinite(seconds)) onChange(Math.round(seconds * 1000));
      }}
    />
  );
}

function RuleFields({ rule, onChange }: { rule: CheckRule; onChange: (rule: CheckRule) => void }) {
  switch (rule.type) {
    case "firstMessage":
    case "delivery":
      return <Seconds label="Within (seconds)" ms={rule.withinMs} onChange={(withinMs) => onChange({ ...rule, withinMs })} />;
    case "silence":
      return <Seconds label="Longest silence (seconds)" ms={rule.maxMs} onChange={(maxMs) => onChange({ ...rule, maxMs })} />;
    case "match":
      return (
        <>
          <Field label="Field path (empty: whole message)" value={rule.path} onChange={(path) => onChange({ ...rule, path })} />
          <Field label="Value" value={rule.equals} onChange={(equals) => onChange({ ...rule, equals })} />
          <Seconds label="Within (seconds)" ms={rule.withinMs} onChange={(withinMs) => onChange({ ...rule, withinMs })} />
        </>
      );
    case "closeCode":
      return (
        <Field
          label="Code"
          numeric
          value={String(rule.code)}
          onChange={(value) => onChange({ ...rule, code: Math.min(4999, Number(value.replace(/\D/g, ""))) })}
        />
      );
    case "json":
      return null;
  }
}

/** How many passed, then each check with what was measured (S12). */
export function ChecksPanel({ checks, outcomes, webSocket, onChange }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const states = checks.map((check) => (outcomes.get(check.id) ?? waiting).state);
  const passed = states.filter((s) => s === "passed").length;
  const failed = states.filter((s) => s === "failed").length;

  const add = (value: string) => {
    const kind = checkKinds.find((k) => k.value === value)?.value;
    if (!kind) return;
    const id = crypto.randomUUID();
    onChange((list) => [...list, { id, rule: newRule(kind) }]);
    setEditing(kind === "json" ? null : id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto px-3 py-2.5">
      {checks.length > 0 ? (
        <p className="flex items-baseline gap-2">
          <span className={`font-headline text-2xl ${failed > 0 ? "text-error" : passed === checks.length ? "text-status-2xx" : ""}`}>
            {passed} of {checks.length}
          </span>
          <span className="text-sm text-on-surface-variant">
            {failed > 0 ? `${failed} failed` : passed === checks.length ? "All checks pass" : "Waiting for more messages"}
          </span>
        </p>
      ) : (
        <p className="text-sm text-on-surface-variant">No checks. Add one to get pass or fail from this connection.</p>
      )}
      <ul className={segmentedListClass}>
        {checks.map((check) => {
          const outcome = outcomes.get(check.id) ?? waiting;
          const { icon: Icon, word, tone } = marks[outcome.state];
          const title = checkTitle(check.rule);
          return (
            <li key={check.id}>
              <div className="flex flex-col gap-2 p-2.5">
                <div className="flex items-center gap-2.5">
                  <Icon size={18} aria-hidden className={`shrink-0 ${tone}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={title}>
                      {title}
                    </p>
                    <p className="truncate text-xs text-on-surface-variant">
                      {check.rule ? `${word}${outcome.note ? `. ${outcome.note}` : ""}` : "Not supported here"}
                    </p>
                  </div>
                  {check.rule && check.rule.type !== "json" ? (
                    <IconButton
                      icon={Pencil}
                      label={`Edit ${title}`}
                      tooltip="Edit"
                      size="dense"
                      aria-expanded={editing === check.id}
                      onClick={() => setEditing(editing === check.id ? null : check.id)}
                    />
                  ) : null}
                  <IconButton
                    icon={Trash2}
                    label={`Remove ${title}`}
                    tooltip="Remove"
                    size="dense"
                    onClick={() => onChange((list) => list.filter((c) => c.id !== check.id))}
                  />
                </div>
                {check.rule && editing === check.id ? (
                  <div className="flex flex-wrap gap-2">
                    <RuleFields
                      rule={check.rule}
                      onChange={(rule) => onChange((list) => list.map((c) => (c.id === check.id ? { id: c.id, rule } : c)))}
                    />
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <select aria-label="Add a check" value="" onChange={(e) => add(e.target.value)} className={`${selectClass} shrink-0 self-start`}>
        <option value="">Add a check…</option>
        {checkKinds
          .filter((kind) => webSocket || !kind.webSocketOnly)
          .map((kind) => (
            <option key={kind.value} value={kind.value}>
              {kind.label}
            </option>
          ))}
      </select>
    </div>
  );
}
