import { Switch as RadixSwitch } from "radix-ui";

interface Props {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  description?: string;
  disabled?: boolean;
  /** Accessible name when the visible label is not enough on its own. */
  ariaLabel?: string;
}

export function Switch({ label, checked, onCheckedChange, description, disabled = false, ariaLabel }: Props) {
  return (
    <label
      className={`group flex items-center justify-between gap-4 py-2 text-sm ${disabled ? "text-on-surface/38" : "cursor-pointer"}`}
    >
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {description ? (
          <span className={`block text-xs ${disabled ? "" : "text-on-surface-variant"}`}>{description}</span>
        ) : null}
      </span>
      <RadixSwitch.Root
        aria-label={ariaLabel}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        className="group/track relative h-8 w-[52px] shrink-0 rounded-full border-2 border-input-border bg-surface-highest transition-colors data-[disabled]:border-on-surface/12 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[disabled]:data-[state=checked]:border-transparent data-[disabled]:data-[state=checked]:bg-on-surface/12"
      >
        {/* 16 px handle, 24 px when on, 28 px while pressed. */}
        <RadixSwitch.Thumb className="flex size-7 items-center justify-center transition-transform data-[state=checked]:translate-x-5">
          <span className="size-4 rounded-full bg-input-border transition-all group-hover:shadow-[0_0_0_8px_color-mix(in_srgb,var(--c-on-surface)_8%,transparent)] group-active/track:size-7 group-data-[state=checked]/track:size-6 group-data-[state=checked]/track:bg-on-primary group-active/track:group-data-[state=checked]/track:size-7 group-data-[disabled]/track:bg-on-surface/38 group-data-[disabled]/track:shadow-none!" />
        </RadixSwitch.Thumb>
      </RadixSwitch.Root>
    </label>
  );
}
