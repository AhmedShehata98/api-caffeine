import { Braces, ChevronDown, ChevronRight, Copy, Folder, FolderPlus, Pencil, Plus, Search, Trash2, Upload, Workflow, Zap } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState, type Ref } from "react";

import { failureMessage } from "../../../lib/query";
import { menuContentClass, menuItemClass } from "../../../components/menu";
import { MenuRow, type MenuAction } from "../../../components/MenuRow";
import { filledButtonClass, smallTextButtonClass } from "../../../components/buttons";
import { controlClass } from "../../../components/forms";
import { IconButton } from "../../../components/IconButton";
import { EmptyView, ErrorView, LoadingView } from "../../../components/StateView";
import { useRouterState } from "@tanstack/react-router";
import { useCollections, type Collection } from "../../../modules/collections/collections";
import { openImportDialog } from "../../../modules/import/import";
import { useCanEdit, useCurrentProject } from "../../../modules/project/project";
import { MethodPill } from "../../../components/MethodPill";
import {
  isGraphql,
  pillLabel,
  requestPath,
  useRequestTabs,
  useSavedRequests,
  type SavedRequest,
} from "../../../modules/requests/requests";
import { useRequestActions } from "../hooks/useRequestActions";
import { filterSidebar, type SidebarGroup } from "../services/sidebarFilter";
import { useCollectionActions } from "../hooks/useCollectionActions";

export const sidebarWidth = 280;

/** Collections and their requests, with a filter (Ctrl+K). */
export function Sidebar({ filterRef }: { filterRef: Ref<HTMLInputElement> }) {
  const collections = useCollections();
  const requests = useSavedRequests().data;
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const filtering = filter.trim() !== "";

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <aside
      style={{ width: sidebarWidth }}
      className="flex shrink-0 flex-col border-r border-outline-variant bg-surface-container"
    >
      <Header count={collections.data?.length ?? 0} />
      <div className="px-3">
        <label className="relative block">
          <Search size={18} aria-hidden className="absolute top-2.5 left-3 text-on-surface-variant" />
          <input
            ref={filterRef}
            aria-label="Filter requests"
            placeholder="Filter requests"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className={`h-10 w-full pr-16 pl-10 ${controlClass}`}
          />
          <span aria-hidden className="absolute top-3 right-3 text-xs whitespace-nowrap text-on-surface-variant">
            Ctrl+K
          </span>
        </label>
      </div>
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {collections.isPending ? (
          <LoadingView label="Loading collections…" />
        ) : collections.isError ? (
          <ErrorView message={failureMessage(collections.error)} onRetry={() => void collections.refetch()} />
        ) : (
          <Tree
            groups={filterSidebar(collections.data, requests, filter)}
            filtering={filtering}
            hasCollections={collections.data.length > 0}
            expanded={expanded}
            onToggle={toggle}
          />
        )}
      </div>
      <div className="flex h-8 items-center border-t border-outline-variant px-3 text-xs whitespace-nowrap text-on-surface-variant">
        {requests.length} {requests.length === 1 ? "request" : "requests"}
      </div>
    </aside>
  );
}

