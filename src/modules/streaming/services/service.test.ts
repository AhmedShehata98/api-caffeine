import { beforeEach, describe, expect, it } from "vitest";

import type { RequestAuth } from "../../../lib/ipc/bindings/request";
import { newRow } from "../../requests/requests";
import { FakeStreamWorld } from "../../../test/fakeStreamConnections";
import { emptyConnectionDraft, toConnection, toRow, type ConnectionDraft, type StreamConnection } from "./models";
import { StreamCatalogService } from "./service";

function draft(auth: RequestAuth = { type: "none" }, patch: Partial<ConnectionDraft> = {}): ConnectionDraft {
  const base = emptyConnectionDraft("Feed");
  return { ...base, request: { ...base.request, url: "{{baseUrl}}/events", auth }, ...patch };
}

describe("StreamCatalogService", () => {
  let world: FakeStreamWorld;
  let service: StreamCatalogService;

  beforeEach(() => {
    world = new FakeStreamWorld();
    service = new StreamCatalogService(() => world.repository, world.secrets);
  });

  const create = (input: ConnectionDraft) =>
    service.create({ id: "c1", projectId: "p1", protocol: "sse", draft: input });

  async function created(input: ConnectionDraft): Promise<StreamConnection> {
    const result = await create(input);
    if (!result.ok) throw new Error(result.failure.message);
    return result.value;
  }

  const stored = () => JSON.stringify(world.rows);

  it("keeps a typed token and secret header on the device only", async () => {
    const input = draft({ type: "bearer", token: "abc123" });
    input.request.headers = [newRow("X-Api-Key", "k-456"), newRow("Accept-Language", "en")];

    const connection = await created(input);

    expect(stored()).not.toContain("abc123");
    expect(stored()).not.toContain("k-456");
    expect(stored()).toContain('"en"');
    expect(connection.draft.secretKeys).toEqual(["auth.token", "header.x-api-key"]);
    expect(world.device.get("c1")).toEqual({ "auth.token": "abc123", "header.x-api-key": "k-456" });
  });

  it.each(["{{token}}", "Bearer {{token}}", " bearer {{ api token }} "])("syncs the reference %s", async (token) => {
    await created(draft({ type: "bearer", token }));

    expect(stored()).toContain(JSON.stringify(token).slice(1, -1));
    expect(world.device.size).toBe(0);
  });

  it.each(["Bearer abc", "{{a}}-literal", "Basic {{a}}"])("treats %s as a secret value", async (token) => {
    await created(draft({ type: "bearer", token }));

    expect(stored()).not.toContain(token);
    expect(world.device.get("c1")).toEqual({ "auth.token": token });
  });

  it("does not list an auth value that was left empty", async () => {
    const connection = await created(draft({ type: "basic", username: "ann", password: "" }));

    expect(connection.draft.secretKeys).toEqual([]);
  });

  it("keeps a value that is missing on this device listed", async () => {
    const connection = await created(draft({ type: "bearer", token: "abc" }));
    world.device.clear();

    const saved = await service.save({
      current: connection,
      draft: { ...connection.draft, name: "Renamed" },
      missingSecretKeys: ["auth.token"],
    });

    expect(saved.ok && saved.value.draft.secretKeys).toEqual(["auth.token"]);
    expect(world.device.size).toBe(0);
  });

  it("keeps the device value when the form left it empty", async () => {
    const connection = await created(draft({ type: "bearer", token: "abc" }));

    await service.save({ current: connection, draft: connection.draft, missingSecretKeys: ["auth.token"] });

    expect(world.device.get("c1")).toEqual({ "auth.token": "abc" });
  });

  it("forgets a value the user cleared", async () => {
    const connection = await created(draft({ type: "bearer", token: "abc" }));

    await service.save({ current: connection, draft: connection.draft, missingSecretKeys: [] });

    expect(world.device.size).toBe(0);
  });

  it("refuses a secret header that appears twice", async () => {
    const input = draft();
    input.request.headers = [newRow("Authorization", "a"), newRow("authorization", "b")];

    const result = await create(input);

    expect(result.ok ? "" : result.failure.message).toContain("appears twice");
    expect(world.rows).toEqual([]);
  });

  it.each(["https://me:pw@host/x", "me:pw@host/x"])("refuses a login in the address %s", async (url) => {
    const input = draft();
    input.request.url = url;

    expect((await create(input)).ok).toBe(false);
    expect(world.rows).toEqual([]);
  });

  it("removes the row when its secrets cannot be kept", async () => {
    world.secretFailure = "no keyring";

    const result = await create(draft({ type: "bearer", token: "abc" }));

    expect(result.ok).toBe(false);
    expect(world.rows).toEqual([]);
  });

  it("reports a conflict and leaves the device value", async () => {
    const connection = await created(draft({ type: "bearer", token: "abc" }));
    await service.rename(connection, "Theirs");

    const result = await service.save({
      current: connection,
      draft: draft({ type: "bearer", token: "new" }),
      missingSecretKeys: [],
      expectedVersion: connection.version,
    });

    expect(result.ok ? null : result.failure.kind).toBe("conflict");
    expect(world.device.get("c1")).toEqual({ "auth.token": "abc" });
  });

  it("does not change a connection saved by a newer version", async () => {
    const newer = toConnection({
      ...toRow(draft()),
      settings: { v: 2, method: "GET" },
      id: "c1",
      project_id: "p1",
      protocol: "sse",
      version: 4,
    });

    expect(newer.editable).toBe(false);
    expect((await service.save({ current: newer, draft: newer.draft, missingSecretKeys: [] })).ok).toBe(false);
  });

  it("copies and deletes a connection with its device values", async () => {
    const connection = await created(draft({ type: "bearer", token: "abc" }));

    const copy = await service.duplicate(connection, "c2", [connection.draft.name]);
    expect(copy.ok && copy.value.draft.name).toBe("Feed copy");
    expect(world.device.get("c2")).toEqual({ "auth.token": "abc" });

    await service.delete(connection);
    expect(world.device.has("c1")).toBe(false);
    expect(world.rows.map((r) => r["id"])).toEqual(["c2"]);
  });
});
