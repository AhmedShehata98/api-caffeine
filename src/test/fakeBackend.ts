import { vi } from "vitest";

import type { AppSettings } from "../lib/ipc/bindings/settings";

export const defaults: AppSettings = {
  themeMode: "dark",
  timeoutSeconds: 30,
  followRedirects: true,
  stackedLayout: true,
  proxyUrl: null,
};

/** Stands in for the Rust commands; mirrors their validation messages. */
export function fakeBackend(initial: Partial<AppSettings> = {}) {
  let stored: AppSettings = { ...defaults, ...initial };
  const calls: { cmd: string; args: unknown }[] = [];
  const selection: { organizationId: string | null; projectId: string | null } = { organizationId: null, projectId: null };
  const invoke = vi.fn(async (cmd: string, args?: { settings: AppSettings; key?: string; id?: string | null }) => {
    calls.push({ cmd, args });
    if (cmd === "get_settings") return stored;
    if (cmd === "update_settings") {
      const next = args?.settings;
      if (!next) throw new Error("update_settings needs settings");
      if (next.timeoutSeconds < 1 || next.timeoutSeconds > 300) {
        throw { kind: "validation", message: "Timeout must be between 1 and 300 seconds." };
      }
      stored = { ...next, proxyUrl: next.proxyUrl?.trim() || null };
      return stored;
    }
    if (cmd === "take_pending_links") return [];
    if (cmd === "get_last_selection") return { ...selection };
    if (cmd === "set_last_selection") {
      if (args?.key === "organization") selection.organizationId = args.id ?? null;
      else selection.projectId = args?.id ?? null;
      return null;
    }
    throw new Error(`unexpected command ${cmd}`);
  });
  return { invoke, calls, selection, get stored() { return stored; } };
}
