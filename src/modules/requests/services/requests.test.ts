import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { memoryRequests, saved } from "../../../test/fakeRequests";
import { queryClient } from "../../../lib/query";
import { setCachedCollections } from "../../collections/services/cache";
import { formatBulk, parseBulk } from "./bulkEdit";
import { requestController } from "./controller";
import { setSavedRequestRepositoryForTests } from "./instance";
import {
  draftsEqual,
  emptyDraft,
  emptyGraphqlDraft,
  isDirty,
  toRow,
  toSavedRequest,
  type HttpRequestDraft,
  type KeyValue,
} from "./models";
import { applyRequestChange, cachedRequests, setCachedRequests } from "./cache";
import { useRequestTabs } from "../store/tabs";
import { paramsFromUrl, urlWithParams } from "./urlParamsSync";

describe("GraphQL rows", () => {
  const draft: HttpRequestDraft = {
    ...emptyGraphqlDraft(),
    url: "https://api.test/graphql",
    body: {
      type: "graphql",
      text: "query Pet($id: ID!) { pet(id: $id) { name } }",
      fields: [],
      graphql: { variables: '{ "id": {{petId}} }', operationName: "Pet", subscriptionUrl: "", connectionPayload: "" },
    },
  };
  const row = { id: "r1", collection_id: "c1", name: "Pet" };

  it("keeps the query and its texts through the database", () => {
    const stored = toRow(draft);
    expect(stored["body_type"]).toBe("graphql");
    expect(toSavedRequest({ ...row, ...stored }).draft).toEqual(draft);
  });

  it("shows a body that is not the expected JSON as the query", () => {
    expect(toSavedRequest({ ...row, body_type: "graphql", body: "{ pet }" }).draft.body.text).toBe("{ pet }");
  });

  it("tells a change to the variables apart", () => {
    const graphql = { variables: "{}", operationName: "Pet", subscriptionUrl: "", connectionPayload: "" };
    expect(draftsEqual(draft, { ...draft, body: { ...draft.body, graphql } })).toBe(false);
  });
});

interface SyncFixtures {
  paramsFromUrl: { url: string; existing: Partial<KeyValue>[]; params: KeyValue[] }[];
  urlWithParams: { url: string; params: Partial<KeyValue>[]; result: string }[];
  parseBulk: { text: string; items: KeyValue[] }[];
  formatBulk: { items: Partial<KeyValue>[]; text: string }[];
}

describe("url and params sync (fixtures written by the Dart code)", () => {
  // Written by the Dart code: flutter test test/migration/slice5a_fixtures_test.dart
  const f: SyncFixtures = JSON.parse(readFileSync("migration/fixtures/requests.json", "utf8"));

  it("reads params from the URL like Dart", () => {
    expect(f.paramsFromUrl.length).toBeGreaterThan(10);
    for (const c of f.paramsFromUrl) {
      expect(paramsFromUrl(c.url, c.existing.map(withDefaults)), c.url).toEqual(c.params);
    }
  });

  it("writes params into the URL like Dart", () => {
    for (const c of f.urlWithParams) {
      expect(urlWithParams(c.url, c.params.map(withDefaults)), c.url).toBe(c.result);
    }
  });

  it("parses and formats bulk text like Dart", () => {
    for (const c of f.parseBulk) expect(parseBulk(c.text), JSON.stringify(c.text)).toEqual(c.items);
    for (const c of f.formatBulk) expect(formatBulk(c.items.map(withDefaults)), JSON.stringify(c.items)).toBe(c.text);
  });
});

function withDefaults(r: Partial<KeyValue>): KeyValue {
  return { key: r.key ?? "", value: r.value ?? "", enabled: r.enabled ?? true };
}

describe("database rows (fixtures written by the Dart code)", () => {
  const raw = JSON.parse(readFileSync("migration/fixtures/requests.json", "utf8")) as {
    rowsFromRow: {
      row: Record<string, unknown>;
      position: number;
      version: number;
      method: string;
      url: string;
      params: KeyValue[];
      headers: KeyValue[];
      bodyType: string;
      bodyText: string;
      bodyFields: KeyValue[];
      schemaEnabled: boolean;
      schemaSource: string;
      authRow: unknown;
    }[];
  };

  it("reads stored rows like Dart", () => {
    expect(raw.rowsFromRow.length).toBeGreaterThan(10);
    for (const c of raw.rowsFromRow) {
      const r = toSavedRequest(c.row);
      const label = JSON.stringify(c.row);
      expect(r.position, label).toBe(c.position);
      expect(r.version, label).toBe(c.version);
      expect(r.draft.method, label).toBe(c.method);
      expect(r.draft.url, label).toBe(c.url);
      expect(r.draft.params, label).toEqual(c.params);
      expect(r.draft.headers, label).toEqual(c.headers);
      expect(r.draft.body.type, label).toBe(c.bodyType);
      expect(r.draft.body.text, label).toBe(c.bodyText);
      expect(r.draft.body.fields, label).toEqual(c.bodyFields);
      expect(r.draft.responseSchemaEnabled, label).toBe(c.schemaEnabled);
      expect(r.draft.responseSchemaSource, label).toBe(c.schemaSource);
      expect(toRow(r.draft)["auth"], label).toEqual(c.authRow);
    }
  });

  it("round-trips a draft through its columns", () => {
    const draft: HttpRequestDraft = {
      ...emptyDraft(),
      method: "POST",
      url: "http://h/p?a=1",
      headers: [{ key: "X", value: "1", enabled: false }],
      auth: { type: "apiKey", name: "k", value: "v", location: "query" },
      body: { type: "urlEncoded", text: "", fields: [{ key: "a", value: "b", enabled: true }] },
    };
    const row = { id: "r", collection_id: "c", name: "n", ...toRow(draft) };
    expect(toSavedRequest(row).draft).toEqual(draft);
  });
});

