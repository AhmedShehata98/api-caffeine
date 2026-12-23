import { Columns2, Rows2 } from "lucide-react";

import { showFailure } from "../lib/ui/toast";
import { Tooltip } from "../lib/ui/Tooltip";
import { useSettingsStore } from "../modules/settings/settings";

async function toggle() {
  const result = await useSettingsStore.getState().toggleLayout();
  if (!result.ok) showFailure(result.failure);
}

/** Switches request and response panes between stacked and side by side. */
export function LayoutToggleButton({ size = 20 }: { size?: number }) {
  const stacked = useSettingsStore((s) => s.settings.stackedLayout);
  const label = stacked ? "Show panes side by side" : "Stack the panes";
  const Icon = stacked ? Rows2 : Columns2;

  return (
    <Tooltip text={label}>
      <button
        type="button"
        aria-label={label}
        onClick={() => void toggle()}
        className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-high"
      >
        <Icon size={size} aria-hidden />
      </button>
    </Tooltip>
  );
}
