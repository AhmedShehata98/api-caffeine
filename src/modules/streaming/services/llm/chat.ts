import { showFailure } from "../../../../components/toast/toast";
import {
  addChatImage,
  deleteChat,
  listChats,
  readChat,
  readChatImage,
  saveChat,
  type ChatPlace,
  type LlmAnswerInfo,
  type LlmChat,
  type LlmChatSummary,
  type LlmImage,
  type LlmMessage,
} from "../../../../lib/ipc/llm";
import type { StreamEvent } from "../../../../lib/ipc/stream";
import { queryClient, unwrap } from "../../../../lib/query";
import { getSessionStore } from "../../../auth/auth";
import { conversationOf, patchConversation } from "../../store/chats";
import { useStreamDrafts } from "../../store/drafts";
import { useStreamSessions } from "../../store/sessions";
import { closeSession, disconnect, openSession } from "../connect";
import { ensureStreamScope } from "../scope";
import { emptyAnswer, titleOf, turnsOf } from "./conversation";
import { chatUrl } from "./endpoint";
import { maxImages, prepareImage, toBase64, type PendingImage } from "./image";

/*
 * Lives here, not in a component, so an answer finishes and is kept while another screen
 * is open.
 */

export const chatsKey = (projectId: string, connectionId: string) => ["llmChats", projectId, connectionId] as const;

/** The connection's chats on this device, once Rust knows the project. */
async function placeOf(id: string): Promise<ChatPlace | null> {
  const open = useStreamDrafts.getState().open[id];
  if (!open) return null;
  await ensureStreamScope(getSessionStore().getState().session.user?.id ?? null, open.projectId);
  return { projectId: open.projectId, connectionId: id };
}

const changed = (place: ChatPlace) =>
  void queryClient.invalidateQueries({ queryKey: chatsKey(place.projectId, place.connectionId) });

export async function chatList(projectId: string, connectionId: string): Promise<LlmChatSummary[]> {
  await ensureStreamScope(getSessionStore().getState().session.user?.id ?? null, projectId);
  return unwrap(listChats({ projectId, connectionId }));
}

async function persist(id: string, chat: LlmChat): Promise<void> {
  const place = await placeOf(id);
  if (!place) return;
  const saved = useStreamDrafts.getState().open[id]?.saved != null;
  const result = await saveChat(place, saved, chat);
  if (!result.ok) showFailure(result.failure);
  changed(place);
}

/** Applies `change` to the answer being written; nothing when it is no longer. */
function writeAnswer(id: string, answerId: string, change: (message: LlmMessage) => LlmMessage): void {
  const { chat, answering } = conversationOf(id);
  if (!chat || answering !== answerId) return;
  const messages = chat.messages.map((m) => (m.id === answerId ? change(m) : m));
  patchConversation(id, { chat: { ...chat, messages, updatedAt: Date.now() } });
}

const noted = (message: LlmMessage, info: Partial<LlmAnswerInfo>): LlmMessage =>
  message.answer ? { ...message, answer: { ...message.answer, ...info } } : message;

function finish(id: string, answerId: string, started: number, info: Partial<LlmAnswerInfo>): void {
  if (conversationOf(id).answering !== answerId) return;
  writeAnswer(id, answerId, (m) => noted(m, { ...info, totalMs: Date.now() - started }));
  patchConversation(id, { answering: null });
  const { chat } = conversationOf(id);
  if (chat) void persist(id, chat);
}

function onEvent(id: string, answerId: string, started: number, event: StreamEvent): void {
  if (event.type === "answer") {
    writeAnswer(id, answerId, (m) => {
      const next = { ...m, text: m.text + event.text };
      return noted(next, {
        reasoning: (m.answer?.reasoning ?? "") + event.reasoning,
        usage: event.usage,
        stop: event.stop,
        error: event.error,
        ended: event.ended,
        firstTextMs: event.firstTextMs,
      });
    });
  } else if (event.type === "status") {
    const { status } = event;
    if (status.state === "closed") {
      finish(id, answerId, started, { stoppedByUser: status.by === "user" });
    } else if (status.state === "failed" || status.state === "lost") {
      patchConversation(id, { problem: status.problem });
      finish(id, answerId, started, { error: status.problem.message });
    }
  }
}

async function ask(id: string, chat: LlmChat): Promise<void> {
  const open = useStreamDrafts.getState().open[id];
  const options = open?.draft.llm;
  if (!open || !options) return;
  const answerId = crypto.randomUUID();
  const answer: LlmMessage = { id: answerId, role: "assistant", text: "", images: [], answer: emptyAnswer(options) };
  patchConversation(id, {
    chat: { ...chat, messages: [...chat.messages, answer] },
    answering: answerId,
    problem: null,
  });
  // The question is kept before anything can go wrong with the answer.
  await persist(id, chat);
  if (conversationOf(id).answering !== answerId) return;

  const started = Date.now();
  const { request } = open.draft;
  const kind = {
    type: "llm" as const,
    request: { ...request, url: chatUrl(request.url, options.api, options.model) },
    options,
    chatId: chat.id,
    messages: turnsOf(chat.messages),
  };
  const failure = await openSession(id, open, kind, (event) => onEvent(id, answerId, started, event));
  if (failure) finish(id, answerId, started, { error: failure.message });
}

/** Adds chosen, pasted or dropped files to the question being written. */
export async function attach(id: string, files: File[]): Promise<void> {
  for (const file of files) {
    if (conversationOf(id).images.length >= maxImages) {
      showFailure({ kind: "validation", message: `A message can have ${maxImages} images.` });
      return;
    }
    try {
      const image = await prepareImage(file);
      patchConversation(id, { images: [...conversationOf(id).images, image] });
    } catch (error) {
      showFailure({ kind: "validation", message: error instanceof Error ? error.message : "The image could not be read." });
    }
  }
}

