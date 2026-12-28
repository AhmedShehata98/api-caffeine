import { useNavigate } from "@tanstack/react-router";
import {
  EllipsisVertical,
  FileDown,
  RotateCcw,
  Settings,
  XSquare,
} from "lucide-react";
import { useEffect } from "react";
import { DropdownMenu } from "radix-ui";

import { EnvironmentDropdown } from "../../../modules/environments/environments";
import { OrganizationSwitcher } from "../../../modules/organization/organization";
import {
  RequestTabBar,
  requestPath,
  closeAllRequestTabs,
  loadRecoveredDrafts,
  restoreRecoveredDrafts,
  useRecoveredDrafts,
  useRequestTabs,
} from "../../../modules/requests/requests";
import { PresenceAvatars, ProjectSwitcher } from "../../../modules/project/project";
import { openImportDialog } from "../../../modules/import/import";
import { LayoutToggleButton } from "../../LayoutToggleButton";
import { IconButton } from "../../../components/IconButton";
import { menuContentClass, menuItemClass } from "../../../components/menu";
import { showFailure } from "../../../components/toast/toast";
import { organizationPath } from "../../screens/OrganizationScreen";

/** 44 px top bar with the open request tabs. */
export function TopBar() {
  const navigate = useNavigate();
  const hasTabs = useRequestTabs((s) => s.tabs.length > 0);
  const recovered = useRecoveredDrafts((s) => s.drafts.length);
  useEffect(() => {
    void loadRecoveredDrafts();
  }, []);
  return (
    <header className="flex h-14 max-h-14 shrink-0 items-center gap-1 border-b border-outline-variant bg-surface-container px-4">
      <OrganizationSwitcher
        onOpenSettings={() => void navigate({ to: organizationPath })}
      />
      <ProjectSwitcher />
      <RequestTabBar />
      <EnvironmentDropdown />
      <PresenceAvatars />
      <LayoutToggleButton />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <IconButton
            icon={EllipsisVertical}
            label="More options"
            size="dense"
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className={menuContentClass}
          >
            {recovered > 0 ? (
              <DropdownMenu.Item
                className={menuItemClass}
                onSelect={() => {
                  void restoreRecoveredDrafts().then((result) => {
                    if (result.ok) void navigate({ to: requestPath });
                    else showFailure(result.failure);
                  });
                }}
              >
                <RotateCcw size={18} aria-hidden /> Restore {recovered} unsaved
                from this device
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Item
              className={menuItemClass}
              onSelect={openImportDialog}
            >
              <FileDown size={18} aria-hidden /> Import…
            </DropdownMenu.Item>
            <DropdownMenu.Item
              disabled={!hasTabs}
              className={menuItemClass}
              onSelect={() => void closeAllRequestTabs()}
            >
              <XSquare size={18} aria-hidden /> Close all tabs
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className={menuItemClass}
              onSelect={() => void navigate({ to: "/settings" })}
            >
              <Settings size={18} aria-hidden /> Settings
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </header>
  );
}
