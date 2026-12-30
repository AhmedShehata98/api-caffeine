import type { StreamRow } from "../../../lib/ipc/stream";

/** The most IDs named; the rest are counted. */
const listed = 10;

const list = (ids: string[]) =>
  ids.length > listed ? `${ids.slice(0, listed).join(", ")} and ${ids.length - listed} more` : ids.join(", ");

const whole = (id: string): number | null => (/^\d{1,15}$/.test(id) ? Number(id) : null);

/** The numbers passed over, when the IDs count up by one; `null` when they do not. */
function passedOver(ids: string[]): string[] | null {
  const numbers = ids.map(whole);
  const [first, second] = numbers;
  if (first === null || first === undefined || second !== first + 1) return null;
  const lost: string[] = [];
  let next = first;
  for (const number of numbers) {
    if (number === null) return null;
    // A jump of thousands is not worth naming one by one.
    for (let id = next; id < number && lost.length <= 1000; id++) lost.push(String(id));
    next = Math.max(next, number + 1);
  }
  return lost;
}

/**
 * What a resumed event stream lost or sent again (FR-38), or `null` when there is nothing to
 * say: it was never resumed and nothing is missing.
 */
export function resumeReport(rows: StreamRow[]): string | null {
  const resumedAt = rows.findLast((row) => row.kind === "resume")?.sequence;
  const ids: string[] = [];
  const seen = new Set<string>();
  const repeated = new Set<string>();
  let after = 0;
  for (const row of rows) {
    if (row.kind !== "message" || row.eventId === null || row.eventId === "") continue;
    if (seen.has(row.eventId)) repeated.add(row.eventId);
    seen.add(row.eventId);
    ids.push(row.eventId);
    if (resumedAt !== undefined && row.sequence > resumedAt) after++;
  }
  // A repeat is not a step in the count.
  const lost = passedOver([...new Set(ids)]);
  if (resumedAt === undefined && !lost?.length && repeated.size === 0) return null;
  if (ids.length === 0) return "Resumed. This stream has no event IDs, so lost events cannot be told.";
  if (resumedAt !== undefined && after === 0) return "Resumed. Waiting for the next event ID.";

  const parts = [
    lost === null ? "The IDs do not count up by one, so lost events cannot be told" : lost.length > 0 ? `Lost: ${list(lost)}` : "No event lost",
    repeated.size > 0 ? `Repeated: ${list([...repeated])}` : "No event repeated",
  ];
  return `${resumedAt === undefined ? "" : "Resumed. "}${parts.join(". ")}.`;
}