export const detach = (id: string, key: string): void =>
  patchConversation(id, { images: conversationOf(id).images.filter((i) => i.key !== key) });

/** Stores the images of a question, or says why it could not. */
async function storeImages(id: string, chatId: string, images: PendingImage[]): Promise<LlmImage[] | null> {
  const place = await placeOf(id);
  if (!place) return null;
  const saved = useStreamDrafts.getState().open[id]?.saved != null;
  const stored: LlmImage[] = [];
  for (const { name, data, resized } of images) {
    const result = await addChatImage(place, { saved, chatId, name, data, resized });
    if (!result.ok) {
      showFailure(result.failure);
      return null;
    }
    stored.push(result.value);
  }
  return stored;
}

/** Sends what is written. Does nothing without a model, or while an answer is coming. */
export async function send(id: string): Promise<void> {
  const open = useStreamDrafts.getState().open[id];
  const { text, images, chat, answering } = conversationOf(id);
  if (!open?.draft.llm?.model.trim() || answering !== null) return;
  if (text.trim() === "" && images.length === 0) return;
  const now = Date.now();
  const chatId = chat?.id ?? crypto.randomUUID();
  patchConversation(id, { text: "", images: [], loaded: true });
  const stored = images.length === 0 ? [] : await storeImages(id, chatId, images);
  if (stored === null) {
    patchConversation(id, { text, images });
    return;
  }
  const question: LlmMessage = { id: crypto.randomUUID(), role: "user", text, images: stored };
  const next: LlmChat = chat
    ? { ...chat, updatedAt: now, messages: [...chat.messages, question] }
    : { v: 1, id: chatId, title: titleOf(text), createdAt: now, updatedAt: now, messages: [question] };
  patchConversation(id, { chat: next });
  await ask(id, next);
}

export async function stop(id: string): Promise<void> {
  const { answering } = conversationOf(id);
  if (answering === null) return;
  const session = useStreamSessions.getState().sessions[id];
  if (session && session.number !== null) {
    await disconnect(id);
    return;
  }
  // Not started yet: nothing in Rust will say that it ended.
  closeSession(id);
  finish(id, answering, Date.now(), { stoppedByUser: true });
}

/** Asks the last question again. */
export async function retry(id: string): Promise<void> {
  const { chat, answering } = conversationOf(id);
  if (!chat || answering !== null) return;
  const last = chat.messages.findLastIndex((m) => m.role === "user");
  if (last >= 0) await ask(id, { ...chat, messages: chat.messages.slice(0, last + 1) });
}

/** Takes the last question back to be changed. It is kept until the next is sent. */
export async function editLast(id: string): Promise<void> {
  const { chat, answering } = conversationOf(id);
  if (!chat || answering !== null) return;
  const last = chat.messages.findLastIndex((m) => m.role === "user");
  const question = chat.messages[last];
  if (!question) return;
  const place = await placeOf(id);
  // Read back, so that they stay whatever happens to the chat before it is sent again.
  const images: PendingImage[] = [];
  for (const image of place ? question.images : []) {
    const read = await readChatImage(place!, chat.id, image);
    if (!read.ok) showFailure(read.failure);
    else {
      const { name, mediaType, size, resized } = image;
      images.push({ key: image.id, name, mediaType, size, resized, data: toBase64(read.value) });
    }
  }
  patchConversation(id, {
    chat: { ...chat, messages: chat.messages.slice(0, last) },
    text: question.text,
    images,
    problem: null,
  });
}

export async function newChat(id: string): Promise<void> {
  await stop(id);
  closeSession(id);
  patchConversation(id, { chat: null, loaded: true, text: "", images: [], problem: null });
}

export async function openChat(id: string, chatId: string): Promise<void> {
  const place = await placeOf(id);
  if (!place || conversationOf(id).chat?.id === chatId) return;
  await stop(id);
  const result = await readChat(place, chatId);
  if (!result.ok) {
    showFailure(result.failure);
    return;
  }
  // The traffic shown was of another chat's answer.
  closeSession(id);
  patchConversation(id, { chat: result.value, loaded: true, text: "", images: [], problem: null });
}

/** The newest chat of a connection that is opened for the first time. */
export async function loadLatest(id: string): Promise<void> {
  if (conversationOf(id).loaded) return;
  patchConversation(id, { loaded: true });
  const place = await placeOf(id);
  if (!place) return;
  const list = await listChats(place);
  const newest = list.ok ? list.value[0] : undefined;
  if (!newest) return;
  const result = await readChat(place, newest.id);
  if (result.ok && conversationOf(id).chat === null) patchConversation(id, { chat: result.value });
}

export async function renameChat(id: string, chatId: string, title: string): Promise<void> {
  const place = await placeOf(id);
  if (!place) return;
  const open = conversationOf(id).chat;
  if (open?.id === chatId) {
    const chat = { ...open, title };
    patchConversation(id, { chat });
    await persist(id, chat);
    return;
  }
  const read = await readChat(place, chatId);
  if (read.ok) await persist(id, { ...read.value, title });
  else showFailure(read.failure);
}

export async function removeChat(id: string, chatId: string): Promise<void> {
  const place = await placeOf(id);
  if (!place) return;
  if (conversationOf(id).chat?.id === chatId) await newChat(id);
  const result = await deleteChat(place, chatId);
  if (!result.ok) showFailure(result.failure);
  changed(place);
}
