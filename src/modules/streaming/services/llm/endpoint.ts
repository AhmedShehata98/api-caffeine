import type { LlmApi, LlmProviderId } from "../../constants/llmProviders";

/** What a pasted address may already end with, for each API. */
const chatPaths: Record<LlmApi, RegExp> = {
  openaiResponses: /\/responses$/,
  openaiChat: /\/chat\/completions$/,
  anthropicMessages: /\/messages$/,
  gemini: /\/models\/[^/]+:(streamGenerateContent|generateContent)$/,
};

/** The address without its query and last slashes, and the query with its `?`. */
function split(base: string): [string, string] {
  const trimmed = base.trim();
  const at = trimmed.indexOf("?");
  const path = at < 0 ? trimmed : trimmed.slice(0, at);
  return [path.replace(/\/+$/, ""), at < 0 ? "" : trimmed.slice(at)];
}

/** Where a question goes. A pasted full address is used as it is. */
export function chatUrl(base: string, api: LlmApi, model: string): string {
  const [path, query] = split(base);
  if (chatPaths[api].test(path)) return `${path}${query}`;
  switch (api) {
    case "openaiResponses":
      return `${path}/responses${query}`;
    case "openaiChat":
      return `${path}/chat/completions${query}`;
    case "anthropicMessages":
      return `${path}${path.endsWith("/v1") ? "" : "/v1"}/messages${query}`;
    case "gemini": {
      const root = /\/v1(beta)?$/.test(path) ? path : `${path}/v1beta`;
      const name = model.trim().replace(/^models\//, "");
      const rest = query === "" ? "" : `&${query.slice(1)}`;
      return `${root}/models/${name}:streamGenerateContent?alt=sse${rest}`;
    }
  }
}

/** Where the list of models is. */
export function modelsUrl(base: string, api: LlmApi, provider: LlmProviderId): string {
  const [given, query] = split(base);
  const path = given.replace(chatPaths[api], "");
  // Bedrock lists every model on the host, whichever API answers.
  if (provider === "bedrock") {
    const host = /^[a-z][a-z0-9+.-]*:\/\/[^/]+/i.exec(path)?.[0];
    if (host) return `${host}/v1/models${query}`;
  }
  if (api === "gemini") return `${/\/v1(beta)?$/.test(path) ? path : `${path}/v1beta`}/models${query}`;
  if (api === "anthropicMessages") return `${path}${path.endsWith("/v1") ? "" : "/v1"}/models${query}`;
  return `${path}/models${query}`;
}
