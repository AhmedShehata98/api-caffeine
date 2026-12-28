import { useNavigate } from "@tanstack/react-router";
import { Tabs } from "radix-ui";
import { useState, type ReactNode } from "react";

import { failureMessage } from "../../lib/query";
import { ErrorView, LoadingView } from "../../components/StateView";
import { tabClass, tabListClass } from "../../components/tabs";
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

/** Organization settings: overview, members, teams, projects and (for admins) the audit log. */
export function OrganizationScreen() {
  const { membership, isPending, error, refetch } = useCurrentOrganization();
  const navigate = useNavigate();
  const orgId = membership?.organization.id;
  const projects = useOrganizationProjects(orgId).data ?? [];
  const members = useOrganizationMembers(orgId).data ?? [];

  if (error && !membership) {
    return (
      <div className="flex h-full items-center justify-center">
        <ErrorView message={failureMessage(error)} onRetry={refetch} />
      </div>
    );
  }
  if (isPending || !membership) {
    return (
      <div className="flex h-full items-center justify-center">
        <LoadingView label="Loading organization…" />
      </div>
    );
  }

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
        <h1 className="truncate font-headline text-headline-s">Organization settings</h1>
      </div>
      <Tabs.List aria-label="Organization settings" className={`${tabListClass} mt-2 px-2`}>
        {tabs.map((t) => (
          <Tabs.Trigger key={t.id} value={t.id} className={tabClass}>
            {t.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {tabs.map((t) => (
        <Tabs.Content key={t.id} value={t.id} className="min-h-0 flex-1 overflow-auto focus-visible:-outline-offset-2">
          {t.content}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