describe("dirty state", () => {
  it("compares drafts by content", () => {
    expect(draftsEqual(emptyDraft(), emptyDraft())).toBe(true);
    expect(draftsEqual(emptyDraft(), { ...emptyDraft(), url: "x" })).toBe(false);
  });

  it("an untouched new tab is clean, a typed one is dirty, a saved one compares to its saved draft", () => {
    useRequestTabs.setState({ tabs: [], activeId: null });
    const id = useRequestTabs.getState().openNew();
    const tab = () => useRequestTabs.getState().tabs.find((t) => t.id === id)!;
    expect(isDirty(tab())).toBe(false);
    useRequestTabs.getState().editActive((d) => ({ ...d, url: "http://x" }));
    expect(isDirty(tab())).toBe(true);
  });
});

describe("tabs", () => {
  beforeEach(() => useRequestTabs.setState({ tabs: [], activeId: null }));
  const store = () => useRequestTabs.getState();
  const draft = (url: string): HttpRequestDraft => ({ ...emptyDraft(), url });

  it("opens a saved request once and activates it afterwards", () => {
    const r = saved("r1", "c1", "One", draft("http://a"));
    store().openSaved(r);
    store().openNew();
    store().openSaved(r);
    expect(store().tabs).toHaveLength(2);
    expect(store().tabs.find((t) => t.id === store().activeId)?.savedRequestId).toBe("r1");
  });

  it("closing the active tab activates the nearest one on its left", () => {
    const a = store().openNew();
    const b = store().openNew();
    const c = store().openNew();
    store().activate(b);
    store().close(b);
    expect(store().activeId).toBe(a);
    store().activate(c);
    store().close(c);
    expect(store().activeId).toBe(a);
    store().close(a);
    expect(store().activeId).toBeNull();
  });

  it("closing the first tab activates the next one", () => {
    const a = store().openNew();
    const b = store().openNew();
    store().activate(a);
    store().close(a);
    expect(store().activeId).toBe(b);
  });

  it("opening a draft fills params from its URL", () => {
    store().openDraft(draft("http://h?a=1&b=2"), "From curl");
    expect(store().tabs[0]?.draft.params.map((p) => p.key)).toEqual(["a", "b"]);
    expect(store().tabs[0]?.name).toBe("From curl");
  });

  it("reconcile follows renames and detaches deleted requests", () => {
    store().openSaved(saved("r1", "c1", "One", draft("http://a")));
    store().openSaved(saved("r2", "c1", "Two", draft("http://b")));
    store().reconcile([saved("r1", "c2", "Uno", draft("http://a"))]);
    const [first, second] = store().tabs;
    expect(first).toMatchObject({ name: "Uno", collectionId: "c2", savedRequestId: "r1" });
    expect(second).toMatchObject({ name: "Two", savedRequestId: null, savedDraft: null });
  });

  it("closeWhere closes the tabs of a deleted collection", () => {
    store().openSaved(saved("r1", "c1", "One", draft("http://a")));
    store().openSaved(saved("r2", "c2", "Two", draft("http://b")));
    store().closeWhere((t) => t.collectionId === "c1");
    expect(store().tabs.map((t) => t.savedRequestId)).toEqual(["r2"]);
  });
});

