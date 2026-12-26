import { Columns2, Rows2 } from "lucide-react";

import { showFailure } from "../components/toast/toast";
import { IconButton } from "../components/IconButton";
import { useSettingsStore } from "../modules/settings/settings";

async function toggle() {
  const result = await useSettingsStore.getState().toggleLayout();
  if (!result.ok) showFailure(result.failure);
}

/** Switches request and response panes between stacked and side by side. */
export function LayoutToggleButton({ size = "dense" }: { size?: "dense" | "compact" }) {
  const stacked = useSettingsStore((s) => s.settings.stackedLayout);
  return (
    <IconButton
      icon={stacked ? Rows2 : Columns2}
      label={stacked ? "Show panes side by side" : "Stack the panes"}
      size={size}
      onClick={() => void toggle()}
    />
  );
}
