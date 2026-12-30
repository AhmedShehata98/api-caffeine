import { shapePolygon, type ShapeName } from "../services/shapes";

/** A participant's colour and shape, the same everywhere; the name is always beside it. */
export const people: { colour: string; shape: ShapeName }[] = [
  { colour: "var(--h-put)", shape: "cookie" },
  { colour: "var(--h-get)", shape: "clover" },
  { colour: "var(--h-patch)", shape: "flower" },
  { colour: "var(--h-post)", shape: "tri" },
];

export const personColour = (index: number): string => people[index % people.length]?.colour ?? "var(--c-outline)";

interface Props {
  name: string;
  /** The participant's place, from 0. */
  index: number;
  /** Diameter in pixels. */
  size?: number;
  className?: string;
}

export function Avatar({ name, index, size = 28, className = "" }: Props) {
  const { colour, shape } = people[index % people.length] ?? people[0]!;
  return (
    <span
      aria-hidden
      className={`inline-grid shrink-0 place-items-center font-bold text-on-surface ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.43),
        background: `color-mix(in srgb, ${colour} 42%, var(--stream-pane))`,
        clipPath: shapePolygon(shape),
      }}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
