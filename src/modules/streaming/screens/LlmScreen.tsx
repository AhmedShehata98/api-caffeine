import { useNavigate, useParams } from "@tanstack/react-router";
import { History, MessageSquarePlus, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { IconButton } from "../../../components/IconButton";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { failureMessage } from "../../../lib/query";
import { useCurrentProject } from "../../project/project";
import { ConnectionBar } from "../components/connection-bar/ConnectionBar";
import { ConnectionSwitcher } from "../components/connection-bar/ConnectionSwitcher";
import { ConnectedButtonGroup } from "../components/ConnectedButtonGroup";
import { ChatList } from "../components/llm/ChatList";
import { Composer } from "../components/llm/Composer";
import { EmptyChat } from "../components/llm/EmptyChat";
import { LlmSetup } from "../components/llm/LlmSetup";
import { Messages } from "../components/llm/Messages";
import { ModelPicker } from "../components/llm/ModelPicker";
import { ProtocolTabs } from "../components/ProtocolTabs";
import { StatusMark } from "../components/StatusMark";
import { paneClass } from "../components/styles";
import { TrafficView, type TrafficTab } from "../components/traffic/TrafficView";
import { llmProvider } from "../constants/llmProviders";
import { connectionPath } from "../constants/paths";
import { useConnection } from "../hooks/useConnection";
import { useNarrow } from "../hooks/useNarrow";
import { exportSession } from "../services/exportSession";
import { chatUrl } from "../services/llm/endpoint";
import { attach, detach, editLast, loadLatest, newChat, retry, send, stop } from "../services/llm/chat";
import type { AnswerAction } from "../services/llm/answerNote";
import { saveConnection } from "../services/saveFlow";
import { emptyConversation, patchConversation, useLlmChats } from "../store/chats";
import { useStreamDrafts } from "../store/drafts";
import { useStreamSessions } from "../store/sessions";
import { pullRows } from "../store/traffic";

type Side = "setup" | "traffic" | "chats";

/** A chat with a model, and beside it its setup, the raw traffic or the other chats. */
export function LlmScreen() {
  const { connectionId: routeId } = useParams({ strict: false });
  // The router drops the params before this screen has left, so the last id is held.
  const [id, setId] = useState(routeId ?? "");
  if (routeId !== undefined && routeId !== id) setId(routeId);

  const { open, query, unsaved, saveBlocked, home } = useConnection(id, "llm", routeId !== undefined);
  const navigate = useNavigate();
  const projectId = useCurrentProject().data?.id;
  const session = useStreamSessions((s) => s.sessions[id]);
  const conversation = useLlmChats((s) => s.byId[id]) ?? emptyConversation;
  const { chat, text, images, answering, problem } = conversation;
  const { ref, narrow } = useNarrow();
  const [side, setSide] = useState<Side>("setup");
  /** Which side a narrow window shows. */
  const [pane, setPane] = useState<"chat" | "side">("chat");
  const [tab, setTab] = useState<TrafficTab>("flow");
  const [selection, setSelection] = useState<{ session: number; sequence: number } | null>(null);
  const [revealKey, setRevealKey] = useState(0);
  const [revealAnswer, setRevealAnswer] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);

  const ready = open !== undefined;
  useEffect(() => {
    if (ready) void loadLatest(id);
  }, [ready, id]);

  const number = session?.number ?? null;
  const head = session?.head ?? 0;
  useEffect(() => {
    if (number !== null) void pullRows(id, number);
  }, [id, number, head]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A list or dialog that is open takes its own Escape.
      if (event.key === "Escape" && !event.defaultPrevented) void stop(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id]);

  if (!open || !open.draft.llm) {
    if (query.isError) return <ErrorView message={failureMessage(query.error)} onRetry={() => void query.refetch()} />;
    return <LoadingView label="Opening the connection…" />;
  }

  const { llm } = open.draft;
  const provider = llmProvider(llm.provider);
  const edit = (change: Parameters<ReturnType<typeof useStreamDrafts.getState>["edit"]>[1]) =>
    useStreamDrafts.getState().edit(id, change);
  const show = (next: Side) => {
    setSide(next);
    setPane("side");
  };
  const act = (action: AnswerAction) => {
    if (action === "retry") return void retry(id);
    show("setup");
    if (action === "key") setRevealKey((n) => n + 1);
    if (action === "answerSettings") setRevealAnswer((n) => n + 1);
  };
  const blocked =
    open.draft.request.url.trim() === "" ? "Enter the base URL in Set up" : llm.model.trim() === "" ? "Choose a model first" : null;

  const sessionNumber = session?.number ?? 0;
  const selected = selection?.session === sessionNumber ? selection.sequence : null;
  const messages = chat?.messages ?? [];
  const failed = messages.at(-1)?.answer?.error != null;
  const state = answering !== null ? "Answering" : failed ? "Failed" : "Ready";

  const sideView =
    side === "chats" && projectId !== undefined ? (
      <ChatList
        connectionId={id}
        projectId={projectId}
        currentId={chat?.id ?? null}
        saved={open.saved !== null}
        onPick={() => setPane("chat")}
      />
    ) : side === "traffic" ? (
      session && session.number !== null ? (
        <TrafficView
          key={`${id}/${sessionNumber}`}
          connectionId={id}
          session={sessionNumber}
          head={session.head}
          moment={null}
          request={`POST ${chatUrl(session.applied.request.url, llm.api, llm.model)}`}
          noun="chunks"
          tab={tab}
          onTab={setTab}
          selected={selected}
          onSelect={(sequence) => setSelection(sequence === null ? null : { session: sessionNumber, sequence })}
          checks={[]}
          webSocket={false}
        />
      ) : (
        <p className="p-5 text-sm text-on-surface-variant">The request and every event of the next answer show here.</p>
      )
    ) : (
      <LlmSetup key={id} open={open} saveBlocked={saveBlocked} onChange={edit} revealKey={revealKey} revealAnswer={revealAnswer} />
    );

  const showMain = !narrow || pane === "chat";
  const showSide = !narrow || pane === "side";

  return (
    <div ref={ref} className="@container flex h-full min-h-0 flex-col bg-stream-page">
      <ProtocolTabs current="llm" />
      <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pt-1 pb-2">
        <ConnectionBar
          draft={open.draft}
          unsaved={unsaved}
          saveBlocked={saveBlocked}
          onChange={edit}
          onSave={() => void saveConnection(id)}
          onBack={home}
          onExport={
            session && session.number !== null && session.head > 0
              ? () => void exportSession(id, sessionNumber, open.draft.name)
              : null
          }
          switcher={<ConnectionSwitcher name={open.draft.name} currentId={id} connections={query.data ?? []} onSelect={(connectionId) => {
                const protocol = query.data?.find((c) => c.id === connectionId)?.protocol ?? "llm";
                void navigate({ to: connectionPath, params: { protocol, connectionId } });
              }} />}
          status={
            <p className="flex min-w-0 items-center gap-1.5 px-2 text-xs font-semibold whitespace-nowrap">
              <StatusMark state={answering !== null ? "live" : failed ? "failed" : "idle"} />
              <span className="shrink-0">{state}</span>
              <span className="truncate font-normal text-on-surface-variant">{provider.name}</span>
            </p>
          }
          setup={
            <>
              <IconButton
                icon={MessageSquarePlus}
                label="New chat"
                disabled={messages.length === 0}
                onClick={() => {
                  void newChat(id);
                  setPane("chat");
                  input.current?.focus();
                }}
              />
              <IconButton icon={History} label="Chats" onClick={() => show("chats")} />
              <IconButton icon={SlidersHorizontal} label="Set up" onClick={() => show("setup")} />
            </>
          }
          actions={null}
        >
          <div className="flex min-w-0 max-w-120 flex-1">
            <ModelPicker
              open={open}
              onKey={() => {
                show("setup");
                setRevealKey((n) => n + 1);
              }}
            />
          </div>
        </ConnectionBar>
        {narrow ? (
          <div className="flex shrink-0 justify-center">
            <ConnectedButtonGroup
              label="Pane"
              value={pane}
              options={[
                { value: "chat", label: "Chat" },
                { value: "side", label: side === "setup" ? "Set up" : side === "traffic" ? "Traffic" : "Chats" },
              ]}
              onChange={setPane}
            />
          </div>
        ) : null}
        {/* Only changes of state are read out, never the answer as it grows. */}
        <p role="status" className="sr-only">
          {answering !== null ? "Answering" : messages.at(-1)?.role === "assistant" ? (failed ? "The answer failed" : "Answer complete") : ""}
        </p>
        <Group orientation="horizontal" className="min-h-0 flex-1">
          {showMain ? (
            <Panel id="chat" minSize={320}>
              <div
                className={`${paneClass} flex h-full min-h-0 flex-col overflow-hidden`}
                onDragOver={(event) => event.dataTransfer.types.includes("Files") && event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  void attach(id, [...event.dataTransfer.files]);
                }}
              >
                <div className="min-h-0 flex-1">
                  {messages.length === 0 ? (
                    <div className="h-full overflow-y-auto">
                      <EmptyChat
                        onPick={(prompt) => {
                          patchConversation(id, { text: prompt });
                          input.current?.focus();
                        }}
                      />
                    </div>
                  ) : (
                    <Messages
                      key={chat?.id}
                      connectionId={id}
                      chatId={chat?.id ?? ""}
                      messages={messages}
                      answering={answering}
                      problem={problem}
                      local={provider.group === "local" ? provider.name : null}
                      onRetry={() => void retry(id)}
                      onEdit={() => void editLast(id).then(() => input.current?.focus())}
                      onAction={act}
                    />
                  )}
                </div>
                <Composer
                  ref={input}
                  text={text}
                  images={images}
                  onAttach={(files) => void attach(id, files)}
                  onDetach={(key) => detach(id, key)}
                  answering={answering !== null}
                  blocked={blocked}
                  onText={(next) => patchConversation(id, { text: next })}
                  onSend={() => void send(id)}
                  onStop={() => void stop(id)}
                />
              </div>
            </Panel>
          ) : null}
          {showMain && showSide ? (
            <Separator aria-label="Resize panes" className="group flex w-3 shrink-0 items-center justify-center outline-none!">
              <span className="h-10 w-1 rounded-full bg-input-border transition-[height,background-color] group-hover:h-16 group-hover:bg-primary group-focus-visible:h-16 group-focus-visible:bg-primary group-data-[separator=active]:bg-primary" />
            </Separator>
          ) : null}
          {showSide ? (
            <Panel
              id="side"
              defaultSize={narrow ? "100%" : 380}
              minSize={320}
              {...(narrow ? {} : { maxSize: 640, groupResizeBehavior: "preserve-pixel-size" as const })}
            >
              <div className={`${paneClass} flex h-full min-h-0 flex-col overflow-hidden`}>
                <div className="flex shrink-0 px-3 pt-3 pb-1">
                  <ConnectedButtonGroup
                    label="Side pane"
                    fill
                    value={side}
                    options={[
                      { value: "setup", label: "Set up" },
                      { value: "traffic", label: "Traffic" },
                      { value: "chats", label: "Chats" },
                    ]}
                    onChange={setSide}
                  />
                </div>
                <div className="min-h-0 flex-1">{sideView}</div>
              </div>
            </Panel>
          ) : null}
        </Group>
      </div>
    </div>
  );
}
