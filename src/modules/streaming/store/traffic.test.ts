import { describe, expect, it, vi } from "vitest";

import { ok } from "../../../lib/ipc/result";
import type { StreamRow } from "../../../lib/ipc/stream";
import { pullRows, useStreamTraffic } from "./traffic";

const core = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../../../lib/ipc/stream", () => ({ readStreamRows: core.read }));

const row = (sequence: number) => ({ sequence }) as unknown as StreamRow;

describe("pullRows", () => {
  it("pulls again when rows were announced while it was reading", async () => {
    let answer = () => {};
    core.read.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(ok({ rows: [row(1)], first: 1, head: 1 })))),
    );
    core.read.mockResolvedValue(ok({ rows: [row(2)], first: 1, head: 2 }));
    const first = pullRows("c1", 1);
    // A later tick: the running read has already seen an older head.
    await pullRows("c1", 1);
    answer();
    await first;
    await vi.waitFor(() => expect(useStreamTraffic.getState().traffic["c1"]?.rows.map((r) => r.sequence)).toEqual([1, 2]));
  });
});
