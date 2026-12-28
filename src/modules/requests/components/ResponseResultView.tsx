import { ChevronDown, ChevronUp, Copy, Search, X } from "lucide-react";
import { Tabs } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";

import { NoticeBanner } from "../../../components/NoticeBanner";
import { CodeView, type CodeLanguage } from "../../../components/CodeView";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { StatusChip } from "../../../components/StatusChip";
import { useToasts } from "../../../components/toast/toast";
import { denseFieldClass } from "../../../components/forms";
import { IconButton } from "../../../components/IconButton";
import { CircularProgress } from "../../../components/Progress";
import { LoadingView } from "../../../components/StateView";
import { tabClass } from "../../../components/tabs";
import type { PathSegment, SchemaIssue } from "../../../lib/ipc/bindings/schema_test";
import { responseJsonLocation } from "../../../lib/ipc/requests";
import { GraphqlErrors, GraphqlOutcomeChip, jumpToQuery } from "../../graphql/graphql";
import { ResponseSchemaInspector } from "./ResponseSchemaInspector";
import { openSchemaEditor } from "../store/schemaEditor";
import { clearSearch, searchStatus, startSearch, stepSearch, type SearchStatus } from "../services/bodySearch";
import { MindMapView } from "./MindMapView";
import {
  ancestorsOf,
  centerOn,
  findMindMapNodes,
  initialViewport,
  layoutMindMap,
  type Viewport,
} from "../services/mindMapLayout";
import { formatDuration, formatSize } from "../services/responseFormat";
import { useMindMap } from "../hooks/useMindMap";
import { useResponseBody } from "../hooks/useResponseBody";
import type { ResponseMeta } from "../services/models";

type Mode = "pretty" | "raw" | "mindMap";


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
  const graphql = response.graphql;
  // A request that failed as a whole has nothing but its errors to show.
  const [tab, setTab] = useState(graphql?.outcome === "failed" ? "errors" : "body");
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
  // A value that is null or missing has no place of its own, so its nearest parent is shown.
  const jumpToPath = async (path: PathSegment[]) => {
    setTab("body");
    // The map has no text to point into: show the text view first.
    const shown = (mode === "pretty" || mapping) && response.hasPretty ? "pretty" : "raw";
    if (mapping) setMode(shown);
    let offset: number | null = null;
    for (let length = path.length; offset === null && length >= 0; length -= 1) {
      offset = await responseJsonLocation(response.bodyId, shown, path.slice(0, length));
    }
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
      useToasts.getState().show("Could not copy the body.", { isError: true });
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
        {graphql ? <GraphqlOutcomeChip reply={graphql} /> : null}
        <span className="text-xs whitespace-nowrap text-on-surface-variant">{formatDuration(response.durationMs)}</span>
        <span className="text-xs whitespace-nowrap text-on-surface-variant">{formatSize(response.sizeBytes)}</span>
      </div>
      <Tabs.Root value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-outline-variant">
          <Tabs.List aria-label="Response sections" className="scrollbar-none -mb-px flex overflow-x-auto">
            <Tabs.Trigger value="body" className={tabClass}>
              Body
            </Tabs.Trigger>
            <Tabs.Trigger value="headers" className={tabClass}>
              Headers
            </Tabs.Trigger>
            {graphql && graphql.errorCount > 0 ? (
              <Tabs.Trigger value="errors" className={tabClass}>
                Errors
                <span className="rounded-full bg-surface-highest px-1.5 font-mono text-xs text-on-surface-variant">
                  {graphql.errorCount}
                </span>
              </Tabs.Trigger>
            ) : null}
          </Tabs.List>
          {tab === "body" ? (
            <div className="flex items-center gap-1 pr-1">
              {modes.length > 1 ? (
                <SegmentedControl dense label="Body format" value={mode} options={modes} onChange={changeMode} />
              ) : null}
              <IconButton icon={Search} label="Find in response" tooltip="Find in response (Ctrl+F)" size="dense" onClick={openFind} />
              <IconButton icon={Copy} label="Copy body" size="dense" onClick={() => void copy()} />
            </div>
          ) : null}
        </div>
        {graphql?.outcome === "notGraphql" ? (
          <div className="px-2 pt-2">
            <NoticeBanner tone="warning" message="This is not a GraphQL response. Check that the URL is the GraphQL endpoint." />
          </div>
        ) : null}
        {tab === "body" && finding ? (
          <div className="flex items-center gap-1 px-2 pt-2">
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
              className={`${denseFieldClass} flex-1`}
            />
            <span role="status" className="min-w-16 truncate text-xs text-on-surface-variant">
              {!mapping && body.status === "loading" ? "Searching…" : findStatus}
            </span>
            <IconButton icon={ChevronUp} label="Previous match" size="dense" disabled={matchCount === 0} onClick={() => step(-1)} />
            <IconButton icon={ChevronDown} label="Next match" size="dense" disabled={matchCount === 0} onClick={() => step(1)} />
            <IconButton icon={X} label="Close find" size="dense" onClick={closeFind} />
          </div>
        ) : null}
        <Tabs.Content value="body" className="min-h-0 flex-1 p-2 focus-visible:-outline-offset-2">
          {mapping ? (
            <div ref={mapFrame} className="h-full">
              {mindMap.status === "failed" ? <p role="alert" className="p-4 text-sm text-error">{mindMap.failure.message}</p> : null}
              {mindMap.status === "loading" ? (
                <div className="flex h-full items-center justify-center">
                  <CircularProgress label="Building the mind map" />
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
            <LoadingView label="Loading the response…" />
          ) : null}
          {!mapping && body.status === "failed" ? <p role="alert" className="p-4 text-sm text-error">{body.failure.message}</p> : null}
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
        {graphql ? (
          <Tabs.Content value="errors" className="min-h-0 flex-1 overflow-y-auto p-3 focus-visible:-outline-offset-2">
            <GraphqlErrors
              reply={graphql}
              onGoToQuery={jumpToQuery}
              onGoToResponse={(path) => void jumpToPath(["data", ...path])}
            />
          </Tabs.Content>
        ) : null}
        <Tabs.Content value="headers" className="min-h-0 flex-1 overflow-y-auto p-3 focus-visible:-outline-offset-2">
          <dl className="font-mono text-sm">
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
          onIssue={(issue: SchemaIssue) => void jumpToPath(issue.anchor)}
        />
      ) : null}
    </div>
  );
}
