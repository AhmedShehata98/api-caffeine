/** The APIs a chat can speak. Rust uses the same names. */
export type LlmApi = "openaiResponses" | "openaiChat" | "anthropicMessages" | "gemini";

export const llmApiLabels: Record<LlmApi, string> = {
  openaiResponses: "Responses",
  openaiChat: "Chat Completions",
  anthropicMessages: "Messages",
  gemini: "generateContent",
};

/** How the key is sent: `Authorization: Bearer`, or a header of this name. */
export type KeyStyle = "bearer" | "x-api-key" | "api-key" | "x-goog-api-key" | "none";

export type LlmProviderId =
  | "openai"
  | "anthropic"
  | "gemini"
  | "bedrock"
  | "azure"
  | "openrouter"
  | "groq"
  | "deepseek"
  | "xai"
  | "mistral"
  | "ollama"
  | "lmstudio"
  | "other"
  | "practice";

export interface LlmProvider {
  id: LlmProviderId;
  name: string;
  /** `null`: not offered in the provider grid. */
  group: "cloud" | "local" | "other" | null;
  /** The first one is the usual one. */
  apis: readonly LlmApi[];
  baseUrl: (api: LlmApi, region: string) => string;
  keyStyle: (api: LlmApi) => KeyStyle;
  /** Said under the base URL. */
  hint?: string;
}

export const defaultRegion = "us-east-1";

const bearer = (): KeyStyle => "bearer";
const noKey = (): KeyStyle => "none";
const fixed = (url: string) => () => url;

const openAiApis = ["openaiResponses", "openaiChat"] as const;
const chatOnly = ["openaiChat"] as const;

const otherProvider: LlmProvider = {
  id: "other",
  name: "Other server",
  group: "other",
  apis: ["openaiChat", "openaiResponses", "anthropicMessages", "gemini"],
  baseUrl: fixed(""),
  keyStyle: (api) => (api === "anthropicMessages" ? "x-api-key" : api === "gemini" ? "x-goog-api-key" : "bearer"),
  hint: "Any server that speaks one of these formats.",
};

export const llmProviders: readonly LlmProvider[] = [
  { id: "openai", name: "OpenAI", group: "cloud", apis: openAiApis, baseUrl: fixed("https://api.openai.com/v1"), keyStyle: bearer },
  {
    id: "anthropic",
    name: "Anthropic",
    group: "cloud",
    apis: ["anthropicMessages"],
    baseUrl: fixed("https://api.anthropic.com"),
    keyStyle: () => "x-api-key",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    group: "cloud",
    apis: ["gemini", "openaiChat"],
    baseUrl: (api) =>
      api === "gemini"
        ? "https://generativelanguage.googleapis.com"
        : "https://generativelanguage.googleapis.com/v1beta/openai",
    keyStyle: (api) => (api === "gemini" ? "x-goog-api-key" : "bearer"),
  },
  {
    id: "bedrock",
    name: "AWS Bedrock",
    group: "cloud",
    apis: ["anthropicMessages", "openaiResponses", "openaiChat"],
    baseUrl: (api, region) =>
      `https://bedrock-mantle.${region || defaultRegion}.api.aws/${api === "anthropicMessages" ? "anthropic" : "v1"}`,
    keyStyle: bearer,
    hint: "Uses a Bedrock API key. Some models are under /openai/v1 instead of /v1.",
  },
  {
    id: "azure",
    name: "Azure OpenAI",
    group: "cloud",
    apis: openAiApis,
    baseUrl: fixed("https://YOUR-RESOURCE.openai.azure.com/openai/v1"),
    keyStyle: () => "api-key",
    hint: "Put your resource's name in the address. The model is the deployment's name.",
  },
  { id: "openrouter", name: "OpenRouter", group: "cloud", apis: chatOnly, baseUrl: fixed("https://openrouter.ai/api/v1"), keyStyle: bearer },
  { id: "groq", name: "Groq", group: "cloud", apis: chatOnly, baseUrl: fixed("https://api.groq.com/openai/v1"), keyStyle: bearer },
  { id: "deepseek", name: "DeepSeek", group: "cloud", apis: chatOnly, baseUrl: fixed("https://api.deepseek.com"), keyStyle: bearer },
  { id: "xai", name: "xAI", group: "cloud", apis: openAiApis, baseUrl: fixed("https://api.grok.com/v1"), keyStyle: bearer },
  { id: "mistral", name: "Mistral", group: "cloud", apis: chatOnly, baseUrl: fixed("https://api.mistral.ai/v1"), keyStyle: bearer },
  { id: "ollama", name: "Ollama", group: "local", apis: chatOnly, baseUrl: fixed("http://localhost:11434/v1"), keyStyle: noKey },
  {
    id: "lmstudio",
    name: "LM Studio",
    group: "local",
    apis: ["openaiChat", "openaiResponses"],
    baseUrl: fixed("http://localhost:1234/v1"),
    keyStyle: noKey,
  },
  otherProvider,
  // The server on this computer, reached by the address `practice:llm`.
  { id: "practice", name: "Practice model", group: null, apis: chatOnly, baseUrl: fixed("practice:llm"), keyStyle: noKey },
];

export const llmProvider = (id: LlmProviderId): LlmProvider =>
  llmProviders.find((p) => p.id === id) ?? otherProvider;
