import type { PathSegment } from "../../../lib/ipc/bindings/schema_test";

/** `$.a[0]["odd key"]`, as shown in the issue list. Port of `schemaIssuePath`. */
export function schemaIssuePath(segments: PathSegment[]): string {
  let out = "$";
  for (const segment of segments) {
    if (typeof segment === "number") out += `[${segment}]`;
    else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(segment)) out += `.${segment}`;
    else out += `[${JSON.stringify(segment)}]`;
  }
  return out;
}