function Header({ count }: { count: number }) {
  const actions = useCollectionActions();
  const canEdit = useCanEdit();
  const requestActions = useRequestActions();
  return (
    <div className="flex flex-col gap-2 px-3 pt-3 pb-2">
      <div className="flex items-center gap-2">
        <h2 className="flex min-w-0 flex-1 items-baseline gap-2 text-title-s">
          <span className="truncate">Collections</span>
          <span className="text-xs text-on-surface-variant">{count}</span>
        </h2>
        <button type="button" onClick={openImportDialog} className={smallTextButtonClass}>
          <Upload size={16} aria-hidden /> Import
        </button>
      </div>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button type="button" className={`${filledButtonClass} w-full`}>
            <Plus size={18} aria-hidden /> New
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={4} className={menuContentClass}>
            <DropdownMenu.Item className={menuItemClass} onSelect={() => requestActions.openNew()}>
              <Zap size={18} aria-hidden /> New HTTP request
            </DropdownMenu.Item>
            <DropdownMenu.Item className={menuItemClass} onSelect={() => requestActions.openNew(undefined, "graphql")}>
              <Braces size={18} aria-hidden /> New GraphQL request
            </DropdownMenu.Item>
            <DropdownMenu.Item
              disabled={!canEdit}
              className={menuItemClass}
              onSelect={() => void actions.create()}
            >
              <FolderPlus size={18} aria-hidden /> New collection
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}

function Tree({
  groups,
  filtering,
  hasCollections,
  expanded,
  onToggle,
}: {
  groups: SidebarGroup[];
  filtering: boolean;
  hasCollections: boolean;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  const actions = useCollectionActions();
  if (!hasCollections) {
    return (
      <EmptyView message="No collections yet">
        <button type="button" className={smallTextButtonClass} onClick={() => void actions.create()}>
          Create collection
        </button>
      </EmptyView>
    );
  }
  if (groups.length === 0) return <EmptyView message="No matches" />;
  return (
    <ul>
      {groups.map((group) => (
        <CollectionNode
          key={group.collection.id}
          group={group}
          expanded={filtering || expanded.has(group.collection.id)}
          onToggle={() => onToggle(group.collection.id)}
        />
      ))}
    </ul>
  );
}

function CollectionNode({
  group,
  expanded,
  onToggle,
}: {
  group: SidebarGroup;
  expanded: boolean;
  onToggle: () => void;
}) {
  const actions = useCollectionActions();
  const requestActions = useRequestActions();
  const { collection } = group;
  const current = useRouterState({ select: (s) => s.location.pathname === `/collections/${collection.id}` });
  const menu: MenuAction[] = [
    { label: "New HTTP request", icon: Plus, onSelect: () => requestActions.openNew(collection.id) },
    { label: "New GraphQL request", icon: Braces, onSelect: () => requestActions.openNew(collection.id, "graphql") },
    {
      label: "Create pipeline",
      icon: Workflow,
      onSelect: () => actions.createPipeline(collection),
    },
    { label: "Rename", icon: Pencil, onSelect: () => void actions.rename(collection) },
    { label: "Duplicate", icon: Copy, onSelect: () => void actions.duplicate(collection) },
    {
      label: "Delete",
      icon: Trash2,
      destructive: true,
      onSelect: () => void actions.remove(collection, group.requests.length),
    },
  ];
  return (
    <li>
      <MenuRow
        actions={menu}
        className={`state-layer h-9 pr-1 ${current ? "bg-primary-container text-on-primary-container" : ""}`}
        moreLabel={`More for ${collection.name}`}
      >
        <IconButton
          icon={expanded ? ChevronDown : ChevronRight}
          label={expanded ? `Collapse ${collection.name}` : `Expand ${collection.name}`}
          tooltip={null}
          size="dense"
          aria-expanded={expanded}
          onClick={onToggle}
          className="text-inherit"
        />
        <button
          type="button"
          onClick={() => {
            if (!expanded) onToggle();
            actions.open(collection);
          }}
          aria-current={current ? "page" : undefined}
          className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left text-sm focus-visible:-outline-offset-2"
        >
          <Folder size={18} aria-hidden className={`shrink-0 ${current ? "" : "text-primary"}`} />
          <span className="truncate">{collection.name}</span>
        </button>
      </MenuRow>
      {expanded ? (
        <ul>
          {group.requests.map((request) => (
            <RequestNode key={request.id} request={request} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function RequestNode({ request }: { request: SavedRequest }) {
  const actions = useRequestActions();
  // Marked only while its tab is on screen, not behind another page.
  const onRequests = useRouterState({ select: (s) => s.location.pathname.startsWith(requestPath) });
  const active = useRequestTabs((s) => s.tabs.find((t) => t.id === s.activeId)?.savedRequestId === request.id) && onRequests;
  const projectId = useCurrentProject().data?.id;
  const menu: MenuAction[] = [
    // Pipelines cannot run GraphQL requests yet.
    ...(isGraphql(request.draft)
      ? []
      : [
          {
            label: "Add to pipeline",
            icon: Workflow,
            disabled: projectId === undefined,
            onSelect: () => actions.addToPipeline(request),
          },
        ]),
    { label: "Rename", icon: Pencil, onSelect: () => void actions.rename(request) },
    { label: "Duplicate", icon: Copy, onSelect: () => void actions.duplicate(request) },
    { label: "Delete", icon: Trash2, destructive: true, onSelect: () => void actions.remove(request) },
  ];
  return (
    <li>
      <MenuRow
        actions={menu}
        className={`state-layer min-h-9 pr-1 pl-9 text-sm ${active ? "bg-primary-container text-on-primary-container" : ""}`}
        moreLabel={`More for ${request.name}`}
      >
        <button
          type="button"
          onClick={() => actions.open(request)}
          aria-current={active ? "page" : undefined}
          className="flex min-w-0 flex-1 items-center gap-2 self-stretch py-1 text-left focus-visible:-outline-offset-2"
        >
          <MethodPill method={pillLabel(request.draft)} />
          <span className="truncate">{request.name}</span>
        </button>
      </MenuRow>
    </li>
  );
}

export type { Collection };
