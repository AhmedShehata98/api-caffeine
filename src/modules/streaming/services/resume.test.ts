import { describe, expect, it } from "vitest";

import type { StreamRow } from "../../../lib/ipc/stream";
import { resumeReport } from "./resume";

/** Rows from a short script: an event ID, `null` for an event without one, or "resume". */
const rows = (...script: (string | null)[]) =>
  script.map((step, sequence) => ({
    sequence,
    kind: step === "resume" ? "resume" : "message",
    eventId: step === "resume" ? null : step,
  })) as StreamRow[];

describe("resumeReport", () => {
  it("says nothing while nothing happened", () => {
    expect(resumeReport(rows("1", "2", "3"))).toBeNull();
  });

  it("says there are none after a clean resume", () => {
    expect(resumeReport(rows("1", "2", "resume", "3"))).toBe("Resumed. No event lost. No event repeated.");
  });

  it("lists the lost and the repeated", () => {
    expect(resumeReport(rows("1", "2", "resume", "2", "5"))).toBe("Resumed. Lost: 3, 4. Repeated: 2.");
  });

  it("tells of a skipped ID without a resume", () => {
    expect(resumeReport(rows("1", "2", "4"))).toBe("Lost: 3. No event repeated.");
  });

  it("claims nothing about lost events when the IDs are not a count", () => {
    expect(resumeReport(rows("a", "b", "resume", "c"))).toContain("lost events cannot be told");
    expect(resumeReport(rows(null, "resume", null))).toContain("no event IDs");
  });

  it("waits for an event after the resume", () => {
    expect(resumeReport(rows("1", "2", "resume"))).toContain("Waiting");
  });
});
