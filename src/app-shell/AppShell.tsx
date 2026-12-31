import { CatchBoundary, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, ViewTransition } from "react";

import { DialogHost } from "../components/dialog/DialogHost";
import { OrganizationDialogHost } from "../modules/organization/organization";
import { LeaveDialogHost } from "../modules/pipelines/pipelines";
import { McpLabHost } from "../modules/mcp_lab/mcp_lab";
import { StreamingHost } from "../modules/streaming/streaming";
import { streamingEnabled } from "../lib/features";
import { ImportDialogHost } from "../modules/import/import";
import { RequestDialogHost } from "../modules/requests/requests";
import { ProjectLiveHost, ProjectRoleBanner } from "../modules/project/project";
import { ProjectAccessGuard } from "./ProjectAccessGuard";
import { sectionOf } from "./navigationMotion";
import { NavRail } from "./nav-rail/components/NavRail";
import { Sidebar } from "./sidebar/components/Sidebar";
import { WorkspaceLiveData } from "./WorkspaceLiveData";
import { StatusBar } from "./status-bar/components/StatusBar";
import { TopBar } from "./top-bar/components/TopBar";
import { useShownPage } from "./useShownPage";

/** Classes styled in material.css, by the transition type that `useShownPage` adds. */
const pageMotion = {
  "nav-down": "page page-down",
  "nav-up": "page page-up",
  "nav-forward": "page page-forward",
  "nav-backward": "page page-backward",
  default: "none",
};

/** Nav rail, top bar, page content and status bar. */
export function AppShell() {
  const filterRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { routeId, pathname } = useShownPage();
  const showSidebar = sectionOf(pathname) === "collections";
  const Page =
    routeId === undefined
      ? undefined
      : router.routesById[routeId].options.component;

  // Ctrl+K focuses the sidebar filter, on the sections that show the sidebar.
  useEffect(() => {
    if (!showSidebar) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        filterRef.current?.focus();
        filterRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showSidebar]);

  return (
    <>
      <div className="flex h-full">
        <NavRail />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <ProjectRoleBanner />
          <ProjectAccessGuard />
          <ProjectLiveHost />
          <WorkspaceLiveData />
          <McpLabHost />
          {streamingEnabled ? <StreamingHost /> : null}
          <div className="flex min-h-0 flex-1 ">
            {showSidebar ? (
              <ViewTransition default="none" enter="page-side" exit="page-side">
                <Sidebar filterRef={filterRef} />
              </ViewTransition>
            ) : null}
            <ViewTransition
              key={routeId}
              default="none"
              enter={pageMotion}
              exit={pageMotion}
            >
              <main className="min-w-0 flex-1">
                <CatchBoundary getResetKey={() => pathname}>
                  {Page ? <Page /> : null}
                </CatchBoundary>
              </main>
            </ViewTransition>
          </div>
          <StatusBar />
        </div>
      </div>
      <DialogHost />
      <RequestDialogHost />
      <ImportDialogHost />
      <LeaveDialogHost />
      <OrganizationDialogHost />
    </>
  );
}
