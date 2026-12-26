import { describe, expect, it } from "vitest";

import type { MindMap } from "../../../lib/ipc/bindings/mind_map";
import { ancestorsOf, centerOn, findMindMapNodes, layoutMindMap, nodeHeight, nodeWidth } from "./mindMapLayout";

const node = (id: number, parentId: number | null, label: string, value: string, children: number[] = []) => ({
  id,
  parentId,
  label,
  value,
  isScalar: children.length === 0,
  children,
});

const map: MindMap = {
  unavailableReason: null,
  nodes: [
    node(0, null, "JSON", "{2}", [1, 2]),
    node(1, 0, "name", "Ada"),
    node(2, 0, "tags", "[2]", [3, 4]),
    node(3, 2, "[0]", "math"),
    node(4, 2, "[1]", "logic"),
  ],
};

describe("mind map layout", () => {
  it("puts a collapsed node on one row and its siblings below", () => {
    const layout = layoutMindMap(map.nodes, new Set([0]));
    expect(layout.positions.get(1)).toEqual({ x: 296, y: 20 });
    expect(layout.positions.get(2)).toEqual({ x: 296, y: 74 });
    expect(layout.positions.get(0)).toEqual({ x: 20, y: 20 });
    expect(layout.positions.has(3)).toBe(false);
  });

  it("lines a parent up with its first child when open", () => {
    const layout = layoutMindMap(map.nodes, new Set([0, 2]));
    expect(layout.positions.get(3)?.y).toBe(74);
    expect(layout.positions.get(4)?.y).toBe(128);
    expect(layout.positions.get(2)?.y).toBe(74);
    expect(layout.width).toBe(20 * 2 + 2 * 276 + nodeWidth);
    expect(layout.height).toBe(20 * 2 + 2 * 54 + nodeHeight);
  });

  it("centres a node in the view", () => {
    expect(centerOn({ x: 100, y: 50 }, { width: 800, height: 400 }, 1)).toEqual({
      scale: 1,
      x: 400 - 100 - nodeWidth / 2,
      y: 200 - 50 - nodeHeight / 2,
    });
  });

  it("lists the ancestors of a node", () => {
    expect(ancestorsOf(map.nodes, 4)).toEqual([2, 0]);
    expect(ancestorsOf(map.nodes, 0)).toEqual([]);
  });
});

describe("mind map find", () => {
  it("matches names (not the root) and scalar values, ignoring case", () => {
    expect(findMindMapNodes(map, "AD")).toEqual([1]);
    expect(findMindMapNodes(map, "json")).toEqual([]);
    expect(findMindMapNodes(map, "tags")).toEqual([2]);
    expect(findMindMapNodes(map, "[")).toEqual([3, 4]);
    expect(findMindMapNodes(map, "")).toEqual([]);
  });
});
