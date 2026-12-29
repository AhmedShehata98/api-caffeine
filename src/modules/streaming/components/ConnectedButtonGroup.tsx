import { ToggleGroup } from "radix-ui";

interface Props<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

/** Material's connected button group, used in Streaming only (UI_UX_SPEC.md §2). */
export function ConnectedButtonGroup<T extends string>({ label, value, options, onChange }: Props<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        const option = options.find((o) => o.value === next);
        if (option) onChange(option.value);
      }}
      className="flex min-w-0 gap-0.5"
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className="state-layer h-8 min-w-0 truncate rounded-tag bg-surface-container px-3 text-label-l first:rounded-l-full last:rounded-r-full data-[state=on]:rounded-full data-[state=on]:bg-secondary-container data-[state=on]:text-on-secondary-container"
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
