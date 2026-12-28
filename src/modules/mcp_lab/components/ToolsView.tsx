import { useQuery } from "@tanstack/react-query";
import { Copy, Play, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Failure } from "../../../lib/failure";
import {
  checkMcpArguments,
  listMcpTools,
  planMcpSchema,
  restoreMcpForm,
  type McpSchemaPlan,
  type McpTool,
} from "../../../lib/ipc/mcp";
import { failureMessage, unwrap } from "../../../lib/query";
import { askConfirm } from "../../../components/dialog/dialogs";
import { CodeView } from "../../../components/CodeView";
import { filledButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { showFailure } from "../../../components/toast/toast";
import { copyText } from "../../../components/copy";
import { IconButton } from "../../../components/IconButton";
import { EmptyView, ErrorView, LoadingView } from "../../../components/StateView";
import { SelectField } from "../../../components/TextField";
import { useLabPreferences } from "../store/preferences";
import { SchemaForm } from "./SchemaForm";
import { argumentsText, jsonValue } from "../services/toolForm";
import { ToolResult } from "./ToolResult";
import { useToolWork } from "../store/toolWork";
import { useWork } from "../hooks/useWork";

interface Props {
  serverId: string;
  /** The token of the connection this view belongs to. */
  connection: number;
  onOpenResources?: () => void;
}

/** What the user is editing for the picked tool. */
interface Selection {
  tool: McpTool;
  plan: McpSchemaPlan;
  value: unknown;
  raw: boolean;
}

const objectOnly = "Arguments must be a JSON object.";

function jsonError(error: unknown): string {
  const at = error instanceof Error ? /position (\d+)/.exec(error.message) : null;
  return at?.[1] === undefined ? "Invalid JSON." : `Invalid JSON at offset ${at[1]}.`;
}

type Parsed = { ok: true; value: unknown } | { ok: false };

function parse(text: string): Parsed {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

const isObject = (value: unknown): boolean => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Plans the form for a tool and fits saved text into it. Text that is not JSON
 * opens the raw editor. Port of `_select`.
 */
async function prepare(
  tool: McpTool,
  existing: string | null,
  preferRaw: boolean,
): Promise<{ ok: true; selection: Selection; text: string } | { ok: false; failure: Failure }> {
  const plan = await planMcpSchema(tool.inputSchema);
  if (!plan.ok) return { ok: false, failure: plan.failure };
  if (plan.value.kind === "raw") {
    return { ok: true, selection: { tool, plan: plan.value, value: {}, raw: true }, text: existing ?? "{}" };
  }
  let raw = preferRaw;
  let value = plan.value.spec.initial;
  if (existing !== null) {
    const parsed = parse(existing);
    if (parsed.ok) {
      const restored = await restoreMcpForm(tool.inputSchema, parsed.value);
      if (restored.ok) value = restored.value;
    } else {
      raw = true;
    }
  }
  return {
    ok: true,
    selection: { tool, plan: plan.value, value, raw },
    text: existing ?? argumentsText(value),
  };
}

/** Call a tool with a form or raw JSON. Port of `McpToolsView`. */
export function ToolsView({ serverId, connection, onOpenResources }: Props) {
  const tools = useQuery({
    queryKey: ["mcp-tools", serverId, connection],
    queryFn: () => unwrap(listMcpTools(serverId)),
    staleTime: 0,
    gcTime: 0,
  });
  const work = useWork(serverId, connection);
  const prefs = useLabPreferences((s) => s.prefs);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(work.draft.text);
  /** A newer pick replaces an older one that is still being prepared. */
  const picks = useRef(0);
  const running = work.running;
  const listed = tools.data;

  const saveDraft = useCallback(
    (tool: string | null, next: string, raw: boolean) =>
      useToolWork.getState().setDraft(serverId, connection, { tool, text: next, raw }),
    [serverId, connection],
  );

  const select = useCallback(
    async (tool: McpTool, existing: string | null, preferRaw: boolean) => {
      const pick = ++picks.current;
      const prepared = await prepare(tool, existing, preferRaw);
      if (pick !== picks.current) return;
      if (!prepared.ok) {
        showFailure(prepared.failure);
        return;
      }
      setSelection(prepared.selection);
      setText(prepared.text);
      setErrors({});
      setError(null);
      saveDraft(tool.name, prepared.text, prepared.selection.raw);
    },
    [saveDraft],
  );

  // A tool the server no longer lists is let go of; a changed one is read again.
  const picked = selection !== null && listed?.some((t) => t.name === selection.tool.name) !== false ? selection : null;
  const pickedName = picked?.tool.name ?? work.draft.tool;
  useEffect(() => {
    if (!listed || pickedName === null) return;
    const found = listed.find((tool) => tool.name === pickedName);
    if (!found) {
      picks.current++;
      saveDraft(null, "{}", false);
      return;
    }
    if (JSON.stringify(found) === JSON.stringify(picked?.tool)) return;
    const hydrating = picked === null;
    // It sets state only after the schema plan has come back from Rust.
    // oxlint-disable-next-line react/set-state-in-effect
    void select(
      found,
      hydrating ? work.draft.text : text,
      hydrating ? work.draft.raw || prefs.rawToolEditor : picked.raw,
    );
    // Only a new list or a different pick should re-run this.
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [listed, pickedName]);

  const edit = (value: unknown) => {
    if (selection === null) return;
    const next = argumentsText(value);
    setSelection({ ...selection, value });
    setText(next);
    setErrors({});
    setError(null);
    saveDraft(selection.tool.name, next, false);
  };

  const editText = (next: string) => {
    if (selection === null) return;
    setText(next);
    saveDraft(selection.tool.name, next, true);
  };

  const showRaw = async (raw: boolean) => {
    if (selection === null || selection.plan.kind !== "form") {
      return;
    }
    const schema = selection.tool.inputSchema;
    let next = text;
    let value = selection.value;
    if (raw) {
      const checked = await checkMcpArguments(schema, selection.value, true);
      next =
        checked.ok && checked.value.outcome === "valid"
          ? JSON.stringify(checked.value.arguments)
          : argumentsText(selection.value);
    } else {
      const checked = await checkMcpArguments(schema, text, false);
      if (!checked.ok) {
        setError(checked.failure.message);
        return;
      }
      if (checked.value.outcome === "invalid") {
        setError(checked.value.message);
        return;
      }
      const restored = await restoreMcpForm(schema, checked.value.arguments);
      if (!restored.ok) {
        setError(restored.failure.message);
        return;
      }
      value = restored.value;
    }
    setSelection({ ...selection, value, raw });
    setText(next);
    setError(null);
    setErrors({});
    saveDraft(selection.tool.name, next, raw);
    void useLabPreferences.getState().update({ rawToolEditor: raw });
  };

  const call = async () => {
    if (selection === null || running) return;
    const { tool } = selection;
    setErrors({});
    setError(null);
    let sending = text;
    if (selection.plan.kind === "form" && !selection.raw) {
      const checked = await checkMcpArguments(tool.inputSchema, selection.value, true);
      if (!checked.ok) {
        setError(checked.failure.message);
        return;
      }
      if (checked.value.outcome === "invalid") {
        setErrors(checked.value.fields);
        setError(checked.value.message);
        return;
      }
      sending = JSON.stringify(checked.value.arguments);
      setText(sending);
    } else {
      try {
        if (!isObject(JSON.parse(text))) {
          setError(objectOnly);
          return;
        }
      } catch (failure) {
        setError(jsonError(failure));
        return;
      }
    }
    saveDraft(tool.name, sending, selection.raw);
    if (tool.annotations?.destructiveHint === true && prefs.confirmDestructiveTools) {
      const allowed = await askConfirm({
        title: "Call destructive tool?",
        message: `"${tool.name}" is marked destructive by the server. Annotations are hints, not guarantees.`,
        confirmLabel: "Call tool",
        destructive: true,
      });
      if (!allowed) return;
      if (useToolWork.getState().work[serverId]?.draft.text !== sending) {
        setError("Arguments changed. Review and call again.");
        return;
      }
    }
    await useToolWork.getState().call(serverId, connection, tool, selection.plan.kind === "form");
  };

  // Ctrl+Enter calls the tool, wherever the focus is in this view.
  const callRef = useRef(call);
  useEffect(() => {
    callRef.current = call;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key === "Enter") {
        event.preventDefault();
        void callRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tool = picked?.tool ?? null;
  const planForm = picked?.plan.kind === "form" ? picked.plan.spec : null;
  const argumentsJson = picked?.raw ? text : picked === null ? "{}" : JSON.stringify(jsonValue(picked.value));

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-headline text-title-l">Tools</h3>
        <IconButton
          icon={RefreshCw}
          label="Refresh tools"
          disabled={tools.isFetching}
          onClick={() => void tools.refetch()}
        />
      </div>
      {tools.isPending ? <LoadingView label="Loading tools…" /> : null}
      {tools.isError ? <ErrorView message={failureMessage(tools.error)} onRetry={() => void tools.refetch()} /> : null}
      {listed ? (
        listed.length === 0 ? (
          <EmptyView message="This server lists no tools." />
        ) : (
          <div className="mt-3">
            <SelectField
              label="Select tool"
              disabled={running}
              value={tool?.name ?? ""}
              onChange={(e) => {
                const chosen = listed.find((t) => t.name === e.target.value);
                if (chosen) void select(chosen, null, false);
              }}
            >
              {tool === null ? <option value="" /> : null}
              {listed.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.title ?? t.name}
                </option>
              ))}
            </SelectField>
          </div>
        )
      ) : null}
      {tool !== null && picked !== null ? (
        <div className="mt-4 space-y-4">
          <p className="text-sm">{tool.description ?? tool.name}</p>
          <div className="flex flex-wrap gap-2 text-xs">
            {tool.annotations?.readOnlyHint === true ? <Hint>Read-only hint</Hint> : null}
            {tool.annotations?.destructiveHint === true ? <Hint>Destructive hint</Hint> : null}
            {tool.annotations?.idempotentHint === true ? <Hint>Idempotent hint</Hint> : null}
          </div>
          <SegmentedControl
            label="Argument editor"
            value={picked.raw ? "json" : "form"}
            options={[
              { value: "form", label: "Form", disabled: planForm === null || running },
              { value: "json", label: "JSON", disabled: running },
            ]}
            onChange={(next) => void showRaw(next === "json")}
          />
          {picked.plan.kind === "raw" ? <p className="text-sm">{picked.plan.reason}</p> : null}
          {picked.raw ? (
            <div className="h-56">
              <CodeView value={text} onChange={editText} language="json" label="Tool arguments JSON" readOnly={false} />
            </div>
          ) : planForm ? (
            <SchemaForm spec={planForm} value={picked.value} onChange={edit} errors={errors} enabled={!running} />
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-error">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <button type="button" className={filledButtonClass} disabled={running} onClick={() => void call()}>
              <Play size={18} aria-hidden /> {running ? "Calling…" : "Call tool · Ctrl+Enter"}
            </button>
            <button
              type="button"
              className={textButtonClass}
              onClick={() => void copyText(argumentsJson, "Arguments copied")}
            >
              <Copy size={16} aria-hidden /> Copy arguments JSON
            </button>
          </div>
        </div>
      ) : null}
      <ToolResult
        serverId={serverId}
        connection={connection}
        work={work}
        onClear={() => useToolWork.getState().clearResult(serverId, connection)}
        onOpenResources={onOpenResources}
      />
    </div>
  );
}

function Hint({ children }: { children: string }) {
  return <span className="rounded-tag border border-outline-variant px-2 py-1">{children}</span>;
}
