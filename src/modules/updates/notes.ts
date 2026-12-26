/** The part of Markdown our change log uses: headings, bullets, paragraphs, bold, `code` and web links. */
export type Inline =
  | { kind: "text" | "bold" | "code"; text: string }
  | { kind: "link"; text: string; url: string };

export type Block =
  | { kind: "heading" | "paragraph"; content: Inline[] }
  | { kind: "list"; items: Inline[][] };

const inlinePattern = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^\s)]+)\)/g;

function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  let end = 0;
  for (const match of text.matchAll(inlinePattern)) {
    const [whole, bold, code, label, url] = match;
    if (match.index > end) parts.push({ kind: "text", text: text.slice(end, match.index) });
    if (bold !== undefined) parts.push({ kind: "bold", text: bold });
    else if (code !== undefined) parts.push({ kind: "code", text: code });
    else if (label !== undefined && url !== undefined) {
      // A path inside the repository leads nowhere from the app, so only its label stays.
      parts.push(url.startsWith("https://") ? { kind: "link", text: label, url } : { kind: "text", text: label });
    }
    end = match.index + whole.length;
  }
  if (end < text.length) parts.push({ kind: "text", text: text.slice(end) });
  return parts;
}

/** Anything it does not know stays as plain text. */
export function parseNotes(markdown: string): Block[] {
  type Raw = { kind: "heading" | "paragraph"; text: string } | { kind: "list"; items: string[] };
  const blocks: Raw[] = [];
  // A line belongs to the block above it until an empty line.
  let open = false;
  for (const line of markdown.split(/\r?\n/).map((l) => l.trim())) {
    const last = blocks.at(-1);
    const heading = /^#{1,6}\s+(.+)$/.exec(line)?.[1];
    const bullet = /^[-*]\s+(.+)$/.exec(line)?.[1];
    if (line === "") open = false;
    else if (heading !== undefined) {
      blocks.push({ kind: "heading", text: heading });
      open = false;
    } else if (bullet !== undefined) {
      if (last?.kind === "list") last.items.push(bullet);
      else blocks.push({ kind: "list", items: [bullet] });
      open = true;
    } else if (open && last?.kind === "list") last.items.push(`${last.items.pop() ?? ""} ${line}`);
    else if (open && last?.kind === "paragraph") last.text += ` ${line}`;
    else {
      blocks.push({ kind: "paragraph", text: line });
      open = true;
    }
  }
  return blocks.map((block) =>
    block.kind === "list"
      ? { kind: "list", items: block.items.map(parseInline) }
      : { kind: block.kind, content: parseInline(block.text) },
  );
}