describe("saving", () => {
  const project = "p1";
  beforeEach(() => {
    useRequestTabs.setState({ tabs: [], activeId: null });
    queryClient.clear();
    setCachedRequests(project, []);
  });
  const store = () => useRequestTabs.getState();

  it("saves a new request into a collection and marks the tab saved", async () => {
    const { repo, calls } = memoryRequests();
    setSavedRequestRepositoryForTests(repo);
    const id = store().openNew();
    store().editActive((d) => ({ ...d, url: "http://x", method: "POST" }));
    const result = await requestController.saveTab(project, id, { collectionId: "c1", name: "  Mine " });
    expect(result.ok).toBe(true);
    expect(calls).toEqual(["create Mine @0"]);
    expect(store().tabs[0]).toMatchObject({ name: "Mine", savedRequestId: "r1", savedVersion: 1, collectionId: "c1" });
    expect(isDirty(store().tabs[0]!)).toBe(false);
    expect(cachedRequests(project)).toHaveLength(1);
  });

  it("needs a collection for a new request and a name that is not blank", async () => {
    const { repo } = memoryRequests();
    setSavedRequestRepositoryForTests(repo);
    const id = store().openNew();
    const noCollection = await requestController.saveTab(project, id);
    expect(!noCollection.ok && noCollection.failure.message).toBe("Choose a collection to save in.");
    const blank = await requestController.saveTab(project, id, { collectionId: "c1", name: "  " });
    expect(!blank.ok && blank.failure.message).toBe("Request name is required.");
  });

  it("a request changed by someone else is a conflict; overwrite saves on top; reload takes theirs", async () => {
    const original = saved("r1", "c1", "One", { ...emptyDraft(), url: "http://a" });
    const { repo, rows } = memoryRequests([original]);
    setSavedRequestRepositoryForTests(repo);
    setCachedRequests(project, [original]);
    store().openSaved(original);
    const tabId = store().tabs[0]!.id;
    store().editActive((d) => ({ ...d, url: "http://mine" }));

    // A teammate saves first.
    rows[0] = { ...original, name: "Theirs", draft: { ...original.draft, url: "http://theirs" }, version: 2 };

    const conflict = await requestController.saveTab(project, tabId);
    expect(!conflict.ok && conflict.failure.kind).toBe("conflict");
    expect(store().tabs[0]?.draft.url).toBe("http://mine");

    const overwrite = await requestController.saveTab(project, tabId, { overwrite: true });
    expect(overwrite.ok).toBe(true);
    expect(rows[0]).toMatchObject({ version: 3, draft: { url: "http://mine" } });
    expect(store().tabs[0]).toMatchObject({ savedVersion: 3 });

    rows[0] = { ...rows[0]!, draft: { ...rows[0]!.draft, url: "http://theirs again" }, version: 4 };
    const reloaded = await requestController.reloadTab(project, tabId);
    expect(reloaded.ok).toBe(true);
    expect(store().tabs[0]?.draft.url).toBe("http://theirs again");
    expect(isDirty(store().tabs[0]!)).toBe(false);
  });

  it("overwrite of a request deleted by someone else says so", async () => {
    const original = saved("r1", "c1", "One", emptyDraft());
    const { repo, rows } = memoryRequests([original]);
    setSavedRequestRepositoryForTests(repo);
    store().openSaved(original);
    rows.length = 0;
    const result = await requestController.saveTab(project, store().tabs[0]!.id, { overwrite: true });
    expect(!result.ok && result.failure.message).toBe("This request was deleted by someone else.");
  });

  it("delete closes the tab; duplicate and rename update the cache", async () => {
    const original = saved("r1", "c1", "One", emptyDraft());
    const { repo } = memoryRequests([original]);
    setSavedRequestRepositoryForTests(repo);
    setCachedRequests(project, [original]);
    store().openSaved(original);

    const copy = await requestController.duplicate(project, original);
    expect(copy.ok && copy.value.name).toBe("One copy");
    const renamed = await requestController.rename(project, "r1", " Uno ");
    expect(renamed.ok && renamed.value.name).toBe("Uno");
    expect(cachedRequests(project).map((r) => r.name)).toEqual(["Uno", "One copy"]);

    await requestController.delete(project, "r1");
    expect(store().tabs).toHaveLength(0);
    expect(cachedRequests(project).map((r) => r.id)).toEqual(["r2"]);
  });
});

describe("live changes from teammates", () => {
  const project = "p1";
  beforeEach(() => {
    useRequestTabs.setState({ tabs: [], activeId: null });
    queryClient.clear();
  });

  const row = (id: string, version: number, name = "n") => ({
    id,
    collection_id: "c1",
    name,
    version,
    method: "GET",
    url: "http://x",
  });

  it("adds, updates and ignores older versions; deleting closes the tab", async () => {
    setCachedCollections(project, [{ id: "c1", projectId: project, name: "C", position: 0, version: 1 }]);
    setCachedRequests(project, []);
    applyRequestChange(project, { table: "requests", type: "insert", id: "r1", record: row("r1", 1) });
    expect(cachedRequests(project)).toHaveLength(1);
    applyRequestChange(project, { table: "requests", type: "update", id: "r1", record: row("r1", 3, "newer") });
    applyRequestChange(project, { table: "requests", type: "update", id: "r1", record: row("r1", 2, "older") });
    expect(cachedRequests(project)[0]?.name).toBe("newer");
    // A collection that is not ours.
    applyRequestChange(project, { table: "requests", type: "insert", id: "r9", record: { ...row("r9", 1), collection_id: "other" } });
    expect(cachedRequests(project)).toHaveLength(1);

    useRequestTabs.getState().openSaved(cachedRequests(project)[0]!);
    applyRequestChange(project, { table: "requests", type: "delete", id: "r1", record: {} });
    expect(cachedRequests(project)).toHaveLength(0);
    expect(useRequestTabs.getState().tabs).toHaveLength(0);
  });
});

