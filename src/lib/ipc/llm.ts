import { invoke } from "@tauri-apps/api/core";

import type { LlmChat, LlmChatSummary, LlmImage, LlmModelList } from "./bindings/llm";
import type { StreamTarget } from "./bindings/stream";
import { fail, ok, toFailure, type Result } from "./result";
import { call, type StreamVariables } from "./stream";

export type {
  LlmAnswerInfo,
  LlmApi,
  LlmChat,
  LlmChatSummary,
  LlmImage,
  LlmMessage,
  LlmModel,
  LlmModelList,
  LlmOptions,
  LlmRole,
  LlmStop,
  LlmTurn,
} from "./bindings/llm";

/** Asks the server of a chat connection for its models. */
export const listModels = (target: StreamTarget, variables: StreamVariables): Promise<Result<LlmModelList>> =>
  call("stream_llm_models", { target, ...variables });

/** Whose chats: one connection of the open project. */
export interface ChatPlace {
  projectId: string;
  connectionId: string;
}

export const listChats = (place: ChatPlace): Promise<Result<LlmChatSummary[]>> =>
  call("stream_chats_list", { ...place });

export const readChat = (place: ChatPlace, chatId: string): Promise<Result<LlmChat>> =>
  call("stream_chat_read", { ...place, chatId });

/** `saved`: the connection is, so its chat outlives the run. */
export const saveChat = (place: ChatPlace, saved: boolean, chat: LlmChat): Promise<Result<void>> =>
  call("stream_chat_save", { ...place, saved, chat });

export const deleteChat = (place: ChatPlace, chatId: string): Promise<Result<void>> =>
  call("stream_chat_delete", { ...place, chatId });

export interface NewImage {
  saved: boolean;
  chatId: string;
  name: string;
  /** Base64. */
  data: string;
  resized: boolean;
}

export const addChatImage = (place: ChatPlace, image: NewImage): Promise<Result<LlmImage>> =>
  call("stream_chat_add_image", { ...place, ...image });

export async function readChatImage(place: ChatPlace, chatId: string, image: LlmImage): Promise<Result<ArrayBuffer>> {
  try {
    return ok(await invoke<ArrayBuffer>("stream_chat_image", { ...place, chatId, image }));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** The connection was saved: its chats now stay. */
export const keepChats = (place: ChatPlace): Promise<Result<void>> => call("stream_chats_keep", { ...place });

/** Every chat of one connection. */
export const deleteChats = (place: ChatPlace): Promise<Result<void>> => call("stream_chats_delete", { ...place });

/** Every chat of the signed-in account on this device. */
export const clearChats = (projectId: string): Promise<Result<void>> => call("stream_chats_clear", { projectId });
