import { RefreshCw } from "lucide-react";
import { Popover } from "radix-ui";
import { useId, useRef, useState } from "react";

import { IconButton } from "../../../../components/IconButton";
import { smallTextButtonClass } from "../../../../components/buttons";
import { menuContentClass } from "../../../../components/menu";
import { failureMessage } from "../../../../lib/query";
import type { LlmModel } from "../../../../lib/ipc/llm";
import { llmProvider } from "../../constants/llmProviders";
import { useModels } from "../../hooks/useModels";
import { allowModels } from "../../store/chats";
import { useStreamDrafts, type OpenConnection } from "../../store/drafts";
import { Loader } from "../Loader";
import { pillClass } from "../styles";
import { ProviderLogo } from "./ProviderLogo";

/** Lists such as OpenRouter's are far longer than anyone scrolls. */
const shown = 100;

const size = (tokens: number | null) =>
  tokens === null ? "" : tokens >= 1_000_000 ? `${Math.round(tokens / 100_000) / 10}M` : `${Math.round(tokens / 1000)}K`;

interface Option {
  id: string;
  label: string;
  detail: string;
}

/** What the server offers and matches, then the typed name itself, which always works. */
function optionsFor(models: LlmModel[], typed: string): Option[] {
  const needle = typed.trim().toLowerCase();
  const matches = models
    .filter((m) => m.id.toLowerCase().includes(needle) || m.name.toLowerCase().includes(needle))
    .slice(0, shown)
    .map((m) => ({ id: m.id, label: m.id, detail: [m.name === m.id ? "" : m.name, size(m.contextTokens)].filter(Boolean).join(" · ") }));
  if (needle !== "" && !matches.some((m) => m.id === typed.trim())) {
    matches.push({ id: typed.trim(), label: `Use “${typed.trim()}”`, detail: "" });
  }
  return matches;
}

interface Props {
  open: OpenConnection;
  onKey?: (() => void) | undefined;
}

/** A model from the server's list, or any name typed. */
export function ModelPicker({ open, onKey }: Props) {
  const { id } = open;
  const model = open.draft.llm?.model ?? "";
  const models = useModels(open);
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  /** What is typed while the list is open; `null` shows the chosen model. */
  const [typed, setTyped] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const options = optionsFor(models.data?.models ?? [], typed ?? "");
  const problem = models.isError ? { message: failureMessage(models.error), reason: null } : (models.data?.problem ?? null);

  const choose = (next: string) => {
    if (next !== model) {
      useStreamDrafts.getState().edit(id, (d) => (d.llm ? { ...d, llm: { ...d.llm, model: next } } : d));
    }
    setTyped(null);
    setExpanded(false);
  };
  /** A typed name is never lost by leaving the field. */
  const close = () => {
    if (typed !== null && typed.trim() !== "") choose(typed.trim());
    else {
      setTyped(null);
      setExpanded(false);
    }
  };
  const show = () => {
    if (expanded) return;
    setExpanded(true);
    setActive(0);
    if (!models.data) allowModels(id);
  };

  return (
    <Popover.Root open={expanded}>
      <Popover.Anchor asChild>
        <div className={`${pillClass} h-12 w-full min-w-0 gap-2 pr-1 pl-4`}>
          <ProviderLogo provider={llmProvider(open.draft.llm?.provider ?? "other")} small />
          <input
            ref={input}
            role="combobox"
            aria-label="Model"
            aria-expanded={expanded}
            aria-controls={expanded ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={expanded && options[active] ? `${listId}-${active}` : undefined}
            className="h-full min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:font-sans placeholder:text-on-surface-variant"
            placeholder="Choose or type a model"
            spellCheck={false}
            value={typed ?? model}
            onFocus={(e) => e.target.select()}
            onClick={show}
            onChange={(e) => {
              show();
              setTyped(e.target.value);
              setActive(0);
            }}
            onBlur={close}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!expanded) return show();
                const step = event.key === "ArrowDown" ? 1 : -1;
                const next = (active + step + options.length) % Math.max(1, options.length);
                setActive(next);
                document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
              } else if (event.key === "Enter" && expanded && !event.ctrlKey) {
                event.preventDefault();
                const option = options[active];
                if (option) choose(option.id);
              } else if (event.key === "Escape" && expanded) {
                event.preventDefault();
                setTyped(null);
                setExpanded(false);
              }
            }}
          />
          <IconButton
            icon={RefreshCw}
            label="Load the models again"
            tooltip="Refresh models"
            size="dense"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              allowModels(id);
              input.current?.focus();
              setExpanded(true);
            }}
          />
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          className={`${menuContentClass} flex max-h-80 w-(--radix-popover-trigger-width) min-w-72 flex-col overflow-hidden p-0!`}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          // The field keeps the focus, so leaving it is what closes the list.
          onMouseDown={(e) => e.preventDefault()}
        >
          {models.isFetching ? (
            <p className="flex items-center gap-3 px-4 py-3 text-sm text-on-surface-variant">
              <Loader label="Loading models" size={24} /> Loading models…
            </p>
          ) : problem ? (
            <div role="status" className="flex flex-col items-start gap-1 px-4 py-3 text-sm">
              <p className="text-on-surface">{problem.message}</p>
              {problem.reason === "unauthorized" && onKey ? (
                <button type="button" className={smallTextButtonClass} onClick={onKey}>
                  Check the key
                </button>
              ) : (
                <p className="text-on-surface-variant">Type the model's name instead.</p>
              )}
            </div>
          ) : models.data && models.data.models.length === 0 ? (
            <p className="px-4 py-3 text-sm text-on-surface-variant">The server lists no models. Type the model's name.</p>
          ) : null}
          <ul id={listId} role="listbox" aria-label="Models" className="min-h-0 overflow-y-auto py-1">
            {options.map((option, index) => (
              <li
                key={option.label}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.id === model}
                data-active={index === active || undefined}
                className="flex min-h-10 cursor-pointer flex-col justify-center px-4 py-1 data-active:bg-on-surface/8 aria-selected:bg-secondary-container aria-selected:text-on-secondary-container"
                onClick={() => choose(option.id)}
                onMouseMove={() => setActive(index)}
              >
                <span className="truncate font-mono text-sm">{option.label}</span>
                {option.detail ? <span className="truncate text-xs text-on-surface-variant">{option.detail}</span> : null}
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
