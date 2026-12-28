import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";

import type { MindMap } from "../../../lib/ipc/bindings/mind_map";
import {
  type MindMapLayout,
  type Viewport,
  maxScale,
  minScale,
  nodeHeight,
  nodeWidth,
} from "../services/mindMapLayout";

interface Props {
  map: MindMap;
  layout: MindMapLayout;
  expanded: ReadonlySet<number>;
  activeNode: number | null;
  viewport: Viewport;
  onViewport: (viewport: Viewport) => void;
  onToggle: (id: number) => void;
}

/** The JSON as a tree you can pan (drag) and zoom (wheel). Port of `ResponseMindMapView`. */
export function MindMapView({ map, layout, expanded, activeNode, viewport, onViewport, onToggle }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; origin: Viewport } | null>(null);
  const current = useRef(viewport);
  const change = useRef(onViewport);
  useEffect(() => {
    current.current = viewport;
    change.current = onViewport;
  });

  // The wheel listener is native: React's is passive and could not stop the page from scrolling.
  useEffect(() => {
    const el = frame.current;
    if (!el) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const { x, y, scale } = current.current;
      const next = Math.min(maxScale, Math.max(minScale, scale * Math.exp(-event.deltaY * 0.0015)));
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      // Keep the point under the cursor where it is.
      change.current({ scale: next, x: px - ((px - x) / scale) * next, y: py - ((py - y) / scale) * next });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      ref={frame}
      role="group"
      aria-label="Mind map"
      onPointerDown={(event) => {
        // A press on a node is a click, not the start of a pan.
        if (event.target instanceof Element && event.target.closest("button")) return;
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, origin: viewport };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start || start.pointer !== event.pointerId) return;
        onViewport({ ...start.origin, x: start.origin.x + event.clientX - start.x, y: start.origin.y + event.clientY - start.y });
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      className="relative h-full cursor-grab touch-none overflow-hidden rounded-card bg-surface-container active:cursor-grabbing"
    >
      <div
        style={{
          width: layout.width,
          height: layout.height,
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
          transformOrigin: "0 0",
        }}
        className="absolute top-0 left-0"
      >
        <svg width={layout.width} height={layout.height} aria-hidden className="absolute top-0 left-0 overflow-visible">
          {map.nodes.map((node) => {
            const from = node.parentId === null ? undefined : layout.positions.get(node.parentId);
            const to = layout.positions.get(node.id);
            if (!from || !to) return null;
            const startX = from.x + nodeWidth;
            const startY = from.y + nodeHeight / 2;
            const endY = to.y + nodeHeight / 2;
            const middle = (startX + to.x) / 2;
            return (
              <path
                key={node.id}
                d={`M${startX} ${startY} C${middle} ${startY} ${middle} ${endY} ${to.x} ${endY}`}
                fill="none"
                stroke="var(--c-outline-variant)"
                strokeWidth={1.25}
              />
            );
          })}
        </svg>
        {[...layout.positions].map(([id, at]) => {
          const node = map.nodes[id];
          if (!node) return null;
          const branch = node.children.length > 0;
          const open = expanded.has(id);
          const active = activeNode === id;
          const caption = `${node.label}: ${node.value}`;
          const box = `absolute flex items-center gap-1 rounded-tag border px-2 text-left font-mono text-xs ${
            active ? "border-primary bg-primary-container text-on-primary-container" : "border-input-border bg-surface text-on-surface"
          }`;
          const style = { left: at.x, top: at.y, width: nodeWidth, height: nodeHeight };
          return branch ? (
            <button
              key={id}
              type="button"
              title={caption}
              aria-expanded={open}
              onClick={() => onToggle(id)}
              style={style}
              className={`state-layer ${box}`}
            >
              {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
              <span className="min-w-0 flex-1 truncate">{caption}</span>
            </button>
          ) : (
            <div key={id} title={caption} style={style} className={box}>
              <span className="min-w-0 flex-1 truncate">{caption}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
