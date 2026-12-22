import type { KeyValue } from "./models";

/** One `key: value` line per row; a switched-off row starts with `# `. Port of `formatBulk`. */
export function formatBulk(items: KeyValue[]): string {
  return items
    .filter((i) => i.key !== "" || i.value !== "")
    .map((i) => `${i.enabled ? "" : "# "}${i.key}: ${i.value}`)
    .join("\n");
}

/** The reverse of `formatBulk`. Port of `parseBulk`. */
export function parseBulk(text: string): KeyValue[] {
  const items: KeyValue[] = [];
  for (const raw of text.split("\n")) {
    let line = dartTrim(raw);
    if (line === "") continue;
    let enabled = true;
    if (line.startsWith("#")) {
      enabled = false;
      line = dartTrim(line.slice(1));
      if (line === "") continue;
    }
    const colon = line.indexOf(":");
    items.push(
      colon < 0
        ? { key: line, value: "", enabled }
        : { key: dartTrim(line.slice(0, colon)), value: dartTrim(line.slice(colon + 1)), enabled },
    );
  }
  return items;
}

/** Dart's `String.trim` also strips U+0085, which JavaScript's `trim` keeps. */
const edge = /^[\s\u0085]+|[\s\u0085]+$/gu;
const dartTrim = (s: string): string => s.replace(edge, "");
