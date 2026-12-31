import { describe, expect, it } from "vitest";

import { emptyConnectionDraft, toConnection, toRow } from "../models";
import { prepareSave } from "../service";
import { newLlmDraft, withKey, withProvider } from "./draft";
import { llmFromJson, parseExtra } from "./options";
import { originKey, originOf } from "./origin";

const keyed = (key: string, url?: string) => {
  const draft = newLlmDraft(emptyConnectionDraft("Model"), "anthropic");
  const request = { ...draft.request, url: url ?? draft.request.url, auth: withKey(draft.request.auth, key) };
  return { ...draft, request };
};

describe("originOf", () => {
  it("is scheme, host and port, as typed", () => {
    expect(originOf(" HTTPS://API.example.com:8443/v1?x=1 ")).toBe("https://api.example.com:8443");
    expect(originOf("{{baseUrl}}/v1")).toBe("{{baseurl}}");
    expect(originOf("practice:llm")).toBe("practice:llm");
  });
});

describe("withProvider", () => {
  it("sends the key the way the provider wants it", () => {
    const { auth } = keyed("k").request;
    expect(auth).toEqual({ type: "apiKey", name: "x-api-key", value: "k", location: "header" });
  });

  it("drops the key when the address moves to another host", () => {
    const moved = withProvider(keyed("k"), { provider: "openai" });
    expect(moved.request.url).toBe("https://api.openai.com/v1");
    expect(moved.request.auth).toEqual({ type: "bearer", token: "" });
  });

  it("keeps it while the host stays", () => {
    const bedrock = newLlmDraft(emptyConnectionDraft(), "bedrock");
    const draft = { ...bedrock, request: { ...bedrock.request, auth: withKey(bedrock.request.auth, "k") } };
    const chat = withProvider(draft, { provider: "bedrock", api: "openaiChat" });
    expect(chat.request.url).toBe("https://bedrock-mantle.us-east-1.api.aws/v1");
    expect(chat.request.auth).toEqual({ type: "bearer", token: "k" });
    const elsewhere = withProvider(chat, { provider: "bedrock", region: "eu-west-1" });
    expect(elsewhere.request.auth).toEqual({ type: "bearer", token: "" });
  });
});

describe("saving a chat connection", () => {
  it("keeps the key on the device with the address it belongs to", () => {
    const saved = prepareSave(keyed("sk-secret"), {}, []);
    expect(saved.ok && saved.value.local).toEqual({ "auth.value": "sk-secret", [originKey]: "https://api.anthropic.com" });
    expect(JSON.stringify(saved.ok && toRow(saved.value.draft))).not.toContain("sk-secret");
  });

  it("keeps the old address for a key that is not at hand", () => {
    const old = { "auth.value": "sk-secret", [originKey]: "https://api.anthropic.com" };
    const saved = prepareSave(keyed("", "https://elsewhere.test"), old, ["auth.value"]);
    expect(saved.ok && saved.value.local).toEqual(old);
  });

  it("comes back with its options", () => {
    const draft = newLlmDraft(emptyConnectionDraft("Model"), "gemini");
    const row = { ...toRow(draft), id: "c1", project_id: "p1", protocol: "llm", version: 1 };
    expect(toConnection(row).draft.llm).toEqual(draft.llm);
  });
});

describe("llmFromJson", () => {
  it("fills what a row does not say", () => {
    expect(llmFromJson({ provider: "nobody", temperature: "hot" })).toMatchObject({
      provider: "other",
      api: "openaiChat",
      temperature: null,
      showReasoning: false,
    });
  });
});

describe("parseExtra", () => {
  it("takes a JSON object or nothing", () => {
    expect(parseExtra(" ")).toEqual({ value: null });
    expect(parseExtra('{"top_p":1}')).toEqual({ value: { top_p: 1 } });
    expect(parseExtra("[1]")).toHaveProperty("error");
    expect(parseExtra("{")).toHaveProperty("error");
  });
});
