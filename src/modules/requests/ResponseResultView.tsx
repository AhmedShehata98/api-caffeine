import { ChevronDown, ChevronUp, Copy, Search, X } from "lucide-react";
import { Tabs } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";

import { CodeView, type CodeLanguage } from "../../lib/ui/CodeView";
import { SegmentedControl } from "../../lib/ui/SegmentedControl";
import { StatusChip } from "../../lib/ui/StatusChip";
import { useToasts } from "../../lib/ui/toast";
import { Tooltip } from "../../lib/ui/Tooltip";
import type { SchemaIssue } from "../../lib/ipc/bindings/schema_test";
import { responseJsonLocation } from "../../lib/ipc/requests";
import { ResponseSchemaInspector } from "./ResponseSchemaInspector";
import { openSchemaEditor } from "./schemaEditor";
import { clearSearch, searchStatus, startSearch, stepSearch, type SearchStatus } from "./bodySearch";
import { MindMapView } from "./MindMapView";
import {
  ancestorsOf,
  centerOn,
  findMindMapNodes,
  initialViewport,
  layoutMindMap,
  type Viewport,
} from "./mindMapLayout";
import { formatDuration, formatSize } from "./responseFormat";
import { useMindMap } from "./useMindMap";
import { useResponseBody } from "./useResponseBody";
import type { ResponseMeta } from "./models";

type Mode = "pretty" | "raw" | "mindMap";

const trigger =
  "flex h-10 items-center px-4 text-sm whitespace-nowrap border-b-2 border-transparent text-on-surface-variant hover:bg-surface-high data-[state=active]:border-primary data-[state=active]:text-on-surface";
const iconButton = "rounded-full p-1.5 text-on-surface-variant hover:bg-surface-high disabled:opacity-40";

/** How the formatted view is highlighted, from the response's content type. */
const languageOf = (response: ResponseMeta): CodeLanguage | null =>
  response.source === "json" ? "json" : response.source === null ? null : "xml";

