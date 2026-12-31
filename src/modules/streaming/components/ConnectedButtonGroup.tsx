import { ToggleGroup } from "radix-ui";

interface Props<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Equal widths over the whole row. */
  fill?: boolean;
}

/** Material's connected button group, used in Streaming only (UI_UX_SPEC.md §2). */
export function ConnectedButtonGroup<T extends string>({ label, value, options, onChange, fill = false }: Props<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        const option = options.find((o) => o.value === next);
        if (option) onChange(option.value);
      }}
      className={`flex min-w-0 gap-0.5 ${fill ? "w-full" : ""}`}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className={`state-layer h-8 min-w-0 truncate rounded-tag bg-stream-raise px-3.5 text-label-l text-on-surface-variant first:rounded-l-full last:rounded-r-full data-[state=on]:rounded-full data-[state=on]:bg-secondary-container data-[state=on]:text-on-secondary-container ${fill ? "flex-1" : ""}`}
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
