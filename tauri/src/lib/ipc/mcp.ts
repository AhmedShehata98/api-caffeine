import { Channel, invoke } from "@tauri-apps/api/core";

import type {
  McpCompletion,
  McpPrompt,
  McpPromptResult,
  McpResourcePage,
  McpResourceRead,
  McpTemplateInput,
  McpTemplateState,
  McpArgumentsReply,
  McpConnectReply,
  McpEvent,
  McpInspection,
  McpLabPreferences,
  McpLabPreferencesPatch,
  McpMonitorEntry,
  McpMonitorFilter,
  McpMonitorKind,
  McpMonitorSnapshot,
  McpNetworkBodySide,
  McpResourceContents,
  McpResourcePreview,
  McpSchemaPlan,
  McpServerDraft,
  McpServerRef,
  McpTool,
  McpToolCall,
} from "./bindings/mcp";
import { fail, ok, toFailure, type Result } from "./result";

export type {
  McpCompletion,
  McpPrompt,
  McpPromptArgument,
  McpPromptMessage,
  McpPromptResult,
  McpResourceEntry,
  McpResourcePage,
  McpResourceRead,
  McpTemplateInput,
  McpTemplateInputKind,
  McpTemplateState,
  ConnectionStatus,
  McpApprovalSummary,
  McpArgumentsReply,
  McpConnectReply,
  McpContentBlock,
  McpEvent,
  McpFormSpec,
  McpInspection,
  McpLabPreferences,
  McpMonitorBody,
  McpMonitorEntry,
  McpMonitorFilter,
  McpMonitorKind,
  McpMonitorRow,
  McpMonitorSnapshot,
  McpNetworkBodySide,
  McpOutputDiagnostics,
  RpcDirection,
  RpcFrameKind,
  McpResourceContents,
  McpResourcePreview,
  McpSchemaPlan,
  McpServerDraft,
  McpServerRef,
  McpTool,
  McpToolCall,
  NegotiatedEra,
  ProtocolEra,
  Transport,
} from "./bindings/mcp";

