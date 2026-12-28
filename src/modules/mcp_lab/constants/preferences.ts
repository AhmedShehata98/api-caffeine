import type { McpLabPreferences } from "../../../lib/ipc/mcp";

/** The same values the Flutter app starts with. */
export const defaultLabPreferences: McpLabPreferences = {
  monitorPinned: false,
  confirmDestructiveTools: true,
  sidebarRatio: 0.25,
  rawToolEditor: false,
};
