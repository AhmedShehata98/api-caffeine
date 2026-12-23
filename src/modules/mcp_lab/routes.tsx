import { createRoute, type AnyRoute } from "@tanstack/react-router";

import { McpLabScreen } from "./McpLabScreen";

export const mcpLabPath = "/mcp-lab";

export const mcpLabRoute = <P extends AnyRoute>(parent: P) =>
  createRoute({
    getParentRoute: () => parent,
    path: mcpLabPath,
    component: McpLabScreen,
  });