async function call<T>(command: string, args: Record<string, unknown>): Promise<Result<T>> {
  try {
    return ok(await invoke<T>(command, args));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** Ends every MCP session, then opens this account and project (null: none). */
export const setMcpScope = (userId: string | null, projectId: string | null) =>
  call<void>("mcp_set_scope", { userId, projectId });

export const validateMcpServer = (draft: McpServerDraft, confirmedPlaintextHeaders: string[]) =>
  call<McpServerDraft>("mcp_validate_server", { draft, confirmedPlaintextHeaders });

export const readMcpSecrets = (projectId: string, serverId: string) =>
  call<Record<string, string>>("mcp_read_secrets", { projectId, serverId });

/** An empty object clears the entry. */
export const writeMcpSecrets = (projectId: string, serverId: string, values: Record<string, string>) =>
  call<void>("mcp_write_secrets", { projectId, serverId, values });

export const inspectMcpServer = (server: McpServerRef) => call<McpInspection>("mcp_inspect_server", { server });

/** `server` carries no secret values: Rust fills them in from this device. */
export function connectMcpServer(server: McpServerRef, onEvent: (event: McpEvent) => void) {
  const events = new Channel<McpEvent>();
  events.onmessage = onEvent;
  return call<McpConnectReply>("mcp_connect", { server, events });
}

/** Only after the user approved the summary `connectMcpServer` returned. */
export const approveMcpServer = (serverId: string, remember: boolean) =>
  call<McpConnectReply>("mcp_approve", { serverId, remember });

export const disconnectMcpServer = (serverId: string) => call<void>("mcp_disconnect", { serverId });

export const retainMcpServers = (projectId: string, serverIds: string[]) =>
  call<void>("mcp_retain", { projectId, serverIds });

export const listMcpTools = (serverId: string) => call<McpTool[]>("mcp_list_tools", { serverId });

/**
 * `schema` set: Rust checks the arguments against it first (the form path).
 * `schema` null: the JSON text is sent as written (the raw editor).
 * `outputSchema` set: the result carries how its structured content fits it.
 */
export const callMcpTool = (
  serverId: string,
  name: string,
  argumentsJson: string,
  schema: Record<string, unknown> | null,
  outputSchema: Record<string, unknown> | null,
) => call<McpToolCall>("mcp_call_tool", { serverId, name, arguments: argumentsJson, schema, outputSchema });

export const planMcpSchema = (schema: Record<string, unknown>) =>
  call<McpSchemaPlan>("mcp_plan_schema", { schema });

/** `input` is a value, or JSON text. `coerce` reads form text such as "0" as JSON. */
export const checkMcpArguments = (schema: Record<string, unknown>, input: unknown, coerce: boolean) =>
  call<McpArgumentsReply>("mcp_check_arguments", { schema, input, coerce });

/** Fits saved arguments into a form value. */
export const restoreMcpForm = (schema: Record<string, unknown>, value: unknown) =>
  call<unknown>("mcp_restore_form", { schema, value });

export const prepareMcpPreview = (contents: McpResourceContents) =>
  call<McpResourcePreview>("mcp_prepare_preview", { contents });

export const getMcpPreferences = () => call<McpLabPreferences>("get_mcp_preferences", {});

export const setMcpPreferences = (patch: Partial<McpLabPreferences>) => {
  const full: McpLabPreferencesPatch = {
    monitorPinned: null,
    confirmDestructiveTools: null,
    sidebarRatio: null,
    rawToolEditor: null,
    ...patch,
  };
  return call<McpLabPreferences>("set_mcp_preferences", { patch: full });
};

/** One page of resources, or of resource templates. */
export const listMcpResources = (serverId: string, templates: boolean, cursor: string | null) =>
  call<McpResourcePage>("mcp_list_resources", { serverId, templates, cursor });

export const readMcpResource = (serverId: string, uri: string) =>
  call<McpResourceRead>("mcp_read_resource", { serverId, uri });

/** Why this text cannot be read as a resource URI; null when it can. */
export const mcpResourceUriProblem = (uri: string) =>
  call<string | null>("mcp_resource_uri_problem", { uri });

/** What the template form shows for a source and its inputs. */
export const mcpTemplateState = (source: string, inputs: McpTemplateInput[]) =>
  call<McpTemplateState>("mcp_template_state", { source, inputs });

export const completeMcpTemplate = (serverId: string, source: string, name: string, inputs: McpTemplateInput[]) =>
  call<McpCompletion>("mcp_complete_template", { serverId, source, name, inputs });

export const listMcpPrompts = (serverId: string) => call<McpPrompt[]>("mcp_list_prompts", { serverId });

export const getMcpPrompt = (serverId: string, prompt: McpPrompt, args: Record<string, string>) =>
  call<McpPromptResult>("mcp_get_prompt", { serverId, prompt, arguments: args });

export const completeMcpPrompt = (serverId: string, prompt: McpPrompt, name: string, args: Record<string, string>) =>
  call<McpCompletion>("mcp_complete_prompt", { serverId, prompt, name, arguments: args });

/** The save dialog and the write happen in Rust. false: the user cancelled. */
export const saveMcpResource = (contents: McpResourceContents) =>
  call<boolean>("mcp_save_resource", { contents });

/** Rows of one monitor list: titles and counts, never the bodies. */
export const mcpMonitorSnapshot = (serverId: string, kind: McpMonitorKind, filter: McpMonitorFilter) =>
  call<McpMonitorSnapshot>("mcp_monitor_snapshot", { serverId, kind, filter });

/** One capture with its previews. Null: it was dropped. */
export const mcpMonitorEntry = (serverId: string, kind: McpMonitorKind, sequence: number) =>
  call<McpMonitorEntry | null>("mcp_monitor_entry", { serverId, kind, sequence });

/** The whole sanitized text, for the clipboard. */
export const mcpMonitorCopy = (serverId: string, kind: McpMonitorKind, sequence: number, side: McpNetworkBodySide) =>
  call<string>("mcp_monitor_copy", { serverId, kind, sequence, side });

/** The whole sanitized body, parsed and indented. */
export const mcpMonitorLoadFull = (
  serverId: string,
  kind: McpMonitorKind,
  sequence: number,
  side: McpNetworkBodySide,
) => call<string>("mcp_monitor_load_full", { serverId, kind, sequence, side });

export const mcpMonitorClear = (serverId: string, kind: McpMonitorKind) =>
  call<void>("mcp_monitor_clear", { serverId, kind });

/** The filtered captures as sanitized, indented JSON. */
export const mcpMonitorExport = (serverId: string, kind: McpMonitorKind, filter: McpMonitorFilter) =>
  call<string>("mcp_monitor_export", { serverId, kind, filter });
