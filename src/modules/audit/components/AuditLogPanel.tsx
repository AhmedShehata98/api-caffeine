import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { failureMessage, unwrap } from "../../../lib/query";
import { outlinedButtonClass } from "../../../components/dialog/Dialog";
import { selectClass } from "../../../components/forms";
import { PersonAvatar } from "../../../components/PersonAvatar";
import { SectionCard } from "../../../components/SectionCard";
import { EmptyView, ErrorView, LoadingView } from "../../../components/StateView";
import { getAuditRepository } from "../services/instance";
import type { AuditEntry, AuditFilter } from "../services/models";
import { auditEntityTypes, changedFields, describeAudit, relativeTime } from "../services/text";

const pageSize = 50;

interface Props {
  organizationId: string;
  /** Project names by id, for the filter and the chips. */
  projects?: Record<string, string>;
  /** Member names by user id. */
  members?: Record<string, string>;
}

/** Who did what, newest first, 50 at a time. Visible to organization owners and admins. */
export function AuditLogPanel({ organizationId, projects = {}, members = {} }: Props) {
  const [projectId, setProjectId] = useState("");
  const [entityType, setEntityType] = useState("");

  const filter: AuditFilter = { organizationId, projectId: projectId || null, entityType: entityType || null };
  // Each page starts after the last entry of the one before it. A new filter starts a new list.
  const log = useInfiniteQuery({
    queryKey: ["audit", organizationId, projectId, entityType],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      unwrap(
        getAuditRepository().list(filter, { before: pageParam === null ? null : new Date(pageParam), limit: pageSize }),
      ),
    getNextPageParam: (last) => (last.length >= pageSize ? (last[last.length - 1]?.createdAt ?? null) : null),
  });
  const entries = log.data?.pages.flat() ?? [];
  const more = log.hasNextPage;
  const loading = log.isFetching;
  const failure = log.error;

  const projectOptions = Object.entries(projects);
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 px-6 py-4">
        <label className="text-sm">
          <span className="mr-2 text-on-surface-variant">Type</span>
          <select className={selectClass} value={entityType} onChange={(e) => setEntityType(e.target.value)}>
            <option value="">All types</option>
            {auditEntityTypes.map((t) => (
              <option key={t} value={t}>
                {t.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        {projectOptions.length > 0 ? (
          <label className="text-sm">
            <span className="mr-2 text-on-surface-variant">Project</span>
            <select className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">All projects</option>
              {projectOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <span className="text-xs text-on-surface-variant">Kept for 90 days</span>
      </div>
      <div
        role="region"
        aria-label="Audit log"
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto px-6 pb-6 focus-visible:-outline-offset-2"
      >
        {failure && entries.length === 0 ? (
          <ErrorView message={failureMessage(failure)} onRetry={() => void log.refetch()} />
        ) : entries.length === 0 ? (
          loading ? (
            <LoadingView label="Loading the audit log…" />
          ) : (
            <EmptyView message="No activity to show. The audit log is visible to organization owners and admins and keeps 90 days." />
          )
        ) : (
          <SectionCard title="Activity" count={entries.length}>
            <ul>
              {entries.map((entry) => (
                <EntryRow key={entry.id} entry={entry} projects={projects} members={members} />
              ))}
            </ul>
            {more ? (
              <div className="flex justify-center p-4">
                <button
                  type="button"
                  className={outlinedButtonClass}
                  disabled={loading}
                  onClick={() => void log.fetchNextPage()}
                >
                  {loading ? "Loading…" : "Load more"}
                </button>
              </div>
            ) : null}
          </SectionCard>
        )}
      </div>
    </div>
  );
}

function Chip({ children, mono = false }: { children: string; mono?: boolean }) {
  return (
    <span
      className={`rounded-tag bg-surface-highest px-2 py-0.5 text-xs text-on-surface-variant ${mono ? "font-mono" : ""}`}
    >
      {children}
    </span>
  );
}

function EntryRow({
  entry,
  projects,
  members,
}: {
  entry: AuditEntry;
  projects: Record<string, string>;
  members: Record<string, string>;
}) {
  const who = entry.actorId === null ? "Someone" : (members[entry.actorId] ?? "A former member");
  const project = entry.projectId === null ? null : (projects[entry.projectId] ?? null);
  const fields = changedFields(entry);
  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <PersonAvatar name={who} seed={entry.actorId ?? undefined} radius={16} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-title-s">
          {who} · {describeAudit(entry)}
        </div>
        {project || fields.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {project ? <Chip>{project}</Chip> : null}
            {fields.map((f) => (
              <Chip key={f} mono>
                {f}
              </Chip>
            ))}
          </div>
        ) : null}
      </div>
      <span className="shrink-0 text-xs text-on-surface-variant">{relativeTime(new Date(entry.createdAt))}</span>
    </li>
  );
}
