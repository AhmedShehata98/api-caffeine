import { Folder, Layers, Network, Radio, Route, Settings, type LucideIcon } from "lucide-react";

import { streamingEnabled } from "../../../lib/features";

export interface Destination {
  label: string;
  icon: LucideIcon;
  to:
    | "/collections"
    | "/environments"
    | "/pipelines"
    | "/mcp-lab"
    | "/streaming"
    | "/settings";
}

export const destinations: Destination[] = [
  { label: "Collections", icon: Folder, to: "/collections" },
  { label: "Environments", icon: Layers, to: "/environments" },
  { label: "Pipelines", icon: Route, to: "/pipelines" },
  { label: "MCP Lab", icon: Network, to: "/mcp-lab" },
  ...(streamingEnabled ? [{ label: "Streaming", icon: Radio, to: "/streaming" as const }] : []),
  { label: "Settings", icon: Settings, to: "/settings" },
];
