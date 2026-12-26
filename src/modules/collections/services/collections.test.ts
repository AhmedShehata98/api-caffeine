import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { queryClient } from "../../../lib/query";
import type { ProjectChange } from "../../project/project";
import type { Collection } from "./models";
import { collectionController } from "./controller";
import { setCollectionRepositoryForTests } from "./instance";
import { applyCollectionChange, cachedCollections, collectionKeys, setCachedCollections } from "./cache";
import { CollectionService } from "./service";

interface Fixtures {
  collectionPositions: { positions: number[]; position: number; name: string }[];
  collectionBlankName: string;
}
const fixtures: Fixtures = JSON.parse(readFileSync("migration/fixtures/workspace.json", "utf8"));

import { memoryCollections as memory } from "../../../test/fakeCollections";

const col = (id: string, name: string, position = 0, version = 1): Collection => ({
  id,
  projectId: "p",
  name,
  position,
  version,
});

describe("collection service (fixtures from the Dart service)", () => {
  it("places a new collection after the last one and trims the name", async () => {
    for (const c of fixtures.collectionPositions) {
      const existing = c.positions.map((position, i) => col(`c${i}`, `n${i}`, position));
      const { repo } = memory(existing);
      const result = await new CollectionService(repo).create({ projectId: "p", name: "  New  ", existing });
      expect(result.ok && result.value.position, JSON.stringify(c.positions)).toBe(c.position);
      expect(result.ok && result.value.name).toBe(c.name);
    }
  });

  it("rejects a blank name without calling the repository", async () => {
    const { repo, calls } = memory();
    const result = await new CollectionService(repo).create({ projectId: "p", name: " ", existing: [] });
    expect(!result.ok && result.failure.message).toBe(fixtures.collectionBlankName);
    expect(calls).toEqual([]);
  });

  it("names a duplicate like a copy", async () => {
    const a = col("a", "Users", 0);
    const { repo, calls } = memory([a, col("b", "Users copy", 1)]);
    await new CollectionService(repo).duplicate(a, [a, col("b", "Users copy", 1)]);
    expect(calls).toEqual(["duplicate a as Users copy 2"]);
  });
});

const change = (type: ProjectChange["type"], id: string, record: Record<string, unknown> = {}): ProjectChange => ({
  table: "collections",
  type,
  id,
  record,
});
const row = (id: string, name: string, position: number, version: number) => ({
  id,
  project_id: "p",
  name,
  position,
  version,
});

describe("collection cache", () => {
  beforeEach(() => queryClient.clear());
  it("adds, updates and removes collections other people change, in position order", () => {
    setCachedCollections("p", [col("a", "A", 0), col("c", "C", 2)]);
    applyCollectionChange("p", change("insert", "b", row("b", "B", 1, 1)));
    expect(cachedCollections("p").map((c) => c.id)).toEqual(["a", "b", "c"]);
    applyCollectionChange("p", change("update", "b", row("b", "B2", 1, 2)));
    expect(cachedCollections("p")[1]).toMatchObject({ name: "B2", version: 2 });
    applyCollectionChange("p", change("delete", "a"));
    expect(cachedCollections("p").map((c) => c.id)).toEqual(["b", "c"]);
  });

  it("ignores an older version (the echo of our own write) and deletes of unknown ids", () => {
    setCachedCollections("p", [col("a", "New", 0, 3)]);
    applyCollectionChange("p", change("update", "a", row("a", "Old", 0, 2)));
    expect(cachedCollections("p")[0]?.name).toBe("New");
    applyCollectionChange("p", change("delete", "zzz"));
    expect(cachedCollections("p")).toHaveLength(1);
  });

  it("ignores other tables, rows it cannot read, and projects it has not loaded", () => {
    applyCollectionChange("p", change("insert", "a", row("a", "A", 0, 1)));
    expect(queryClient.getQueryData(collectionKeys.list("p"))).toBeUndefined();
    setCachedCollections("p", []);
    applyCollectionChange("p", { table: "requests", type: "insert", id: "x", record: {} });
    applyCollectionChange("p", change("insert", "bad", { id: "bad" }));
    expect(cachedCollections("p")).toEqual([]);
  });

  it("keeps the cache in step with the controller's writes", async () => {
    const { repo } = memory();
    setCollectionRepositoryForTests(repo);
    setCachedCollections("p", []);
    const created = await collectionController.create("p", "Users");
    expect(created.ok && created.value.position).toBe(0);
    const first = cachedCollections("p")[0]!;
    expect((await collectionController.rename(first, "People")).ok).toBe(true);
    expect(cachedCollections("p")[0]).toMatchObject({ name: "People", version: 2 });
    // A teammate renamed it first: our copy is stale, so the write is a conflict and the cache is untouched.
    setCachedCollections("p", [{ ...cachedCollections("p")[0]!, version: 1 }]);
    const stale = await collectionController.rename(cachedCollections("p")[0]!, "Mine");
    expect(!stale.ok && stale.failure.kind).toBe("conflict");
    expect(cachedCollections("p")[0]?.name).toBe("People");
    expect((await collectionController.delete(cachedCollections("p")[0]!)).ok).toBe(true);
    expect(cachedCollections("p")).toEqual([]);
    setCollectionRepositoryForTests(undefined);
  });
});
