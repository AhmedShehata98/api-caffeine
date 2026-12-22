export interface VariableCompletion {
  name: string;
  /** The whole field text after choosing this one. */
  text: string;
  /** Where the cursor goes. */
  cursor: number;
}

/**
 * Variable names that fit what is typed after an open `{{`. Port of `variableCompletions`. Nothing
 * when the cursor is not inside an unclosed `{{`, or text is selected.
 */
export function variableCompletions(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  names: Iterable<string>,
): VariableCompletion[] {
  if (selectionStart !== selectionEnd || selectionStart < 0) return [];
  const before = text.slice(0, selectionStart);
  const open = before.lastIndexOf("{{");
  if (open < 0 || before.indexOf("}}", open) >= 0) return [];
  const partial = before
    .slice(open + 2)
    .trim()
    .toLowerCase();
  const after = text.slice(selectionStart);
  // Do not add a second "}}" when the closing braces are already there.
  const suffix = after.startsWith("}}") ? "" : "}}";
  const out: VariableCompletion[] = [];
  for (const name of names) {
    if (!name.toLowerCase().startsWith(partial)) continue;
    out.push({
      name,
      text: `${text.slice(0, open + 2)}${name}${suffix}${after}`,
      cursor: open + 2 + name.length + 2,
    });
  }
  return out;
}

const variable = /\{\{\s*([^{}]+?)\s*\}\}/g;

export interface UrlPart {
  text: string;
  /** Set for a `{{name}}`: whether the active environment has a value for it. */
  variable?: { resolved: boolean };
}

/** Splits text into plain parts and `{{variables}}` for the amber and orange chips. */
export function splitVariables(text: string, resolved: ReadonlySet<string>): UrlPart[] {
  const parts: UrlPart[] = [];
  let last = 0;
  for (const match of text.matchAll(variable)) {
    const start = match.index;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: match[0], variable: { resolved: resolved.has(match[1] ?? "") } });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
