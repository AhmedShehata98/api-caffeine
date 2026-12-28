import { Folder, Layers, Network, Route, Settings, type LucideIcon } from "lucide-react";

export interface Destination {
  label: string;
  icon: LucideIcon;
  to:
    | "/collections"
    | "/environments"
    | "/pipelines"
    | "/mcp-lab"
    | "/settings";
}

export const destinations: Destination[] = [
  { label: "Collections", icon: Folder, to: "/collections" },
  { label: "Environments", icon: Layers, to: "/environments" },
  { label: "Pipelines", icon: Route, to: "/pipelines" },
  { label: "MCP Lab", icon: Network, to: "/mcp-lab" },
  { label: "Settings", icon: Settings, to: "/settings" },
];
