import { useNavigate } from "@tanstack/react-router";
import { ArrowDownUp, Braces, Folder, Network, Send, type LucideIcon } from "lucide-react";

import { openImportDialog } from "../../modules/import/import";
import { useCollectionActions } from "../sidebar/hooks/useCollectionActions";
import { useRequestActions } from "../sidebar/hooks/useRequestActions";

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
  { icon: Send, badge: "HTTP", title: "New HTTP request", description: "Choose a method, enter a URL, and send a request." },
  { icon: Braces, badge: "GraphQL", title: "New GraphQL request", description: "Write a query and send it to a GraphQL endpoint." },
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
    "New HTTP request": () => requests.openNew(),
    "New GraphQL request": () => requests.openNew(undefined, "graphql"),
    "New collection": () => void collections.create(),
  };
  return (
    <div className="flex h-full overflow-y-auto p-6">
      <div className="m-auto flex w-full min-w-0 flex-col items-center">
        <h1 className="max-w-full truncate font-headline text-headline-l font-bold">Welcome to API Caffeine</h1>
        <p className="text-sm text-on-surface-variant">
          Create a request, organize your work, or connect to an MCP server.
        </p>
        <div className="mt-8 grid w-full max-w-[1088px] grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          {cards.map(({ icon: Icon, badge, title, description, to, action = actions[title] }) => (
            <button
              key={title}
              type="button"
              onClick={() => (action ? action() : to && void navigate({ to }))}
              className="state-layer flex min-h-44 flex-col gap-3 rounded-card border border-outline-variant bg-surface-high p-4 text-left"
            >
              <span className="flex w-full items-start justify-between">
                <span className="rounded-card-large bg-primary p-3 text-on-primary">
                  <Icon size={24} aria-hidden />
                </span>
                <span className="rounded-tag bg-surface-highest px-2 py-1 text-label-m">{badge}</span>
              </span>
              <span className="text-title-m">{title}</span>
              <span className="text-sm text-on-surface-variant">{description}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
