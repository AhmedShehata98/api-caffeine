import { useQuery } from "@tanstack/react-query";
import { MessageSquarePlus, Pencil, Trash2 } from "lucide-react";

import { smallTextButtonClass } from "../../../../components/buttons";
import { askConfirm, askName } from "../../../../components/dialog/dialogs";
import { IconButton } from "../../../../components/IconButton";
import { ErrorView, LoadingView } from "../../../../components/StateView";
import type { LlmChatSummary } from "../../../../lib/ipc/llm";
import { failureMessage } from "../../../../lib/query";
import { chatList, chatsKey, newChat, openChat, removeChat, renameChat } from "../../services/llm/chat";
import { Sheet } from "../setup/Sheet";
import { segmentedListClass, smallTonalButtonClass } from "../styles";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

interface Props {
  connectionId: string;
  projectId: string;
  /** The chat on screen. */
  currentId: string | null;
  /** An unsaved connection's chats end with the run. */
  saved: boolean;
  onPick: () => void;
}

async function rename(connectionId: string, chat: LlmChatSummary) {
  const title = await askName({ title: "Rename chat", confirmLabel: "Rename", initialValue: chat.title });
  if (title !== null && title.trim() !== "") await renameChat(connectionId, chat.id, title.trim());
}

async function remove(connectionId: string, chat: LlmChatSummary) {
  const confirmed = await askConfirm({
    title: "Delete chat",
    message: `Delete "${chat.title}" from this device?`,
    confirmLabel: "Delete",
    destructive: true,
  });
  if (confirmed) await removeChat(connectionId, chat.id);
}

export function ChatList({ connectionId, projectId, currentId, saved, onPick }: Props) {
  const query = useQuery({
    queryKey: chatsKey(projectId, connectionId),
    queryFn: () => chatList(projectId, connectionId),
  });
  const chats = query.data ?? [];

  return (
    <Sheet title="Chats">
      <div className="flex flex-col gap-3 px-3 pb-3">
        <button
          type="button"
          className={`${smallTonalButtonClass} self-start`}
          onClick={() => {
            void newChat(connectionId);
            onPick();
          }}
        >
          <MessageSquarePlus size={16} aria-hidden /> New chat
        </button>
        {query.isPending ? <LoadingView label="Loading chats…" /> : null}
        {query.isError ? <ErrorView message={failureMessage(query.error)} onRetry={() => void query.refetch()} /> : null}
        {query.isSuccess && chats.length === 0 ? <p className="text-sm text-on-surface-variant">No chats yet.</p> : null}
        <ul className={segmentedListClass}>
          {chats.map((chat) => (
            <li key={chat.id} className="flex">
              <div className={`flex w-full items-center gap-1 pr-1 ${chat.id === currentId ? "bg-secondary-container! text-on-secondary-container" : ""}`}>
                <button
                  type="button"
                  aria-current={chat.id === currentId ? "true" : undefined}
                  className={`${smallTextButtonClass} h-auto! min-w-0 flex-1 flex-col items-start! gap-0! rounded-lg! py-2 text-inherit!`}
                  onClick={() => {
                    void openChat(connectionId, chat.id);
                    onPick();
                  }}
                >
                  <span className="max-w-full truncate text-sm font-semibold">{chat.title}</span>
                  <span className="text-xs font-normal">{when.format(chat.updatedAt)}</span>
                </button>
                <IconButton icon={Pencil} label={`Rename ${chat.title}`} tooltip="Rename" size="dense" onClick={() => void rename(connectionId, chat)} />
                <IconButton icon={Trash2} label={`Delete ${chat.title}`} tooltip="Delete" size="dense" onClick={() => void remove(connectionId, chat)} />
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-on-surface-variant">
          Chats are kept on this device and are not encrypted.
          {saved ? "" : " Save the connection to keep them after the app closes."}
        </p>
      </div>
    </Sheet>
  );
}
