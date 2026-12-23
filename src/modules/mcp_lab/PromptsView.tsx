import { useQuery } from "@tanstack/react-query";
import { Play, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { completeMcpPrompt, listMcpPrompts, type McpPrompt } from "../../lib/ipc/mcp";
import { failureMessage, unwrap } from "../../lib/query";
import { filledButtonClass } from "../../lib/ui/Dialog";
import { selectClass } from "../../lib/ui/forms";
import { CompletionInput } from "./CompletionInput";
import { ContentBlockView } from "./ContentBlockView";
import { useConnections } from "./connections";
import { JsonResult } from "./JsonResult";
import { useSession, useSessionWork } from "./sessionWork";

interface Props {
  serverId: string;
  /** The token of the connection this view belongs to. */
  connection: number;
  onOpenResources?: () => void;
}

/** Pick a prompt, fill its arguments and read its messages. Port of `McpPromptsView`. */
export function PromptsView({ serverId, connection, onOpenResources }: Props) {
  const prompts = useQuery({
    queryKey: ["mcp-prompts", serverId, connection],
    queryFn: () => unwrap(listMcpPrompts(serverId)),
    staleTime: 0,
    gcTime: 0,
  });
  const completions = useConnections((s) => s.connections[serverId]?.capabilities?.includes("completions") === true);
  const session = useSession(serverId, connection);
  const patch = useSessionWork((s) => s.patch);
  const run = session.promptRun;
  const running = run.running;
  /** Set once a call was tried, so empty required arguments show their errors. */
  const [tried, setTried] = useState(false);

  const listed = prompts.data;
  const prompt: McpPrompt | null = listed?.find((p) => p.name === session.prompt.name) ?? null;
  const ready = prompt !== null && !prompts.isFetching;
  // Arguments of an older definition that the current one no longer has are left out.
  const known = new Set(prompt?.arguments.map((a) => a.name));
  const args = Object.fromEntries(Object.entries(session.prompt.arguments).filter(([name]) => known.has(name)));

  const select = (name: string | null) => {
    setTried(false);
    patch(serverId, connection, { prompt: { name, arguments: {} } });
  };

  const setArgument = (name: string, required: boolean, value: string) => {
    const next = { ...args };
    if (value === "" && !required) delete next[name];
    else next[name] = value;
    patch(serverId, connection, { prompt: { name: session.prompt.name, arguments: next } });
  };

  const getPrompt = async () => {
    if (prompt === null || !ready || running) return;
    const missing = prompt.arguments.some((a) => a.required && (args[a.name]?.trim() ?? "") === "");
    if (missing) {
      setTried(true);
      return;
    }
    patch(serverId, connection, { prompt: { name: prompt.name, arguments: args } });
    await useSessionWork.getState().getPrompt(serverId, connection, prompt);
  };
  const getRef = useRef(getPrompt);
  useEffect(() => {
    getRef.current = getPrompt;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key === "Enter") {
        event.preventDefault();
        void getRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const outcome = run.outcome;
  const result = outcome?.ok ? outcome.value : null;

  return (
    <div className="h-full space-y-4 overflow-y-auto p-6">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-headline text-xl">Prompts</h3>
        <button
          type="button"
          title="Refresh prompts"
          aria-label="Refresh prompts"
          disabled={prompts.isFetching}
          onClick={() => void prompts.refetch()}
          className="rounded-full p-2 hover:bg-surface-high disabled:opacity-50"
        >
          <RefreshCw size={18} aria-hidden />
        </button>
      </div>
      {prompts.isPending || prompts.isFetching ? (
        <div role="progressbar" className="h-1 w-full animate-pulse rounded bg-primary" />
      ) : null}
      {prompts.isError ? <p className="text-sm">{failureMessage(prompts.error)}</p> : null}
      {listed && listed.length === 0 ? (
        <p className="text-sm">This server has no prompts. Refresh to check again.</p>
      ) : null}
      {listed && listed.length > 0 ? (
        <label className="block text-sm">
          <span className="mb-1 block">Select prompt</span>
          <select
            className={`${selectClass} h-10 w-full`}
            disabled={running}
            value={prompt?.name ?? ""}
            onChange={(e) => select(e.target.value === "" ? null : e.target.value)}
          >
            {prompt === null ? <option value="" /> : null}
            {listed.map((p) => (
              <option key={p.name} value={p.name}>
                {p.title ?? p.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {prompt ? (
        <div className="space-y-4">
          <p className="text-sm">{prompt.description ?? prompt.name}</p>
          {prompt.arguments.map((argument) => {
            const value = args[argument.name] ?? "";
            const label = argument.title ?? argument.name;
            return (
              <CompletionInput
                key={`${prompt.name}\u0000${argument.name}`}
                name={argument.name}
                label={`${label}${argument.required ? " *" : ""}`}
                value={value}
                contextToken={JSON.stringify([prompt.name, args])}
                complete={
                  completions
                    ? () => completeMcpPrompt(serverId, prompt, argument.name, args)
                    : null
                }
                enabled={!running && ready}
                helperText={argument.description}
                errorText={tried && argument.required && value.trim() === "" ? `Enter ${label}.` : null}
                onChange={(next) => setArgument(argument.name, argument.required, next)}
              />
            );
          })}
          <button
            type="button"
            className={`${filledButtonClass} gap-2`}
            disabled={running || !ready}
            onClick={() => void getPrompt()}
          >
            <Play size={18} aria-hidden /> Get prompt · Ctrl+Enter
          </button>
        </div>
      ) : null}
      {running ? <div role="progressbar" className="h-1 w-full animate-pulse rounded bg-primary" /> : null}
      {outcome ? (
        <section aria-label="Prompt result" className="space-y-3 border-t border-outline-variant pt-4">
          <div className="flex items-center gap-3">
            <h4 className="min-w-0 flex-1 truncate font-medium">Messages · {run.submitted}</h4>
            <span className="text-sm">{run.durationMs ?? 0} ms</span>
            <button
              type="button"
              title="Clear prompt result"
              aria-label="Clear prompt result"
              onClick={() => useSessionWork.getState().clear(serverId, connection, "promptRun")}
              className="rounded-full p-2 hover:bg-surface-high"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          {outcome.ok ? null : <p className="text-sm">{outcome.failure.message}</p>}
          {result ? (
            <>
              {result.description ? <p className="text-sm">{result.description}</p> : null}
              {result.messages.map((message, index) => (
                <div key={`${run.revision}-${index}`} className="space-y-2 rounded-card border border-outline-variant p-4">
                  <p className="truncate text-sm font-medium">
                    {index + 1}. {message.role}
                  </p>
                  <ContentBlockView
                    serverId={serverId}
                    connection={connection}
                    block={message.content}
                    onOpenResources={onOpenResources}
                  />
                </div>
              ))}
              {result.messages.length === 0 ? <p className="text-sm">This prompt returned no messages.</p> : null}
              <JsonResult text={result.rawText} label="Prompt result JSON" />
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
