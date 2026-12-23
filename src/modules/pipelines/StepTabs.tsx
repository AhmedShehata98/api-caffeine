import { Eye, EyeOff, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import type { AssertionInput, OverrideView, StepDetails } from "../../lib/ipc/pipelines";
import type { KeyedKind } from "./OverrideDialogs";
import type { StepSummary } from "./models";

/** What the Inputs, Outputs and Tests tabs ask the editor to do. */
export type DetailAction =
  | { kind: "override"; target: KeyedKind; existing: OverrideView | undefined }
  | { kind: "body" }
  | { kind: "reset"; target: KeyedKind | "body"; name: string | null }
  | { kind: "assertion"; existing: AssertionInput | undefined }
  | { kind: "removeAssertion"; id: string }
  | { kind: "paths" }
  | { kind: "outputs" }
  | { kind: "preview" };

interface Props {
  step: StepSummary;
  details: StepDetails | undefined;
  busy: boolean;
  onDetail: (action: DetailAction) => void;
}

const iconClass = "rounded-full p-1.5 hover:bg-surface-high disabled:opacity-50";

function IconButton(props: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className={iconClass}
    >
      {props.children}
    </button>
  );
}

function Row({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-1 text-sm">
      <div className="min-w-0 flex-1">
        <p className="truncate">{title}</p>
        {note === undefined ? null : <p className="truncate text-xs text-on-surface-variant">{note}</p>}
      </div>
      {children}
    </div>
  );
}

export function InputsTab({ details, busy, onDetail }: Props) {
  if (!details) return <p className="text-sm">Loading…</p>;
  const keyed = (target: "header" | "query") => {
    const rows = details.overrides.filter((o) => o.target === target);
    return (
      <section className="space-y-1">
        <Row title={target === "header" ? "Header overrides" : "Query overrides"}>
          <IconButton
            label={`Add ${target} override`}
            disabled={busy}
            onClick={() => onDetail({ kind: "override", target, existing: undefined })}
          >
            <Plus size={16} aria-hidden />
          </IconButton>
        </Row>
        {rows.length === 0 ? (
          <p className="text-xs text-on-surface-variant">
            {target === "header"
              ? "Headers inherited from the saved request."
              : "Query parameters inherited from the saved request."}
          </p>
        ) : null}
        {rows.map((o) => {
          const suffix = target === "header" ? "override" : "query override";
          return (
            <Row key={o.name} title={o.name} note={o.removed ? "Removed" : "Overridden"}>
              <IconButton
                label={`Edit ${o.name} ${suffix}`}
                disabled={busy || !o.editable}
                onClick={() => onDetail({ kind: "override", target, existing: o })}
              >
                <Pencil size={16} aria-hidden />
              </IconButton>
              <IconButton
                label={`Reset ${o.name} ${suffix}`}
                disabled={busy}
                onClick={() => onDetail({ kind: "reset", target, name: o.name })}
              >
                <RotateCcw size={16} aria-hidden />
              </IconButton>
            </Row>
          );
        })}
      </section>
    );
  };

  const url = details.overrides.find((o) => o.target === "url");
  const hasUrl = details.urlOverridden;
  const { body } = details;
  const hasBody = body.state !== "inherited";
  return (
    <>
      {keyed("header")}
      {keyed("query")}
      <Row title="URL" note={hasUrl ? "Overridden" : "Inherited"}>
        <IconButton
          label={hasUrl ? "Edit URL override" : "Add URL override"}
          disabled={busy || (hasUrl && !url?.editable)}
          onClick={() => onDetail({ kind: "override", target: "url", existing: url })}
        >
          {hasUrl ? <Pencil size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
        </IconButton>
        {hasUrl ? (
          <IconButton
            label="Reset URL override"
            disabled={busy}
            onClick={() => onDetail({ kind: "reset", target: "url", name: null })}
          >
            <RotateCcw size={16} aria-hidden />
          </IconButton>
        ) : null}
      </Row>
      <Row title="Body" note={!hasBody ? "Inherited" : body.state === "removed" ? "Removed" : "Overridden"}>
        <IconButton
          label={hasBody ? "Edit body override" : "Add body override"}
          disabled={busy || !body.editable}
          onClick={() => onDetail({ kind: "body" })}
        >
          {hasBody ? <Pencil size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
        </IconButton>
        {hasBody ? (
          <IconButton
            label="Reset body override"
            disabled={busy}
            onClick={() => onDetail({ kind: "reset", target: "body", name: null })}
          >
            <RotateCcw size={16} aria-hidden />
          </IconButton>
        ) : null}
      </Row>
      {hasBody && body.bodyType !== null && !body.editable ? (
        <p className="text-xs text-on-surface-variant">
          This body override cannot be edited for the current request type. Reset it to continue.
        </p>
      ) : null}
    </>
  );
}

const linkClass = "flex items-center gap-2 py-1 text-sm text-primary disabled:opacity-50";

export function OutputsTab({ step, details, busy, onDetail }: Props) {
  const marked = details?.sensitivePaths ? details.sensitivePaths.split("\n").length : 0;
  return (
    <>
      <button type="button" disabled={!step.enabled} className={linkClass} onClick={() => onDetail({ kind: "outputs" })}>
        <Eye size={16} aria-hidden /> Step outputs
      </button>
      <p className="text-sm font-medium">Sensitive response paths</p>
      <p className="text-sm">{marked} marked</p>
      <button
        type="button"
        disabled={busy || !details}
        className={linkClass}
        onClick={() => onDetail({ kind: "paths" })}
      >
        <EyeOff size={16} aria-hidden /> Edit sensitive paths
      </button>
    </>
  );
}

export function AssertionsSection({ details, busy, onDetail }: Props) {
  const assertions = details?.assertions ?? [];
  const hasStatus = assertions.some((a) => a.input?.source === "status" && a.input.enabled);
  return (
    <section className="space-y-1">
      <Row title="Assertions">
        <IconButton
          label="Add assertion"
          disabled={busy}
          onClick={() => onDetail({ kind: "assertion", existing: undefined })}
        >
          <Plus size={16} aria-hidden />
        </IconButton>
      </Row>
      {hasStatus ? null : <p className="text-sm">Default: status 200–299</p>}
      {assertions.map((a, index) => (
        // Stored assertions may lack an ID, so the position is the fallback.
        // oxlint-disable-next-line react/no-array-index-key
        <Row key={a.id ?? index} title={a.label}>
          <IconButton
            label="Edit assertion"
            disabled={busy || !a.input}
            onClick={() => a.input && onDetail({ kind: "assertion", existing: a.input })}
          >
            <Pencil size={16} aria-hidden />
          </IconButton>
          <IconButton
            label="Remove assertion"
            disabled={busy || a.id === null}
            onClick={() => a.id !== null && onDetail({ kind: "removeAssertion", id: a.id })}
          >
            <Trash2 size={16} aria-hidden />
          </IconButton>
        </Row>
      ))}
    </section>
  );
}
