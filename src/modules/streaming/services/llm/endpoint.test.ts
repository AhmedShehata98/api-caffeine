import { describe, expect, it } from "vitest";

import { chatUrl, modelsUrl } from "./endpoint";

describe("chatUrl", () => {
  it("adds each API's path", () => {
    expect(chatUrl("https://a.test/v1/", "openaiChat", "m")).toBe("https://a.test/v1/chat/completions");
    expect(chatUrl("https://a.test/v1", "openaiResponses", "m")).toBe("https://a.test/v1/responses");
    expect(chatUrl("https://api.anthropic.com", "anthropicMessages", "m")).toBe("https://api.anthropic.com/v1/messages");
    expect(chatUrl("https://a.test/anthropic/v1", "anthropicMessages", "m")).toBe("https://a.test/anthropic/v1/messages");
    expect(chatUrl("https://g.test", "gemini", "models/g-1")).toBe(
      "https://g.test/v1beta/models/g-1:streamGenerateContent?alt=sse",
    );
    expect(chatUrl("practice:llm", "openaiChat", "practice")).toBe("practice:llm/chat/completions");
  });

  it("keeps a full address and a query", () => {
    expect(chatUrl("https://a.test/v1/chat/completions", "openaiChat", "m")).toBe("https://a.test/v1/chat/completions");
    expect(chatUrl("https://a.test/v1?api-version=1", "openaiChat", "m")).toBe(
      "https://a.test/v1/chat/completions?api-version=1",
    );
  });
});

describe("modelsUrl", () => {
  it("finds the list beside the chat", () => {
    expect(modelsUrl("https://a.test/v1/chat/completions", "openaiChat", "other")).toBe("https://a.test/v1/models");
    expect(modelsUrl("https://api.anthropic.com", "anthropicMessages", "anthropic")).toBe(
      "https://api.anthropic.com/v1/models",
    );
    expect(modelsUrl("https://g.test/v1beta", "gemini", "gemini")).toBe("https://g.test/v1beta/models");
    expect(modelsUrl("https://bedrock-mantle.us-east-1.api.aws/anthropic", "anthropicMessages", "bedrock")).toBe(
      "https://bedrock-mantle.us-east-1.api.aws/v1/models",
    );
  });
});
