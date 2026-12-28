import { Kind, parse } from "graphql";

export interface Operation {
  /** Empty for an unnamed operation. */
  name: string;
  type: "query" | "mutation" | "subscription";
}

const template = /\{\{[^{}]*\}\}/g;

/** `{{name}}` is filled in by Rust before sending; here it stands for a value of the same length. */
const maskTemplates = (text: string) => text.replace(template, (match) => "0".padEnd(match.length, " "));

/** The operations of a document, or `null` when it cannot be read. */
export function listOperations(query: string): Operation[] | null {
  try {
    return parse(maskTemplates(query)).definitions.flatMap((d) =>
      d.kind === Kind.OPERATION_DEFINITION ? [{ name: d.name?.value ?? "", type: d.operation }] : [],
    );
  } catch {
    return null;
  }
}

export function variablesProblem(text: string): string | null {
  if (text.trim() === "") return null;
  try {
    const value: unknown = JSON.parse(maskTemplates(text));
    if (typeof value === "object" && value !== null && !Array.isArray(value)) return null;
  } catch {
    // Reported below.
  }
  return "Variables must be a JSON object.";
}

/**
 * The operation name to send. A document with problems is sent as it is, so the server can say
 * what is wrong; only a missing choice and a subscription stop the send.
 */
export function prepareOperation(query: string, operationName: string): { operationName: string } | { problem: string } {
  const operations = listOperations(query);
  if (operations === null) return { operationName };
  const several = operations.length > 1;
  const chosen = several ? operations.find((o) => o.name !== "" && o.name === operationName) : operations[0];
  if (several && !chosen) {
    return operations.some((o) => o.name !== "") ? { problem: "Choose which operation to run." } : { operationName: "" };
  }
  if (chosen?.type === "subscription") return { problem: "Subscriptions are not supported yet." };
  // A name left over from an earlier document would make the server refuse a single operation.
  return { operationName: several ? operationName : "" };
}
