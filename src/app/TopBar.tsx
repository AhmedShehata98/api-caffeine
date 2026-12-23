import { useNavigate } from "@tanstack/react-router";
import { EllipsisVertical, FileDown, RotateCcw, Settings, XSquare } from "lucide-react";
import { useEffect } from "react";
import { DropdownMenu } from "radix-ui";

import { EnvironmentDropdown } from "../modules/environments/environments";
import { OrganizationSwitcher } from "../modules/organization/organization";
import {
  RequestTabBar,
  requestPath,
  closeAllRequestTabs,
  loadRecoveredDrafts,
  restoreRecoveredDrafts,
  useRecoveredDrafts,
  useRequestTabs,
} from "../modules/requests/requests";
import { PresenceAvatars, ProjectSwitcher } from "../modules/project/project";
import { openImportDialog } from "../modules/import/import";
import { LayoutToggleButton } from "./LayoutToggleButton";
import { showFailure } from "../lib/ui/toast";
import { organizationPath } from "./screens/OrganizationScreen";

const item =
  "flex cursor-pointer items-center gap-3 rounded-tag px-3 py-2 text-sm outline-none data-[disabled]:cursor-default data-[disabled]:opacity-50 data-[highlighted]:bg-surface-high";

/** 44 px top bar with the open request tabs. */
export function TopBar() {
  const navigate = useNavigate();
  const hasTabs = useRequestTabs((s) => s.tabs.length > 0);
  const recovered = useRecoveredDrafts((s) => s.drafts.length);
  useEffect(() => {
    void loadRecoveredDrafts();
  }, []);
  return (
    <header className="flex h-11 shrink-0 items-center gap-1 border-b border-outline bg-surface-container pr-3 pl-1">
      <OrganizationSwitcher onOpenSettings={() => void navigate({ to: organizationPath })} />
      <ProjectSwitcher />
      <RequestTabBar />
      <EnvironmentDropdown />
      <PresenceAvatars />
      <LayoutToggleButton />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label="More options"
            className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-high"
          >
            <EllipsisVertical size={20} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="z-50 min-w-48 rounded-card border border-outline-variant bg-surface-high p-1 shadow-lg"
          >
            {recovered > 0 ? (
              <DropdownMenu.Item
                className={item}
                onSelect={() => {
                  void restoreRecoveredDrafts().then((result) => {
                    if (result.ok) void navigate({ to: requestPath });
                    else showFailure(result.failure);
                  });
                }}
              >
                <RotateCcw size={18} aria-hidden /> Restore {recovered} unsaved from this device
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Item className={item} onSelect={openImportDialog}>
              <FileDown size={18} aria-hidden /> Import…
            </DropdownMenu.Item>
            <DropdownMenu.Item
              disabled={!hasTabs}
              className={item}
              onSelect={() => void closeAllRequestTabs()}
            >
              <XSquare size={18} aria-hidden /> Close all tabs
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => void navigate({ to: "/settings" })}>
              <Settings size={18} aria-hidden /> Settings
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </header>
  );
}
