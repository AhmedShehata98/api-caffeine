import { useQuery } from "@tanstack/react-query";
import { Play, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { completeMcpPrompt, listMcpPrompts, type McpPrompt } from "../../../lib/ipc/mcp";
import { failureMessage, unwrap } from "../../../lib/query";
import { filledButtonClass } from "../../../components/dialog/Dialog";
import { IconButton } from "../../../components/IconButton";
import { LinearProgress } from "../../../components/Progress";
import { EmptyView, ErrorView } from "../../../components/StateView";
import { SelectField } from "../../../components/TextField";
import { CompletionInput } from "./CompletionInput";
import { ContentBlockView } from "./ContentBlockView";
import { useConnections } from "../store/connections";
import { JsonResult } from "./JsonResult";
import { useSessionWork } from "../store/sessionWork";
import { useSession } from "../hooks/useSession";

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
        <h3 className="min-w-0 flex-1 truncate font-headline text-title-l">Prompts</h3>
        <IconButton
          icon={RefreshCw}
          label="Refresh prompts"
          disabled={prompts.isFetching}
          onClick={() => void prompts.refetch()}
        />
      </div>
      {prompts.isPending || prompts.isFetching ? <LinearProgress label="Loading prompts" /> : null}
      {prompts.isError ? (
        <ErrorView message={failureMessage(prompts.error)} onRetry={() => void prompts.refetch()} />
      ) : null}
      {listed && listed.length === 0 ? (
        <EmptyView message="This server has no prompts. Refresh to check again." />
      ) : null}
      {listed && listed.length > 0 ? (
        <SelectField
          label="Select prompt"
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
        </SelectField>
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
                complete={completions ? () => completeMcpPrompt(serverId, prompt, argument.name, args) : null}
                enabled={!running && ready}
                helperText={argument.description}
                errorText={tried && argument.required && value.trim() === "" ? `Enter ${label}.` : null}
                onChange={(next) => setArgument(argument.name, argument.required, next)}
              />
            );
          })}
          <button
            type="button"
            className={filledButtonClass}
            disabled={running || !ready}
            onClick={() => void getPrompt()}
          >
            <Play size={18} aria-hidden /> Get prompt · Ctrl+Enter
          </button>
        </div>
      ) : null}
      {running ? <LinearProgress label="Getting the prompt" /> : null}
      {outcome ? (
        <section aria-label="Prompt result" className="space-y-3 border-t border-outline-variant pt-4">
          <div className="flex items-center gap-3">
            <h4 className="min-w-0 flex-1 truncate text-title-m">Messages · {run.submitted}</h4>
            <span className="text-sm">{run.durationMs ?? 0} ms</span>
            <IconButton
              icon={X}
              label="Clear prompt result"
              onClick={() => useSessionWork.getState().clear(serverId, connection, "promptRun")}
            />
          </div>
          {outcome.ok ? null : (
            <p role="alert" className="text-sm text-error">
              {outcome.failure.message}
            </p>
          )}
          {result ? (
            <>
              {result.description ? <p className="text-sm">{result.description}</p> : null}
              {result.messages.map((message, index) => (
                <div
                  key={`${run.revision}-${index}`}
                  className="space-y-2 rounded-card border border-outline-variant p-4"
                >
                  <p className="truncate text-title-s">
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
