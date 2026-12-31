import type { RequestAuth } from "../../../../lib/ipc/bindings/request";
import { llmProvider, type KeyStyle, type LlmApi, type LlmProviderId } from "../../constants/llmProviders";
import type { ConnectionDraft } from "../models";
import { emptyLlm } from "./options";
import { originOf } from "./origin";

function authFor(style: KeyStyle, key: string): RequestAuth {
  if (style === "none") return { type: "none" };
  if (style === "bearer") return { type: "bearer", token: key };
  return { type: "apiKey", name: style, value: key, location: "header" };
}

export const keyOf = (auth: RequestAuth): string =>
  auth.type === "bearer" ? auth.token : auth.type === "apiKey" ? auth.value : "";

export const withKey = (auth: RequestAuth, key: string): RequestAuth =>
  auth.type === "bearer" ? { ...auth, token: key } : auth.type === "apiKey" ? { ...auth, value: key } : auth;

interface Choice {
  provider: LlmProviderId;
  api?: LlmApi;
  region?: string;
}

/**
 * The draft aimed at a provider: its address and the way its key is sent. The key itself
 * stays only while the address stays on the same host.
 */
export function withProvider(draft: ConnectionDraft, choice: Choice): ConnectionDraft {
  const provider = llmProvider(choice.provider);
  const before = draft.llm;
  const same = before?.provider === choice.provider;
  const options = same ? before : { ...emptyLlm(choice.provider), instructions: before?.instructions ?? "" };
  const api = choice.api ?? options.api;
  const region = choice.region ?? options.region;
  // A server of one's own keeps the address that was typed.
  const url = choice.provider === "other" && same ? draft.request.url : provider.baseUrl(api, region);
  const kept = originOf(url) === originOf(draft.request.url) ? keyOf(draft.request.auth) : "";
  return {
    ...draft,
    llm: { ...options, api, region },
    request: { ...draft.request, url, auth: authFor(provider.keyStyle(api), kept) },
  };
}

export const newLlmDraft = (draft: ConnectionDraft, provider: LlmProviderId): ConnectionDraft =>
  withProvider({ ...draft, llm: null }, { provider });
