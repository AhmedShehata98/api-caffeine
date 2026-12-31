import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { search } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, placeholder as placeholderExtension } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useRef, useState } from "react";

import { formatView, jsonEditing } from "../lib/jsonEditing";
import { smallTextButtonClass } from "./buttons";

export type CodeLanguage = "json" | "xml";

interface Props {
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  language?: CodeLanguage | null;
  placeholder?: string;
  label: string;
  /** More editor behaviour, such as another language. Read once, when the editor is created. */
  extensions?: Extension;
  /** Receives the editor once it exists (for search), and null when it goes away. */
  onView?: (view: EditorView | null) => void;
}

const theme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "var(--c-surface-container)",
    color: "var(--c-on-surface)",
    fontSize: "13px",
  },
  ".cm-scroller": { fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)", overflow: "auto" },
  ".cm-content": { outline: "none", caretColor: "var(--c-primary)" },
  "&.cm-focused": { outline: "2px solid var(--c-primary)", outlineOffset: "-2px" },
  ".cm-cursor": { borderLeftColor: "var(--c-primary)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
    backgroundColor: "color-mix(in srgb, var(--c-primary) 30%, transparent)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--c-surface-container)",
    color: "var(--c-on-surface-variant)",
    border: "none",
  },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--h-status4xx) 35%, transparent)" },
  ".cm-searchMatch-selected": { backgroundColor: "color-mix(in srgb, var(--c-primary) 55%, transparent)" },
  ".cm-placeholder": { color: "var(--c-on-surface-variant)" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--c-error)" },
  ".cm-lintPoint-error:after": { borderBottomColor: "var(--c-error)" },
  ".cm-tooltip": {
    backgroundColor: "var(--c-surface-high)",
    color: "var(--c-on-surface)",
    border: "1px solid var(--c-outline-variant)",
    borderRadius: "6px",
  },
  ".cm-diagnostic-error": { borderLeftColor: "var(--c-error)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--c-primary-container)",
    color: "var(--c-on-primary-container)",
  },
});

const highlight = HighlightStyle.define([
  { tag: [tags.propertyName, tags.attributeName], color: "var(--code-key)" },
  { tag: [tags.string, tags.attributeValue], color: "var(--code-string)" },
  { tag: [tags.number], color: "var(--code-number)" },
  { tag: [tags.bool, tags.null, tags.keyword], color: "var(--code-keyword)" },
  { tag: [tags.comment, tags.docComment], color: "var(--code-comment)", fontStyle: "italic" },
  { tag: [tags.tagName, tags.angleBracket, tags.typeName], color: "var(--code-tag)" },
  { tag: [tags.variableName], color: "var(--code-number)" },
]);

type Problem = Parameters<Parameters<typeof jsonEditing>[0]>[0];

/** The language, and for a JSON input the help with writing it. */
function languageExtension(
  language: CodeLanguage | null | undefined,
  readOnly: boolean,
  onProblem: (problem: Problem) => void,
): Extension {
  if (language === "json") return readOnly ? json() : [json(), jsonEditing(onProblem)];
  return language === "xml" ? xml() : [];
}

/**
 * A code editor (CodeMirror 6): the JSON/raw body editor and the response viewer. It stays fast on
 * large text because only the visible lines are drawn. The built-in search panel is off; callers
 * drive search with `@codemirror/search` commands and their own bar.
 */
export function CodeView({ value, onChange, readOnly = false, language, placeholder, label, extensions, onView }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const languageSlot = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onViewRef = useRef(onView);
  const initial = useRef({ value, readOnly, language, placeholder, label, extensions });
  const [problem, setProblem] = useState<Problem>(null);
  const jsonInput = language === "json" && !readOnly;

  useEffect(() => {
    onChangeRef.current = onChange;
    onViewRef.current = onView;
  });

  useEffect(() => {
    const start = initial.current;
    const state = EditorState.create({
      doc: start.value,
      extensions: [
        theme,
        syntaxHighlighting(highlight),
        languageSlot.current.of(languageExtension(start.language, start.readOnly, setProblem)),
        history(),
        // Ctrl+Enter sends the request, so the editor must not also add a line.
        keymap.of([...defaultKeymap.filter((binding) => binding.key !== "Mod-Enter"), ...historyKeymap]),
        start.extensions ?? [],
        search({ createPanel: () => ({ dom: document.createElement("div") }) }),
        start.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(true)] : [],
        start.placeholder ? placeholderExtension(start.placeholder) : [],
        EditorView.contentAttributes.of({ "aria-label": start.label, tabindex: "0", ...(start.readOnly ? { "aria-readonly": "true" } : {}) }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChangeRef.current?.(update.state.doc.toString());
        }),
      ],
    });
    const created = new EditorView({ state, parent: host.current ?? undefined });
    view.current = created;
    onViewRef.current?.(created);
    return () => {
      onViewRef.current?.(null);
      created.destroy();
      view.current = null;
    };
  }, []);

  // New text from outside (switching Raw/Pretty, a reload): replace it, unless it is what we have.
  useEffect(() => {
    const current = view.current;
    if (!current || current.state.doc.toString() === value) return;
    current.dispatch({ changes: { from: 0, to: current.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    const extension = languageExtension(language, initial.current.readOnly, setProblem);
    view.current?.dispatch({ effects: languageSlot.current.reconfigure(extension) });
  }, [language]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={host} className="min-h-0 flex-1 overflow-hidden rounded-card" />
      {jsonInput ? (
        <div className="flex shrink-0 items-center gap-2">
          <p role="status" className="min-w-0 flex-1 truncate px-1 text-xs text-error">
            {problem ? `Line ${problem.line}: ${problem.message}` : ""}
          </p>
          <button
            type="button"
            className={smallTextButtonClass}
            title="Format (Shift+Alt+F)"
            disabled={value.trim() === ""}
            onClick={() => {
              if (view.current) formatView(view.current);
            }}
          >
            Format JSON
          </button>
        </div>
      ) : null}
    </div>
  );
}
