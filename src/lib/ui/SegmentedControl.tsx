import { ToggleGroup } from "radix-ui";

interface Props<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  /** 32 px high, for toolbars and side panels. */
  dense?: boolean;
}

/** One choice always selected, like Material's `SegmentedButton`. */
export function SegmentedControl<T extends string>({ label, value, options, onChange, dense = false }: Props<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(v) => {
        const option = options.find((o) => o.value === v);
        if (option) onChange(option.value);
      }}
      className="inline-flex max-w-full rounded-full border border-input-border"
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          className={`state-layer min-w-0 truncate border-r border-input-border text-label-l first:rounded-l-full last:rounded-r-full last:border-r-0 focus-visible:z-10 disabled:text-on-surface/38 data-[state=on]:bg-primary-container data-[state=on]:text-on-primary-container pointer-coarse:h-12 ${dense ? "h-[30px] px-3" : "h-[38px] px-5"}`}
        >
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
