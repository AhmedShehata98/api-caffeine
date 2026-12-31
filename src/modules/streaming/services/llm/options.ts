import { isRow, optNumber, optString } from "../../../../lib/supabase/rows";
import { defaultRegion, llmProvider, llmProviders, type LlmApi, type LlmProviderId } from "../../constants/llmProviders";

/** What a chat connection has on top of its address, key and headers. */
export interface LlmOptions {
  provider: LlmProviderId;
  api: LlmApi;
  /** AWS Bedrock only. */
  region: string;
  model: string;
  instructions: string;
  /** `null`: not sent, so the server's own value is used. As are the next two. */
  temperature: number | null;
  maxTokens: number | null;
  effort: string | null;
  showReasoning: boolean;
  /** A JSON object merged into the request's body. */
  extra: string;
}

export const efforts = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

export function emptyLlm(provider: LlmProviderId = "openai"): LlmOptions {
  return {
    provider,
    api: llmProvider(provider).apis[0] ?? "openaiChat",
    region: defaultRegion,
    model: provider === "practice" ? "practice" : "",
    instructions: "",
    temperature: null,
    maxTokens: null,
    effort: null,
    // Off until asked for: some models refuse the field.
    showReasoning: false,
    extra: "",
  };
}

export function llmFromJson(value: unknown): LlmOptions {
  const row = isRow(value) ? value : {};
  const provider = llmProviders.find((p) => p.id === row["provider"])?.id ?? "other";
  const usual = emptyLlm(provider);
  const apis: LlmApi[] = ["openaiResponses", "openaiChat", "anthropicMessages", "gemini"];
  return {
    provider,
    api: apis.find((api) => api === row["api"]) ?? usual.api,
    region: optString(row, "region") ?? usual.region,
    model: optString(row, "model") ?? "",
    instructions: optString(row, "instructions") ?? "",
    temperature: optNumber(row, "temperature") ?? null,
    maxTokens: optNumber(row, "maxTokens") ?? null,
    effort: optString(row, "effort") ?? null,
    showReasoning: row["showReasoning"] === true,
    extra: optString(row, "extra") ?? "",
  };
}

/** The "Extra fields" text as an object, `null` when it is empty, or why it cannot be used. */
export function parseExtra(text: string): { value: Record<string, unknown> | null } | { error: string } {
  if (text.trim() === "") return { value: null };
  try {
    const value: unknown = JSON.parse(text);
    return isRow(value) ? { value } : { error: "Extra fields must be a JSON object." };
  } catch {
    return { error: "Extra fields are not valid JSON." };
  }
}
