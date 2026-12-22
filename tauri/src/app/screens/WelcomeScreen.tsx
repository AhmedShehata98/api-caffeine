import { useNavigate } from "@tanstack/react-router";
import { ArrowDownUp, Folder, Network, Send, type LucideIcon } from "lucide-react";

import { openImportDialog } from "../../modules/import/import";
import { useCollectionActions } from "../sidebar/useCollectionActions";
import { useRequestActions } from "../sidebar/useRequestActions";

interface Card {
  icon: LucideIcon;
  badge: string;
  title: string;
  description: string;
  /** Route to open. */
  to?: "/mcp-lab";
  /** Runs instead of opening a route. */
  action?: () => void;
}

const cards: Card[] = [
  { icon: Send, badge: "HTTP", title: "New request", description: "Choose a method, enter a URL, and send a request." },
  { icon: Folder, badge: "Group", title: "New collection", description: "Group related requests in one place." },
  {
    icon: ArrowDownUp,
    badge: "Import",
    title: "cURL / Postman",
    description: "Paste a cURL command or import a Postman v2.1 collection.",
    action: openImportDialog,
  },
  {
    icon: Network,
    badge: "MCP",
    title: "MCP Lab",
    description: "Connect to MCP servers and explore tools, resources, and prompts.",
    to: "/mcp-lab",
  },
];

/** Shown when the project has no collections yet. */
export function WelcomeScreen() {
  const navigate = useNavigate();
  const requests = useRequestActions();
  const collections = useCollectionActions();
  const actions: Record<string, (() => void) | undefined> = {
    "New request": () => requests.openNew(),
    "New collection": () => void collections.create(),
  };
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto py-4">
      <div className="flex w-full min-w-0 flex-col items-center">
        <h1 className="truncate font-headline text-[32px] font-bold">Welcome to API Caffeine</h1>
        <p className="text-sm text-on-surface-variant">
          Create a request, organize your work, or connect to an MCP server.
        </p>
        <div className="mt-8 grid max-w-[1144px] grid-cols-[repeat(auto-fit,260px)] justify-center gap-4 px-4">
          {cards.map(({ icon: Icon, badge, title, description, to, action = actions[title] }) => (
            <button
              key={title}
              type="button"
              onClick={() => (action ? action() : to && void navigate({ to }))}
              className="flex min-h-44 flex-col gap-3 rounded-card border-[1.5px] border-outline bg-surface-highest p-4 text-left cursor-pointer hover:bg-surface-high"
            >
              <span className="flex w-full items-start justify-between">
                <span className="rounded-card-large bg-primary p-3 text-on-primary">
                  <Icon size={25} aria-hidden />
                </span>
                <span className="rounded-[9px] border border-outline bg-surface-high px-2.5 py-1 text-xs">{badge}</span>
              </span>
              <span className="text-base font-medium">{title}</span>
              <span className="text-sm text-on-surface-variant">{description}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
