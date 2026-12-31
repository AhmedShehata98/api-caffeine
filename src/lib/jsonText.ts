/**
 * Checks and lays out JSON that may hold `{{variables}}` anywhere a value or a key goes. The text
 * of every value is kept as written, so long numbers and variables survive formatting.
 */

export interface JsonProblem {
  from: number;
  to: number;
  message: string;
}

interface Token {
  text: string;
  from: number;
}

// JSON forbids raw control characters in strings.
const tokenPattern =
  // oxlint-disable-next-line no-control-regex
  /\s+|("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|\{\{[^{}"\n]*\}\}|[{}[\],:]|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w.])|(?:true|false|null)(?!\w))|("[^\n]*|[^\s{}[\],:"]+)/gy;

/** The tokens of the text, or the first piece that is none. */
function tokenize(text: string): Token[] | JsonProblem {
  const tokens: Token[] = [];
  for (const match of text.matchAll(tokenPattern)) {
    const [, token, bad] = match;
    if (bad !== undefined) {
      const message = bad.startsWith('"') ? "This string is not closed or has a bad escape" : `Unexpected “${bad.slice(0, 20)}”`;
      return { from: match.index, to: match.index + bad.length, message };
    }
    if (token !== undefined) tokens.push({ text: token, from: match.index });
  }
  return tokens;
}

const isString = (token: string) => token.startsWith('"');
const isVariable = (token: string) => token.startsWith("{{");

/** What is wrong with the text, or `null`. An empty text is fine. */
export function jsonProblem(text: string): JsonProblem | null {
  const tokens = tokenize(text);
  if (!Array.isArray(tokens)) return tokens;
  if (tokens.length === 0) return null;

  // What closes each open object or array. No recursion: the text may be nested very deeply.
  const open: ("}" | "]")[] = [];
  let expect: "value" | "key" | "colon" | "next" = "value";
  let previous = "";
  for (const { text: token, from } of tokens) {
    const closer = open.at(-1);
    const problem = (message: string): JsonProblem => ({ from, to: from + token.length, message });
    const closes = token === closer && (expect === "next" || previous === "{" || previous === "[");
    if (closes) {
      open.pop();
      expect = "next";
    } else if ((token === "}" || token === "]") && previous === ",") {
      return problem("Remove the comma before this");
    } else if (expect === "value") {
      if (token === "{" || token === "[") {
        open.push(token === "{" ? "}" : "]");
        expect = token === "{" ? "key" : "value";
      } else if (/^[}\],:]$/.test(token)) {
        return problem("Expected a value");
      } else expect = "next";
    } else if (expect === "key") {
      if (!isString(token) && !isVariable(token)) return problem("Expected a name in double quotes");
      expect = "colon";
    } else if (expect === "colon") {
      if (token !== ":") return problem("Expected “:”");
      expect = "value";
    } else {
      if (token !== "," || !closer) return problem(closer ? `Expected “,” or “${closer}”` : "Expected the end");
      expect = closer === "}" ? "key" : "value";
    }
    previous = token;
  }
  const closer = open.at(-1);
  if (!closer && expect === "next") return null;
  return { from: text.length, to: text.length, message: closer ? `Missing “${closer}”` : "Expected a value" };
}

/**
 * The string being typed at `pos`, if there is one: where its content starts, and for a name of an
 * object the names used elsewhere. `names` is `null` for a string that is a value.
 */
export function stringAt(text: string, pos: number): { from: number; names: string[] | null } | null {
  const open: string[] = [];
  let previous = "";
  for (const match of text.slice(0, pos).matchAll(tokenPattern)) {
    const [, token, bad] = match;
    if (bad?.startsWith('"') && match.index + bad.length === pos) {
      const isName = open.at(-1) === "{" && (previous === "{" || previous === ",");
      return { from: match.index + 1, names: isName ? usedNames(text, match.index) : null };
    }
    if (token === undefined) continue;
    if (token === "{" || token === "[") open.push(token);
    else if (token === "}" || token === "]") open.pop();
    previous = token;
  }
  return null;
}

/** The names of all objects, but for the one that starts at `except`. */
function usedNames(text: string, except: number): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(/("(?:[^"\\\n]|\\.)*")(\s*:)?/g)) {
    const [, quoted, colon] = match;
    if (colon !== undefined && quoted && match.index !== except && quoted.length > 2) names.add(quoted.slice(1, -1));
  }
  return [...names];
}

/** The text with two-space indents, or `null` when it has a problem or nothing to lay out. */
export function formatJson(text: string): string | null {
  const tokens = tokenize(text);
  if (!Array.isArray(tokens) || tokens.length === 0 || jsonProblem(text)) return null;
  let out = "";
  let depth = 0;
  const line = () => "\n" + "  ".repeat(depth);
  tokens.forEach(({ text: token }, i) => {
    const previous = tokens[i - 1]?.text;
    if (token === "}" || token === "]") {
      depth -= 1;
      if (previous !== "{" && previous !== "[") out += line();
      out += token;
      return;
    }
    if (previous === "{" || previous === "[") out += line();
    out += token;
    if (token === "{" || token === "[") depth += 1;
    else if (token === ",") out += line();
    else if (token === ":") out += " ";
  });
  return out;
}
