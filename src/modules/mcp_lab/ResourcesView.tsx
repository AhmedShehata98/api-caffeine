import { Eye, RefreshCw, ChevronDown, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { completeMcpTemplate, mcpTemplateState, type McpTemplateInput, type McpTemplateState } from "../../lib/ipc/mcp";
import { filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import { fieldClass } from "../../lib/ui/forms";
import { SegmentedControl } from "../../lib/ui/SegmentedControl";
import { useConnections } from "./connections";
import { JsonResult } from "./JsonResult";
import { ResourceContentView } from "./ResourceContentView";
import { type ResourceList, useResourceList } from "./resourceList";
import { useSession, useSessionWork } from "./sessionWork";
import { TemplateForm } from "./TemplateForm";

interface Props {
  serverId: string;
  /** The token of the connection this view belongs to. */
  connection: number;
}

type Mode = "resources" | "templates";

/** What the template form shows. Null: the URI is typed by hand. */
interface Shown {
  source: string;
  state: McpTemplateState;
}

function Listing({
  list,
  templates,
  disabled,
  selected,
  onPick,
  onMore,
}: {
  list: ResourceList;
  templates: boolean;
  disabled: boolean;
  selected: string;
  onPick: (uri: string) => void;
  onMore: () => void;
}) {
  return (
    <div className="space-y-2">
      {list.loading ? <div role="progressbar" className="h-1 w-full animate-pulse rounded bg-primary" /> : null}
      {!list.loading && list.items.length === 0 && list.failure === null ? (
        <p className="text-sm">
          {templates ? "This server has no templates." : "This server has no resources. Enter a URI below or refresh."}
        </p>
      ) : null}
      {list.items.length > 0 ? (
        <ul className="max-h-60 overflow-y-auto rounded-card border border-outline-variant">
          {list.items.map((item, index) => (
            <li key={`${item.uri}-${index}`}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={selected === item.uri}
                onClick={() => onPick(item.uri)}
                className={`block w-full px-3 py-2 text-left hover:bg-surface-high disabled:opacity-50 ${
                  selected === item.uri ? "bg-primary-container text-on-primary-container" : ""
                }`}
              >
                <span className="block truncate text-sm font-medium">{item.name}</span>
                <span className="block truncate font-mono text-xs">{item.uri}</span>
                {item.description ? <span className="block truncate text-xs">{item.description}</span> : null}
                <span className="block truncate text-xs text-on-surface-variant">
                  {item.mimeType ?? "Unknown MIME type"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {list.failure !== null ? (
        <>
          <p className="text-sm">{list.failure}</p>
          {list.nextCursor !== null || list.items.length === 0 ? (
            <button type="button" className={textButtonClass} disabled={list.loading} onClick={onMore}>
              Retry resource list
            </button>
          ) : null}
        </>
      ) : list.nextCursor !== null ? (
        <button type="button" className={`${textButtonClass} gap-2`} disabled={list.loading} onClick={onMore}>
          <ChevronDown size={16} aria-hidden /> Load next page
        </button>
      ) : null}
    </div>
  );
}

/** Browse, fill in and read resources. Port of `McpResourcesView`. */
export function ResourcesView({ serverId, connection }: Props) {
  const capabilities = useConnections((s) => s.connections[serverId]?.capabilities);
  const available = capabilities?.includes("resources") === true;
  const completions = capabilities?.includes("completions") === true;
  const session = useSession(serverId, connection);
  const patch = useSessionWork((s) => s.patch);
  const run = session.resourceRun;
  const running = run.running;
  const [mode, setMode] = useState<Mode>(session.template.source === null ? "resources" : "templates");
  const resources = useResourceList(serverId, false, available);
  const templates = useResourceList(serverId, true, available);
  const [shown, setShown] = useState<Shown | null>(null);
  /** A newer change of the template replaces an older one still being checked. */
  const checks = useRef(0);

  const templateSource = session.template.source;
  const templateValues = session.template.values;
  const update = useCallback(
    async (source: string, values: McpTemplateInput[]) => {
      const check = ++checks.current;
      const result = await mcpTemplateState(source, values);
      if (check !== checks.current || !result.ok) return;
      const state = result.value;
      if (state.parseError !== null) {
        // Not a usable template: the text becomes a URI to edit.
        patch(serverId, connection, { resourceUri: source, template: { source: null, values: [] } });
        setShown({ source, state });
        return;
      }
      setShown({ source, state });
      patch(serverId, connection, {
        resourceUri: state.uri ?? "",
        template: { source, values },
      });
    },
    [serverId, connection, patch],
  );

  // A template left in the draft by an earlier visit is shown again.
  useEffect(() => {
    // Rust expands the template; this only shows what it answers.
    // oxlint-disable-next-line react/set-state-in-effect
    if (templateSource !== null) void update(templateSource, templateValues);
    // Only when the view opens.
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, []);

  const manual = (uri: string) => {
    checks.current++;
    setShown(null);
    patch(serverId, connection, { resourceUri: uri, template: { source: null, values: [] } });
  };

  const templateError =
    shown === null ? null : (shown.state.parseError ?? shown.state.expandError ?? null);
  const form = shown !== null && shown.state.parseError === null && templateSource !== null ? shown : null;

  const read = async () => {
    if (templateError !== null || running) return;
    await useSessionWork.getState().readResource(serverId, connection);
  };
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key === "Enter") {
        event.preventDefault();
        void readRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const outcome = run.outcome;
  const reads = outcome?.ok ? outcome.value : null;
  const shownList = mode === "templates" ? templates : resources;

  return (
    <div className="h-full space-y-4 overflow-y-auto p-6">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-headline text-xl">Resources</h3>
        <button
          type="button"
          title="Refresh resource list"
          aria-label="Refresh resource list"
          onClick={() => (mode === "templates" ? templates.refresh() : resources.refresh())}
          className="rounded-full p-2 hover:bg-surface-high"
        >
          <RefreshCw size={18} aria-hidden />
        </button>
      </div>
      <SegmentedControl
        label="Resource list"
        value={mode}
        options={[
          { value: "resources", label: `Resources (${resources.list.items.length})` },
          { value: "templates", label: `Templates (${templates.list.items.length})` },
        ]}
        onChange={setMode}
      />
      {available ? (
        <Listing
          list={shownList.list}
          templates={mode === "templates"}
          disabled={running}
          selected={mode === "templates" ? (templateSource ?? "") : session.resourceUri}
          onPick={(uri) => {
            if (mode === "templates") void update(uri, []);
            else manual(uri);
          }}
          onMore={() => void shownList.loadNext()}
        />
      ) : (
        <p className="text-sm">Connect a server to browse resources.</p>
      )}
      {form ? (
        <TemplateForm
          key={connection}
          source={form.source}
          inputs={templateValues}
          state={form.state}
          enabled={!running}
          onChange={(values) => {
            // The form shows the new inputs at once; the URI follows when Rust has expanded them.
            patch(serverId, connection, { template: { source: form.source, values } });
            void update(form.source, values);
          }}
          complete={
            completions
              ? (name, inputs) => completeMcpTemplate(serverId, form.source, name, inputs)
              : null
          }
        />
      ) : null}
      {templateError ? <p className="text-sm">{templateError}</p> : null}
      <div className="space-y-1">
        <label htmlFor="resource-uri" className="block text-sm">
          Resource URI
        </label>
        <input
          id="resource-uri"
          className={`${fieldClass} font-mono`}
          disabled={running}
          value={session.resourceUri}
          onChange={(e) => manual(e.target.value)}
        />
        <p className="text-xs text-on-surface-variant">
          Review before reading. Editing this URI switches to manual input.
        </p>
      </div>
      <button
        type="button"
        className={`${filledButtonClass} gap-2`}
        disabled={running || templateError !== null}
        onClick={() => void read()}
      >
        <Eye size={18} aria-hidden /> Read resource · Ctrl+Enter
      </button>
      {running ? <div role="progressbar" className="h-1 w-full animate-pulse rounded bg-primary" /> : null}
      {outcome ? (
        <section aria-label="Read result" className="space-y-3 border-t border-outline-variant pt-4">
          <div className="flex items-center gap-3">
            <h4 className="min-w-0 flex-1 truncate font-medium">Read result · {run.submitted}</h4>
            <span className="text-sm">{run.durationMs ?? 0} ms</span>
            <button
              type="button"
              title="Clear resource result"
              aria-label="Clear resource result"
              onClick={() => useSessionWork.getState().clear(serverId, connection, "resourceRun")}
              className="rounded-full p-2 hover:bg-surface-high"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          {outcome.ok ? null : <p className="text-sm">{outcome.failure.message}</p>}
          {reads ? (
            <>
              {reads.contents.length === 0 ? <p className="text-sm">This resource returned no content.</p> : null}
              {reads.contents.map((contents, index) => (
                <div key={`${run.revision}-${index}`} className="pb-4">
                  <ResourceContentView contents={contents} />
                </div>
              ))}
              <JsonResult text={reads.rawText} label="Resource result JSON" />
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
