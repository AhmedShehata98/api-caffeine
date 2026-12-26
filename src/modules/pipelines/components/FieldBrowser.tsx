import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import type { ResponseField } from "../../../lib/ipc/pipelines";
import { Dialog, textButtonClass } from "../../../components/dialog/Dialog";
import { fieldClass } from "../../../components/forms";
import { IconButton } from "../../../components/IconButton";

interface Node {
  label: string;
  path: string;
  children: Map<string | number, Node>;
  /** A path is pickable when a sample or the schema describes this very node. */
  sample: string | null;
  schema: string | null;
}

const described = (node: Node) =>
  [node.sample && `Sample · ${node.sample}`, node.schema && `Schema · ${node.schema}`].filter(Boolean).join("   ");

/** A tree of the described paths. An array item may be described without its array. */
function tree(samples: ResponseField[], schema: ResponseField[]): Node {
  const root: Node = { label: "", path: "", children: new Map(), sample: null, schema: null };
  const add = (field: ResponseField, source: "sample" | "schema") => {
    let node = root;
    for (const part of field.parts) {
      const segment = `[${JSON.stringify(part)}]`;
      let child = node.children.get(part);
      if (!child) {
        child = {
          label: typeof part === "number" ? segment : part,
          path: node.path + segment,
          children: new Map(),
          sample: null,
          schema: null,
        };
        node.children.set(part, child);
      }
      node = child;
    }
    node[source] ??= field.kind;
  };
  for (const field of samples) add(field, "sample");
  for (const field of schema) add(field, "schema");
  return root;
}

interface Props {
  samples: ResponseField[];
  schema: ResponseField[];
  selectedPath: string;
  onPick: (path: string) => void;
  onClose: () => void;
}

/** Picks a response path from the latest run or the saved schema. Port of `PipelineFieldBrowser`. */
export function FieldBrowser({ samples, schema, selectedPath, onPick, onClose }: Props) {
  const [root] = useState(() => tree(samples, schema));
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  const rows: { node: Node; depth: number }[] = [];
  const visit = (parent: Node, depth: number) => {
    for (const node of parent.children.values()) {
      if (needle === "") {
        rows.push({ node, depth });
        if (collapsed.has(node.path)) continue;
      } else if (described(node) !== "" && node.path.toLowerCase().includes(needle)) {
        rows.push({ node, depth: 0 });
      }
      visit(node, depth + 1);
    }
  };
  visit(root, 0);
  const single = needle !== "" && rows.length === 1 ? rows[0]!.node : null;
  const toggle = (path: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Response fields"
      width={508}
      actions={
        <button type="button" className={textButtonClass} onClick={onClose}>
          Cancel
        </button>
      }
    >
      <input
        autoFocus
        aria-label="Search response paths"
        placeholder="Search response paths"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && single) onPick(single.path);
        }}
        className={fieldClass}
      />
      <p role="status" className="h-5 truncate pt-1 text-xs text-on-surface-variant">
        {needle === "" || rows.length === 0
          ? ""
          : single
            ? "1 match · Press Enter to select"
            : `${rows.length} matching fields`}
      </p>
      <ul className="mt-2 h-[300px] overflow-y-auto text-sm">
        {rows.length === 0 ? <li role="status">No matching fields.</li> : null}
        {rows.map(({ node, depth }) => {
          const closed = collapsed.has(node.path);
          const branch = needle === "" && node.children.size > 0;
          return (
            <li key={node.path} className="flex items-center" style={{ paddingLeft: depth * 16 }}>
              {branch ? (
                <IconButton
                  icon={closed ? ChevronRight : ChevronDown}
                  label={`${closed ? "Expand" : "Collapse"} ${node.label}`}
                  tooltip={null}
                  size="dense"
                  aria-expanded={!closed}
                  onClick={() => toggle(node.path)}
                />
              ) : (
                <span className="w-8 shrink-0" />
              )}
              <button
                type="button"
                title={node.path}
                aria-current={node.path === selectedPath}
                onClick={() => (described(node) === "" ? toggle(node.path) : onPick(node.path))}
                className="group state-layer min-h-8 min-w-0 flex-1 rounded-card px-2 py-1 text-left focus-visible:-outline-offset-2 aria-[current=true]:bg-primary-container aria-[current=true]:text-on-primary-container"
              >
                <span className="block truncate">{needle === "" ? node.label : node.path}</span>
                {described(node) === "" ? null : (
                  <span className="block truncate text-xs text-on-surface-variant group-aria-[current=true]:text-inherit">
                    {described(node)}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