/** Status, time and size, then Body and Headers. Port of `ResponseResultView`. */
export function ResponseResultView({
  response,
  schemaSource,
  currentSchema,
}: {
  response: ResponseMeta;
  schemaSource: string;
  currentSchema: string;
}) {
  const body = useResponseBody(response);
  const [tab, setTab] = useState("body");
  const [mode, setMode] = useState<Mode>(response.hasPretty ? "pretty" : "raw");
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<SearchStatus>({ count: 0, index: -1, capped: false });
  const view = useRef<EditorView | null>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const language = languageOf(response);
  const mapping = mode === "mindMap";
  const modes: { value: Mode; label: string }[] = [
    ...(response.hasPretty ? [{ value: "pretty" as const, label: "Pretty" }] : []),
    { value: "raw", label: "Raw" },
    ...(response.mindMapCandidate ? [{ value: "mindMap" as const, label: "Mind Map" }] : []),
  ];
  const mindMap = useMindMap(response.bodyId, mapping);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set([0]));
  const [viewport, setViewport] = useState<Viewport>(initialViewport);
  const [mapIndex, setMapIndex] = useState(0);
  const mapFrame = useRef<HTMLDivElement>(null);
  const map = mindMap.status === "ready" && mindMap.map.unavailableReason === null ? mindMap.map : null;
  const layout = useMemo(() => layoutMindMap(map?.nodes ?? [], expanded), [map, expanded]);
  const mapMatches = useMemo(() => (map && mapping ? findMindMapNodes(map, query) : []), [map, mapping, query]);
  const activeNode = finding && mapping ? (mapMatches[mapIndex] ?? null) : null;

  // Opens the branches above a node and puts it in the middle of the view.
  const revealNode = (id: number) => {
    if (!map) return;
    const open = new Set([...expanded, ...ancestorsOf(map.nodes, id)]);
    setExpanded(open);
    const at = layoutMindMap(map.nodes, open).positions.get(id);
    const rect = mapFrame.current?.getBoundingClientRect();
    if (at && rect) setViewport((v) => centerOn(at, { width: rect.width, height: rect.height }, v.scale));
  };

  const text =
    body.status === "ready" ? (mode === "pretty" && body.text.pretty !== null ? body.text.pretty : body.text.raw) : "";

  // A new text (Raw/Pretty) or a different query: search again from the top of what is shown.
  useEffect(() => {
    const editor = view.current;
    if (editor && finding && !mapping) setStatus(startSearch(editor, query));
    // `text` is not read here: a new text replaces the document, so the search runs again.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [text, finding, query, mapping]);

  // Opens the body at the place an issue points to, in the view that is shown.
  const jumpToIssue = async (issue: SchemaIssue) => {
    setTab("body");
    // The map has no text to point into: show the text view first.
    const shown = (mode === "pretty" || mapping) && response.hasPretty ? "pretty" : "raw";
    if (mapping) setMode(shown);
    const offset = await responseJsonLocation(response.bodyId, shown, issue.anchor);
    const editor = view.current;
    if (offset === null || !editor) return;
    const from = Math.min(offset, editor.state.doc.length);
    editor.dispatch({
      selection: { anchor: from, head: Math.min(from + 1, editor.state.doc.length) },
      scrollIntoView: true,
    });
    editor.focus();
  };

  const openFind = () => {
    setTab("body");
    setFinding(true);
    requestAnimationFrame(() => {
      findInput.current?.focus();
      findInput.current?.select();
    });
  };
  const closeFind = () => {
    setFinding(false);
    if (view.current) clearSearch(view.current);
  };
  const step = (direction: 1 | -1) => {
    if (mapping) {
      if (mapMatches.length === 0) return;
      const next = (mapIndex + direction + mapMatches.length) % mapMatches.length;
      setMapIndex(next);
      const id = mapMatches[next];
      if (id !== undefined) revealNode(id);
    } else if (view.current) {
      setStatus(stepSearch(view.current, query, direction));
    }
  };
  const changeQuery = (value: string) => {
    setQuery(value);
    setMapIndex(0);
    if (mapping && map) {
      const first = findMindMapNodes(map, value)[0];
      if (first !== undefined) revealNode(first);
    }
  };
  const changeMode = (next: Mode) => {
    setMode(next);
    setMapIndex(0);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      useToasts.getState().show("Body copied");
    } catch {
      useToasts.getState().show("Could not copy the body.");
    }
  };

  const matchCount = mapping ? mapMatches.length : status.count;
  const findStatus =
    query === ""
      ? ""
      : mapping && !map
        ? "Searching…"
        : matchCount === 0
          ? "No results"
          : mapping
            ? `${mapIndex + 1} / ${matchCount}`
            : `${status.index + 1} / ${matchCount}${status.capped ? "+" : ""}`;

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-surface"
      onKeyDown={(e) => {
        if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f" && tab === "body") {
          e.preventDefault();
          openFind();
        } else if (e.key === "Escape" && finding) {
          e.preventDefault();
          closeFind();
        }
      }}
    >
      <div className="flex items-center gap-2 px-2 pt-1">
        <div className="min-w-0 shrink">
          <StatusChip status={response.status} reason={response.reason} />
        </div>
        <span className="text-xs whitespace-nowrap text-on-surface-variant">{formatDuration(response.durationMs)}</span>
        <span className="text-xs whitespace-nowrap text-on-surface-variant">{formatSize(response.sizeBytes)}</span>
      </div>
      <Tabs.Root value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2">
          <Tabs.List aria-label="Response sections" className="flex">
            <Tabs.Trigger value="body" className={trigger}>
              Body
            </Tabs.Trigger>
            <Tabs.Trigger value="headers" className={trigger}>
              Headers
            </Tabs.Trigger>
          </Tabs.List>
          {tab === "body" ? (
            <div className="flex items-center gap-1 pr-1">
              {modes.length > 1 ? (
                <SegmentedControl label="Body format" value={mode} options={modes} onChange={changeMode} />
              ) : null}
              <Tooltip text="Find in response (Ctrl+F)">
                <button type="button" aria-label="Find in response" onClick={openFind} className={iconButton}>
                  <Search size={18} aria-hidden />
                </button>
              </Tooltip>
              <Tooltip text="Copy body">
                <button type="button" aria-label="Copy body" onClick={() => void copy()} className={iconButton}>
                  <Copy size={18} aria-hidden />
                </button>
              </Tooltip>
            </div>
          ) : null}
        </div>
        {tab === "body" && finding ? (
          <div className="flex items-center gap-1 px-2 pb-1">
            <input
              ref={findInput}
              aria-label="Find in body"
              placeholder="Find in body"
              value={query}
              onChange={(e) => changeQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  step(e.shiftKey ? -1 : 1);
                }
              }}
              className="h-8 min-w-0 flex-1 rounded-card border border-outline bg-surface px-3 text-[13px] outline-none focus:border-primary"
            />
            <span role="status" className="min-w-16 truncate text-xs text-on-surface-variant">
              {!mapping && body.status === "loading" ? "Searching…" : findStatus}
            </span>
            <button type="button" aria-label="Previous match" disabled={matchCount === 0} onClick={() => step(-1)} className={iconButton}>
              <ChevronUp size={18} aria-hidden />
            </button>
            <button type="button" aria-label="Next match" disabled={matchCount === 0} onClick={() => step(1)} className={iconButton}>
              <ChevronDown size={18} aria-hidden />
            </button>
            <button type="button" aria-label="Close find" onClick={closeFind} className={iconButton}>
              <X size={18} aria-hidden />
            </button>
          </div>
        ) : null}
        <Tabs.Content value="body" className="min-h-0 flex-1 p-2 outline-none">
          {mapping ? (
            <div ref={mapFrame} className="h-full">
              {mindMap.status === "failed" ? <p className="p-4 text-sm text-error">{mindMap.failure.message}</p> : null}
              {mindMap.status === "loading" ? (
                <div className="flex h-full items-center justify-center">
                  <div role="progressbar" aria-label="Building the mind map" className="size-8 animate-spin rounded-full border-4 border-outline-variant border-t-primary" />
                </div>
              ) : null}
              {mindMap.status === "ready" && mindMap.map.unavailableReason !== null ? (
                <p className="flex h-full items-center justify-center p-4 text-center text-sm">{mindMap.map.unavailableReason}</p>
              ) : null}
              {map ? (
                <MindMapView
                  map={map}
                  layout={layout}
                  expanded={expanded}
                  activeNode={activeNode}
                  viewport={viewport}
                  onViewport={setViewport}
                  onToggle={(id) =>
                    setExpanded((current) => {
                      const next = new Set(current);
                      if (!next.delete(id)) next.add(id);
                      return next;
                    })
                  }
                />
              ) : null}
            </div>
          ) : null}
          {!mapping && body.status === "loading" ? (
            <p className="p-4 text-sm text-on-surface-variant">Loading the response…</p>
          ) : null}
          {!mapping && body.status === "failed" ? <p className="p-4 text-sm text-error">{body.failure.message}</p> : null}
          {!mapping && body.status === "ready" ? (
            <CodeView
              label="Response body"
              readOnly
              value={text}
              language={mode === "pretty" ? language : null}
              placeholder="Empty response body"
              onView={(editor) => {
                view.current = editor;
                if (editor && finding) setStatus(searchStatus(editor, query));
              }}
            />
          ) : null}
        </Tabs.Content>
        <Tabs.Content value="headers" className="min-h-0 flex-1 overflow-y-auto p-3 outline-none">
          <dl className="font-mono text-[13px]">
            {response.headers.map((h) => (
              <div key={h.name} className="mb-1 break-all select-text">
                <dt className="inline text-primary">{h.name}: </dt>
                <dd className="inline">{h.values.join(", ")}</dd>
              </div>
            ))}
          </dl>
        </Tabs.Content>
      </Tabs.Root>
      {response.schemaTest ? (
        <ResponseSchemaInspector
          result={{ ...response.schemaTest, schemaSource }}
          currentSource={currentSchema}
          validUtf8={response.validUtf8}
          onEdit={openSchemaEditor}
          onIssue={(issue) => void jumpToIssue(issue)}
        />
      ) : null}
    </div>
  );
}
