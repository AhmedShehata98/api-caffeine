import { useId, useMemo, useRef, useState } from "react";

import { controlClass } from "../../../components/forms";
import { splitVariables, variableCompletions } from "../services/variableCompletion";

interface Props {
  value: string;
  /** Names of the variables the active environment can fill. */
  variableNames: ReadonlySet<string>;
  onChange: (value: string) => void;
  onSubmit: () => void;
  label?: string;
  placeholder?: string;
}

/**
 * The URL input. `{{variables}}` are drawn over it in orange (known) or amber (unknown), and typing
 * `{{` offers the names. Port of `UrlField` and `VariableHighlightController`.
 */
export function UrlField({
  value,
  variableNames,
  onChange,
  onSubmit,
  label = "Request URL",
  placeholder = "Enter request URL",
}: Props) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<[number, number]>([0, 0]);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  const completions = useMemo(
    () => (dismissed ? [] : variableCompletions(value, cursor[0], cursor[1], variableNames)),
    [dismissed, value, cursor, variableNames],
  );
  const parts = useMemo(() => splitVariables(value, variableNames), [value, variableNames]);

  const syncScroll = () => {
    if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft;
  };
  const readCursor = () => {
    const el = input.current;
    if (el) setCursor([el.selectionStart ?? 0, el.selectionEnd ?? 0]);
    syncScroll();
  };

  const choose = (index: number) => {
    const option = completions[index];
    if (!option) return;
    onChange(option.text);
    setActive(0);
    requestAnimationFrame(() => {
      input.current?.setSelectionRange(option.cursor, option.cursor);
      setCursor([option.cursor, option.cursor]);
    });
  };

  return (
    <div className="relative min-w-0 flex-1">
      <div
        ref={mirror}
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center overflow-hidden rounded-card px-3 font-mono text-sm whitespace-pre"
      >
        {parts.map((part, i) =>
          part.variable ? (
            <span
              // Parts are told apart by position: they are rebuilt on every keystroke.
              // oxlint-disable-next-line react/no-array-index-key
              key={i}
              className={`tint-pill rounded-tag px-0.5 font-semibold ${
                part.variable.resolved ? "text-primary-strong" : "text-status-4xx"
              }`}
            >
              {part.text}
            </span>
          ) : (
            // oxlint-disable-next-line react/no-array-index-key
            <span key={i}>{part.text}</span>
          ),
        )}
      </div>
      <input
        ref={input}
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={completions.length > 0}
        aria-controls={completions.length > 0 ? listId : undefined}
        aria-activedescendant={completions.length > 0 ? `${listId}-${active}` : undefined}
        role="combobox"
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          setDismissed(false);
          setActive(0);
          onChange(e.target.value);
          setCursor([e.target.selectionStart ?? 0, e.target.selectionEnd ?? 0]);
        }}
        onSelect={readCursor}
        onScroll={syncScroll}
        onKeyUp={readCursor}
        onClick={readCursor}
        onBlur={() => setDismissed(true)}
        onFocus={() => setDismissed(false)}
        onKeyDown={(e) => {
          if (completions.length > 0) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((active + 1) % completions.length);
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((active - 1 + completions.length) % completions.length);
              return;
            }
            if (e.key === "Tab" || (e.key === "Enter" && !e.ctrlKey)) {
              e.preventDefault();
              choose(active);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setDismissed(true);
              return;
            }
          }
          if (e.key === "Enter") onSubmit();
        }}
        // The text itself is drawn by the mirror; the input keeps the caret and the selection.
        className={`relative h-10 w-full px-3 font-mono caret-primary selection:bg-primary/30 ${controlClass} bg-transparent! text-transparent!`}
      />
      {completions.length > 0 ? (
        <ul
          role="listbox"
          id={listId}
          aria-label="Variables"
          className="absolute top-full left-0 z-30 mt-1 max-h-52 w-80 max-w-full overflow-y-auto rounded-card border border-outline-variant bg-surface-high p-1 shadow-level-2"
        >
          {completions.map((option, i) => (
            <li
              key={option.name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // Mouse down, not click: the input must not lose focus first.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(i);
              }}
              data-highlighted={i === active ? "" : undefined}
              className="state-layer cursor-pointer truncate rounded-tag px-3 py-1.5 font-mono text-sm"
            >
              {`{{${option.name}}}`}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
