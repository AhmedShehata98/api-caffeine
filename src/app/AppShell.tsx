import { Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { DialogHost } from "../lib/ui/dialogs";
import { ToastHost } from "../lib/ui/toast";
import { TooltipProvider } from "../lib/ui/Tooltip";
import { OrganizationDialogHost } from "../modules/organization/organization";
import { LeaveDialogHost } from "../modules/pipelines/pipelines";
import { McpLabHost } from "../modules/mcp_lab/mcp_lab";
import { ImportDialogHost } from "../modules/import/import";
import { RequestDialogHost } from "../modules/requests/requests";
import { ProjectLiveHost, ProjectRoleBanner } from "../modules/project/project";
import { ProjectAccessGuard } from "./ProjectAccessGuard";
import { NavRail } from "./NavRail";
import { Sidebar } from "./sidebar/Sidebar";
import { WorkspaceLiveData } from "./WorkspaceLiveData";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";

/** Nav rail, top bar, page content and status bar. */
export function AppShell() {
  const filterRef = useRef<HTMLInputElement>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const showSidebar = pathname.startsWith("/collections") || pathname.startsWith("/request");

  // Ctrl+K focuses the sidebar filter, on the sections that show the sidebar.
  useEffect(() => {
    if (!showSidebar) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        filterRef.current?.focus();
        filterRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showSidebar]);

  return (
    <TooltipProvider>
      <div className="flex h-full">
        <NavRail />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <ProjectRoleBanner />
          <ProjectAccessGuard />
          <ProjectLiveHost />
          <WorkspaceLiveData />
          <McpLabHost />
          <div className="flex min-h-0 flex-1">
            {showSidebar ? <Sidebar filterRef={filterRef} /> : null}
            <main className="min-w-0 flex-1">
              <Outlet />
            </main>
          </div>
          <StatusBar />
        </div>
      </div>
      <ToastHost />
      <DialogHost />
      <RequestDialogHost />
      <ImportDialogHost />
      <LeaveDialogHost />
      <OrganizationDialogHost />
    </TooltipProvider>
  );
}
