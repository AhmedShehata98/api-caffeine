import { Link, useRouterState } from "@tanstack/react-router";
import {
  Folder,
  Layers,
  Moon,
  Network,
  Route,
  Settings,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import logo from "../assets/logo_256.png";
import { showFailure } from "../components/toast/toast";
import { IconButton } from "../components/IconButton";
import { UserAvatar } from "../modules/auth/auth";
import { requestPath } from "../modules/requests/requests";
import { useSettingsStore } from "../modules/settings/settings";
import { UpdateIndicator } from "../modules/updates/updates";
import { confirmLeavingSession } from "./unsavedWork";

interface Destination {
  label: string;
  icon: LucideIcon;
  to:
    | "/collections"
    | "/environments"
    | "/pipelines"
    | "/mcp-lab"
    | "/settings";
}

export const destinations: Destination[] = [
  { label: "Collections", icon: Folder, to: "/collections" },
  { label: "Environments", icon: Layers, to: "/environments" },
  { label: "Pipelines", icon: Route, to: "/pipelines" },
  { label: "MCP Lab", icon: Network, to: "/mcp-lab" },
  { label: "Settings", icon: Settings, to: "/settings" },
];

async function toggleTheme() {
  const result = await useSettingsStore.getState().toggleTheme();
  if (!result.ok) showFailure(result.failure);
}

const itemHeight = 64;
const pillHeight = 32;
/** Space above the pill in an item: pill, 4px gap and a 16px label, centred. */
const pillInset = (itemHeight - pillHeight - 4 - 16) / 2;

/**
 * The pill behind the selected icon. It travels between items on springs, and stretches on the way because
 * the edge in front runs on the faster one. Hidden while no section is selected.
 */
function RailIndicator({ index }: { index: number }) {
  const [at, setAt] = useState({ index, down: true });
  if (index >= 0 && index !== at.index)
    setAt({ index, down: index > at.index });
  const top = Math.max(at.index, 0) * itemHeight + pillInset;
  const bottom = destinations.length * itemHeight - top - pillHeight;
  const front = "400ms var(--ease-spring-fast)";
  const back = "400ms var(--ease-spring) 40ms";
  return (
    <span
      aria-hidden
      className={`absolute left-1/2 w-14 -translate-x-1/2 rounded-full bg-primary-container ${index < 0 ? "scale-x-0 opacity-0" : ""}`}
      style={{
        top,
        bottom,
        transition: `top ${at.down ? back : front}, bottom ${at.down ? front : back}, scale ${front}, opacity 150ms`,
      }}
    />
  );
}

/**
 * Compact navigation rail: logo, section items, theme toggle at the bottom.
 * `disabled` (no connection) greys out every section and hides the app update and the user avatar.
 */
export function NavRail({ disabled = false }: { disabled?: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const dark = useSettingsStore((s) => s.settings.themeMode === "dark");
  // An open request belongs to its collection.
  const selectedIndex = disabled
    ? -1
    : destinations.findIndex(
        ({ to }) =>
          pathname.startsWith(to) ||
          (to === "/collections" && pathname.startsWith(requestPath)),
      );

  return (
    <nav
      aria-label="Sections"
      className="flex w-24 shrink-0 flex-col items-stretch border-r border-outline-variant bg-surface-container py-3 max-[1099px]:w-[88px]"
    >
      <div className="flex h-14 max-h-14 w-full -mt-3 border-b border-outline-variant shrink-0 items-center justify-center">
        <img
          src={logo}
          alt="API Caffeine"
          width={40}
          height={40}
          className="mx-auto"
        />
      </div>
      <div className="relative mt-4 flex flex-col">
        <RailIndicator index={selectedIndex} />
        {destinations.map(({ label, icon: Icon, to }, index) => {
          const selected = index === selectedIndex;
          if (disabled) {
            return (
              <span
                key={to}
                aria-disabled="true"
                className="flex h-16 cursor-not-allowed select-none flex-col items-center justify-center gap-1 text-on-surface/38"
              >
                <span className="flex h-8 w-14 items-center justify-center">
                  <Icon size={22} aria-hidden />
                </span>
                <span className="max-w-full truncate px-0.5 text-label-m">{label}</span>
              </span>
            );
          }
          return (
            <Link
              key={to}
              to={to}
              aria-current={selected ? "page" : undefined}
              className={`group relative flex h-16 flex-col items-center justify-center gap-1 -outline-offset-2 transition-colors duration-200 focus-visible:-outline-offset-2 ${
                selected
                  ? "text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="state-layer flex h-8 w-14 items-center justify-center rounded-full group-hover:[--state-opacity:8%] group-active:[--state-opacity:10%]">
                <Icon
                  size={22}
                  aria-hidden
                  className={`transition-transform duration-400 ease-spring-fast group-active:scale-90 ${selected ? "scale-110" : ""}`}
                />
              </span>
              <span className="max-w-full truncate px-0.5 text-label-m">
                {label}
              </span>
            </Link>
          );
        })}
      </div>
      <div className="mt-auto flex flex-col items-center gap-2">
        {disabled ? null : (
          <>
            <UpdateIndicator confirmLeaving={confirmLeavingSession} />
            <UserAvatar />
          </>
        )}
        <IconButton
          icon={dark ? Moon : Sun}
          label={dark ? "Switch to light theme" : "Switch to dark theme"}
          onClick={() => void toggleTheme()}
        />
      </div>
    </nav>
  );
}
