import { Switch as RadixSwitch } from "radix-ui";

interface Props {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  description?: string;
  disabled?: boolean;
}

export function Switch({ label, checked, onCheckedChange, description, disabled = false }: Props) {
  return (
    <label
      className={`flex items-center justify-between gap-4 py-2 text-sm ${disabled ? "opacity-50" : "cursor-pointer"}`}
    >
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {description ? <span className="block truncate text-xs text-on-surface-variant">{description}</span> : null}
      </span>
      <RadixSwitch.Root
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        className="relative h-8 w-[52px] shrink-0 rounded-full border-2 border-outline bg-surface-highest transition-colors data-[state=checked]:border-primary data-[state=checked]:bg-primary"
      >
        <RadixSwitch.Thumb className="block h-4 w-4 translate-x-1.5 rounded-full bg-outline transition-transform data-[state=checked]:h-6 data-[state=checked]:w-6 data-[state=checked]:translate-x-[22px] data-[state=checked]:bg-on-primary" />
      </RadixSwitch.Root>
    </label>
  );
}
