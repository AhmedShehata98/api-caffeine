import { create } from "zustand";

import type { LlmChat } from "../../../lib/ipc/llm";
import type { StreamProblem } from "../../../lib/ipc/stream";
import type { PendingImage } from "../services/llm/image";

/** What one chat connection shows: the open chat and what is being written. */
export interface Conversation {
  chat: LlmChat | null;
  /** The newest chat kept on this device was looked for. */
  loaded: boolean;
  text: string;
  images: PendingImage[];
  /** The id of the answer being written. */
  answering: string | null;
  /** Why the last question failed, for the action beside it. */
  problem: StreamProblem | null;
  /**
   * Counts what the user did that allows asking the server for its models. Zero: nothing
   * yet, so opening a connection sends nothing.
   */
  askModels: number;
}

export const emptyConversation: Conversation = {
  chat: null,
  loaded: false,
  text: "",
  images: [],
  answering: null,
  problem: null,
  askModels: 0,
};

export const useLlmChats = create<{ byId: Record<string, Conversation> }>(() => ({ byId: {} }));

export const conversationOf = (id: string): Conversation => useLlmChats.getState().byId[id] ?? emptyConversation;

export function patchConversation(id: string, change: Partial<Conversation>): void {
  useLlmChats.setState((s) => ({ byId: { ...s.byId, [id]: { ...(s.byId[id] ?? emptyConversation), ...change } } }));
}

export const allowModels = (id: string): void => patchConversation(id, { askModels: conversationOf(id).askModels + 1 });

export const discardLlmChats = (): void => useLlmChats.setState({ byId: {} });
