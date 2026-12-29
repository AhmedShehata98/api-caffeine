import { beforeEach, describe, expect, it } from "vitest";

import { queryClient } from "../../../lib/query";
import { applyStreamConnectionChange, connectionKeys } from "./cache";
import { emptyConnectionDraft, toConnection, toRow, type StreamConnection } from "./models";

const row = (version: number, name: string, projectId = "p1") => ({
  ...toRow(emptyConnectionDraft(name)),
  id: "c1",
  project_id: projectId,
  protocol: "sse",
  version,
});

const names = () =>
  queryClient.getQueryData<StreamConnection[]>(connectionKeys.list("p1"))?.map((c) => c.draft.name);

const update = (record: Record<string, unknown>) =>
  applyStreamConnectionChange("p1", { table: "stream_connections", type: "update", id: "c1", record });

describe("applyStreamConnectionChange", () => {
  beforeEach(() => {
    queryClient.clear();
    queryClient.setQueryData(connectionKeys.list("p1"), [toConnection(row(3, "current"))]);
  });

  it("takes a newer row and ignores an older one", () => {
    update(row(2, "old"));
    expect(names()).toEqual(["current"]);

    update(row(4, "new"));
    expect(names()).toEqual(["new"]);
  });

  it("ignores rows of another project and removes deleted ones", () => {
    update(row(9, "elsewhere", "p2"));
    expect(names()).toEqual(["current"]);

    applyStreamConnectionChange("p1", { table: "stream_connections", type: "delete", id: "c1", record: {} });
    expect(names()).toEqual([]);
  });
});
