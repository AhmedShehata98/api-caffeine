import type { StreamCheck, StreamCheckResult, StreamCheckRule, StreamRow, StreamStatus } from "../../../lib/ipc/stream";
import { duration, type Delivery } from "./delivery";

/** Worked out in the core from whole messages, or here from what the UI already knows. */
export type CheckRule =
  | StreamCheckRule
  | { type: "delivery"; withinMs: number }
  | { type: "closeCode"; code: number };

export type CheckKind = CheckRule["type"];

/** `rule` is `null` for a kind this version does not know; `stored` keeps it as it was. */
export interface ConnectionCheck {
  id: string;
  rule: CheckRule | null;
  stored?: Record<string, unknown>;
}

export type CheckOutcome = Omit<StreamCheckResult, "id">;

export const checkKinds: { value: CheckKind; label: string; webSocketOnly?: boolean }[] = [
  { value: "firstMessage", label: "First message in time" },
  { value: "silence", label: "No long silence" },
  { value: "match", label: "A message with a value" },
  { value: "json", label: "Every message is JSON" },
  { value: "delivery", label: "Delivery between participants", webSocketOnly: true },
  { value: "closeCode", label: "Close code", webSocketOnly: true },
];

export const newRule = (kind: CheckKind): CheckRule => {
  switch (kind) {
    case "firstMessage":
      return { type: kind, withinMs: 2000 };
    case "silence":
      return { type: kind, maxMs: 5000 };
    case "match":
      return { type: kind, path: "$.type", equals: "ready", withinMs: 2000 };
    case "json":
      return { type: kind };
    case "delivery":
      return { type: kind, withinMs: 1000 };
    case "closeCode":
      return { type: kind, code: 1000 };
  }
};

/** What a new connection starts with (C6). The IDs are fixed, so two new drafts compare equal. */
export const defaultChecks = (protocol: string): ConnectionCheck[] =>
  (protocol === "webrtc" || protocol === "llm" ? [] : protocol === "websocket" ? (["json"] as const) : (["firstMessage", "silence"] as const)).map((kind) => ({
    id: `default-${kind}`,
    rule: newRule(kind),
  }));

export function checkTitle(rule: CheckRule | null): string {
  switch (rule?.type) {
    case "firstMessage":
      return `First message within ${duration(rule.withinMs)}`;
    case "silence":
      return `Never silent for more than ${duration(rule.maxMs)}`;
    case "match":
      return `${rule.path.trim() || "A message"} is ${rule.equals} within ${duration(rule.withinMs)}`;
    case "json":
      return "Every message is JSON";
    case "delivery":
      return `Every message reaches everyone within ${duration(rule.withinMs)}`;
    case "closeCode":
      return `Closes with ${rule.code}`;
    default:
      return "A check this version does not know";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function ruleFromJson(row: Record<string, unknown>): CheckRule | null {
  const number = (key: string) => (typeof row[key] === "number" && row[key] >= 0 ? Math.round(row[key]) : null);
  const text = (key: string) => (typeof row[key] === "string" ? row[key] : null);
  switch (row["type"]) {
    case "firstMessage":
    case "delivery": {
      const withinMs = number("withinMs");
      return withinMs === null ? null : { type: row["type"], withinMs };
    }
    case "silence": {
      const maxMs = number("maxMs");
      return maxMs === null ? null : { type: "silence", maxMs };
    }
    case "match": {
      const path = text("path");
      const equals = text("equals");
      const withinMs = number("withinMs");
      return path === null || equals === null || withinMs === null ? null : { type: "match", path, equals, withinMs };
    }
    case "json":
      return { type: "json" };
    case "closeCode": {
      const code = number("code");
      return code === null ? null : { type: "closeCode", code };
    }
    default:
      return null;
  }
}

export function checksFromJson(value: unknown): ConnectionCheck[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((row, index) => {
    const id = typeof row["id"] === "string" ? row["id"] : String(index);
    const rule = ruleFromJson(row);
    return rule ? { id, rule } : { id, rule, stored: row };
  });
}

export const checksToJson = (checks: ConnectionCheck[]): Record<string, unknown>[] =>
  checks.map(({ id, rule, stored }) => (rule ? { id, ...rule } : { ...stored }));

/** The checks the core works out. */
export const coreChecks = (checks: ConnectionCheck[]): StreamCheck[] =>
  checks.flatMap(({ id, rule }) =>
    rule && rule.type !== "delivery" && rule.type !== "closeCode" ? [{ id, rule }] : [],
  );

export function deliveryOutcome(withinMs: number, deliveries: Map<number, Delivery[]>, participants: number): CheckOutcome {
  if (participants < 2) return { state: "waiting", note: "Needs two participants" };
  const all = [...deliveries.values()].flat().filter((d) => d.state !== "offline");
  const missed = all.filter((d) => d.state === "missed").length;
  const slowest = Math.max(0, ...all.map((d) => (d.state === "delivered" ? d.ms : 0)));
  if (missed > 0) return { state: "failed", note: `${missed} not delivered` };
  if (slowest > withinMs) return { state: "failed", note: `Slowest ${duration(slowest)}` };
  if (all.some((d) => d.state === "unknown")) return { state: "waiting", note: "Cannot tell: no ID came back" };
  if (!all.some((d) => d.state === "delivered")) return { state: "waiting", note: "No message delivered yet" };
  return all.some((d) => d.state === "waiting")
    ? { state: "waiting", note: "Waiting for a delivery" }
    : { state: "passed", note: `Slowest ${duration(slowest)}` };
}

export function closeOutcome(code: number, statuses: StreamStatus[]): CheckOutcome {
  for (const status of statuses) {
    if (status.state === "failed" || status.state === "lost") return { state: "failed", note: "Ended without a close" };
    if (status.state === "closed" && status.code !== code) {
      return { state: "failed", note: status.code === null ? "Closed without a code" : `Closed with ${status.code}` };
    }
  }
  return statuses.length > 0 && statuses.every((s) => s.state === "closed")
    ? { state: "passed", note: `Closed with ${code}` }
    : { state: "waiting", note: "Still open" };
}

/** A check for what a received message holds, with a second to spare. */
export function checkFromMessage(row: StreamRow, text: string): CheckRule {
  const withinMs = (Math.ceil(row.atMs / 1000) + 1) * 1000;
  try {
    const value: unknown = JSON.parse(text);
    if (isRecord(value)) {
      const plain = Object.entries(value).filter(([key, v]) => /^[\w-]+$/.test(key) && ["string", "number", "boolean"].includes(typeof v));
      const best = plain.find(([key]) => key === "type" || key === "event") ?? plain[0];
      if (best) return { type: "match", path: `$.${best[0]}`, equals: String(best[1]), withinMs };
    }
  } catch {
    // Not JSON: the whole message has to match.
  }
  return { type: "match", path: "", equals: text, withinMs };
}
