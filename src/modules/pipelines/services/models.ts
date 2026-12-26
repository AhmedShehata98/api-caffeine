import { reqString, type Row } from "../../../lib/supabase/rows";

/** A saved pipeline definition belonging to a project. */
export interface Pipeline {
  id: string;
  projectId: string;
  name: string;
  formatVersion: number;
  revision: number;
  /** Stored JSON. Rust reads and checks it. */
  definition: unknown;
}

export interface StepSummary {
  id: string;
  name: string;
  requestId: string;
  enabled: boolean;
  /** Null uses the default from Settings. */
  timeoutMs: number | null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The steps to show, or `null` when the stored definition cannot be read. Rust does the full check. */
export function stepsOf(pipeline: Pipeline): StepSummary[] | null {
  if (pipeline.formatVersion !== 1 || !isObject(pipeline.definition)) return null;
  const steps: unknown = pipeline.definition["steps"];
  if (!Array.isArray(steps)) return null;
  const read: StepSummary[] = [];
  for (const step of steps as unknown[]) {
    if (!isObject(step)) return null;
    const { id, name, requestId, enabled, timeoutMs } = step;
    if (typeof id !== "string" || typeof name !== "string" || typeof requestId !== "string") return null;
    const timeout = typeof timeoutMs === "number" ? timeoutMs : null;
    read.push({ id, name, requestId, enabled: enabled !== false, timeoutMs: timeout });
  }
  return read;
}

/** `s_` and 16 random bytes in unpadded base64url, as the Dart app made them. */
export function newStepId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const text = btoa(String.fromCharCode(...bytes));
  return `s_${text.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`;
}

export function toPipeline(row: Row): Pipeline {
  const formatVersion = row["format_version"];
  const revision = row["version"];
  if (typeof formatVersion !== "number" || typeof revision !== "number") throw new TypeError("Invalid pipeline row.");
  return {
    id: reqString(row, "id"),
    projectId: reqString(row, "project_id"),
    name: reqString(row, "name"),
    formatVersion,
    revision,
    definition: row["definition"],
  };
}
