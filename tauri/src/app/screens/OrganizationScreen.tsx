import { useNavigate } from "@tanstack/react-router";
import { Tabs } from "radix-ui";
import { useState, type ReactNode } from "react";

import { failureMessage } from "../../lib/query";
import { filledButtonClass } from "../../lib/ui/Dialog";
import { AuditLogPanel } from "../../modules/audit/audit";
import {
  isAdminRole,
  memberDisplayName,
  MembersPanel,
  OrganizationOverview,
  useCurrentOrganization,
  useOrganizationMembers,
} from "../../modules/organization/organization";
import { ProjectsPanel, useOrganizationProjects } from "../../modules/project/project";
import { TeamsPanel } from "../../modules/team/team";

export const organizationPath = "/organization";

const tabClass =
  "h-11 px-4 text-sm text-on-surface-variant outline-none data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary";

/** Organization settings: overview, members, teams, projects and (for admins) the audit log. */
export function OrganizationScreen() {
  const { membership, isPending, error, refetch } = useCurrentOrganization();
  const navigate = useNavigate();
  const orgId = membership?.organization.id;
  const projects = useOrganizationProjects(orgId).data ?? [];
  const members = useOrganizationMembers(orgId).data ?? [];

  if (error && !membership) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p>{failureMessage(error)}</p>
        <button type="button" className={filledButtonClass} onClick={refetch}>
          Retry
        </button>
      </div>
    );
  }
  if (isPending || !membership) return <p className="p-6 text-sm text-on-surface-variant">Loading…</p>;

  const org = membership.organization;
  const tabs: { id: string; label: string; content: ReactNode }[] = [
    { id: "overview", label: "Overview", content: <OrganizationOverview membership={membership} /> },
    { id: "members", label: "Members", content: <MembersPanel membership={membership} /> },
    { id: "teams", label: "Teams", content: <TeamsPanel membership={membership} /> },
    {
      id: "projects",
      label: "Projects",
      content: <ProjectsPanel membership={membership} onOpened={() => void navigate({ to: "/collections" })} />,
    },
  ];
  if (isAdminRole(membership.role) && org.type !== "personal") {
    tabs.push({
      id: "audit",
      label: "Audit log",
      content: (
        <AuditLogPanel
          organizationId={org.id}
          projects={Object.fromEntries(projects.map((p) => [p.id, p.name]))}
          members={Object.fromEntries(members.map((m) => [m.userId, memberDisplayName(m)]))}
        />
      ),
    });
  }
  // A new organization starts on its overview.
  return <OrganizationTabs key={org.id} orgName={org.name} tabs={tabs} />;
}

function OrganizationTabs({ orgName, tabs }: { orgName: string; tabs: { id: string; label: string; content: ReactNode }[] }) {
  const [tab, setTab] = useState("overview");
  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="flex h-full flex-col">
      <div className="px-6 pt-4">
        <p className="truncate text-xs text-on-surface-variant">{orgName} / Organization settings</p>
        <h1 className="truncate font-headline text-2xl">Organization settings</h1>
      </div>
      <Tabs.List className="flex border-b border-outline-variant px-4">
        {tabs.map((t) => (
          <Tabs.Trigger key={t.id} value={t.id} className={tabClass}>
            {t.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {tabs.map((t) => (
        <Tabs.Content key={t.id} value={t.id} className="min-h-0 flex-1 overflow-auto outline-none">
          {t.content}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
