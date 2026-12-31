/** The decorative shapes of M3, as the prototype draws them: a circle with waves on its edge. */
const forms = {
  round: { waves: 1, depth: 0, turn: 0 },
  cookie: { waves: 9, depth: 0.07, turn: 0 },
  clover: { waves: 4, depth: 0.17, turn: Math.PI / 4 },
  flower: { waves: 6, depth: 0.11, turn: 0 },
  tri: { waves: 3, depth: 0.1, turn: -Math.PI / 2 },
  sun: { waves: 12, depth: 0.055, turn: 0 },
};

export type ShapeName = keyof typeof forms;

/** Points of the outline around the origin, none further than 1 from it. */
function outline(name: ShapeName): [number, number][] {
  const { waves, depth, turn } = forms[name];
  return Array.from({ length: 72 }, (_, i) => {
    const angle = (i / 36) * Math.PI;
    const radius = (1 + depth * Math.cos(waves * (angle - turn))) / (1 + depth);
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
}

/** For `clip-path`. */
export const shapePolygon = (name: ShapeName): string =>
  `polygon(${outline(name)
    .map(([x, y]) => `${(50 + 50 * x).toFixed(1)}% ${(50 + 50 * y).toFixed(1)}%`)
    .join(",")})`;

/** The `d` of an SVG path, centred on (`cx`, `cy`). */
export const shapePath = (name: ShapeName, cx: number, cy: number, radius: number): string =>
  `M${outline(name)
    .map(([x, y]) => `${(cx + x * radius).toFixed(1)} ${(cy + y * radius).toFixed(1)}`)
    .join("L")}Z`;
