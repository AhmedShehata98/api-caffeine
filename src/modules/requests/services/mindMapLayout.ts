import type { MindMap, MindMapNode } from "../../../lib/ipc/bindings/mind_map";

export const nodeWidth = 224;
export const nodeHeight = 38;
const columnWidth = 276;
const rowHeight = 54;
const margin = 20;

export interface MindMapLayout {
  positions: Map<number, { x: number; y: number }>;
  width: number;
  height: number;
}

/** Columns by depth, rows by leaf order; a collapsed node counts as a leaf. Port of the Dart `place`. */
export function layoutMindMap(nodes: MindMapNode[], expanded: ReadonlySet<number>): MindMapLayout {
  const positions = new Map<number, { x: number; y: number }>();
  let nextRow = 0;
  let maxColumn = 0;
  const place = (id: number, column: number): number => {
    maxColumn = Math.max(maxColumn, column);
    const children = nodes[id]?.children ?? [];
    let row: number;
    if (expanded.has(id) && children.length > 0) {
      row = place(children[0] ?? 0, column + 1);
      for (const child of children.slice(1)) place(child, column + 1);
    } else {
      row = nextRow;
      nextRow += 1;
    }
    positions.set(id, { x: margin + column * columnWidth, y: margin + row * rowHeight });
    return row;
  };
  if (nodes.length > 0) place(0, 0);
  return {
    positions,
    width: margin * 2 + maxColumn * columnWidth + nodeWidth,
    height: margin * 2 + (nextRow - 1) * rowHeight + nodeHeight,
  };
}

/** Nodes whose name (not the root's) or scalar value contains `query`, ignoring case. */
export function findMindMapNodes(map: MindMap, query: string): number[] {
  if (query === "") return [];
  const needle = query.toLowerCase();
  return map.nodes
    .filter(
      (node) =>
        (node.parentId !== null && node.label.toLowerCase().includes(needle)) ||
        (node.isScalar && node.value.toLowerCase().includes(needle)),
    )
    .map((node) => node.id);
}

/** The node and every ancestor of it, so the node is visible when expanded. */
export function ancestorsOf(nodes: MindMapNode[], id: number): number[] {
  const out: number[] = [];
  let parent = nodes[id]?.parentId ?? null;
  while (parent !== null) {
    out.push(parent);
    parent = nodes[parent]?.parentId ?? null;
  }
  return out;
}

export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

export const initialViewport: Viewport = { x: 0, y: 0, scale: 1 };
export const minScale = 0.25;
export const maxScale = 2.5;

/** A viewport that puts the middle of the node in the middle of a view of `size`, at the same zoom. */
export function centerOn(position: { x: number; y: number }, size: { width: number; height: number }, scale: number): Viewport {
  return {
    scale,
    x: size.width / 2 - (position.x + nodeWidth / 2) * scale,
    y: size.height / 2 - (position.y + nodeHeight / 2) * scale,
  };
}
