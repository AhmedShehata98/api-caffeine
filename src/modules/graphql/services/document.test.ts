import { describe, expect, it } from "vitest";

import { listOperations, prepareOperation, variablesProblem } from "./document";

const two = "query Pet { pet { name } }\nmutation Rename { rename { name } }";

describe("listOperations", () => {
  it("reads names and kinds, with templates in the document", () => {
    expect(listOperations("query Pet { pet(id: {{petId}}) { name } }")).toEqual([{ name: "Pet", type: "query" }]);
  });

  it("returns null for a document it cannot read", () => {
    expect(listOperations("query {")).toBeNull();
  });
});

describe("prepareOperation", () => {
  it("asks which of several operations to run", () => {
    expect(prepareOperation(two, "")).toEqual({ problem: "Choose which operation to run." });
    expect(prepareOperation(two, "Gone")).toEqual({ problem: "Choose which operation to run." });
    expect(prepareOperation(two, "Rename")).toEqual({ operationName: "Rename" });
  });

  it("drops a stale name when there is one operation", () => {
    expect(prepareOperation("{ pet { name } }", "Old")).toEqual({ operationName: "" });
  });

  it("sends a document with a syntax error as it is", () => {
    expect(prepareOperation("query {", "Pet")).toEqual({ operationName: "Pet" });
  });

  it("does not send a subscription", () => {
    expect(prepareOperation("subscription { petAdded { name } }", "")).toEqual({
      problem: "Subscriptions are not supported yet.",
    });
  });
});

describe("variablesProblem", () => {
  it("accepts an empty text, an object and templates", () => {
    for (const text of ["", '{"id": "{{petId}}"}', '{"count": {{count}}}', '{"big": 12345678901234567890}']) {
      expect(variablesProblem(text), text).toBeNull();
    }
  });

  it("refuses anything else", () => {
    for (const text of ["[1]", "1", "{", "null"]) {
      expect(variablesProblem(text), text).toBe("Variables must be a JSON object.");
    }
  });
});
