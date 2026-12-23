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

import logo from "../assets/logo_256.png";
import { showFailure } from "../lib/ui/toast";
import { IconButton } from "../lib/ui/IconButton";
import { UserAvatar } from "../modules/auth/auth";
import { requestPath } from "../modules/requests/requests";
import { useSettingsStore } from "../modules/settings/settings";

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

/** Compact navigation rail: logo, section items, theme toggle at the bottom. */
export function NavRail() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const dark = useSettingsStore((s) => s.settings.themeMode === "dark");

  return (
    <nav
      aria-label="Sections"
      className="flex w-24 shrink-0 flex-col items-stretch border-r border-outline-variant bg-surface-container py-3 max-[1099px]:w-[88px]"
    >
      <img
        src={logo}
        alt="API Caffeine"
        width={40}
        height={40}
        className="mx-auto"
      />
      <div className="mt-4 flex flex-col">
        {destinations.map(({ label, icon: Icon, to }) => {
          // An open request belongs to its collection.
          const selected =
            pathname.startsWith(to) ||
            (to === "/collections" && pathname.startsWith(requestPath));
          return (
            <Link
              key={to}
              to={to}
              aria-current={selected ? "page" : undefined}
              className={`group flex h-16 flex-col items-center justify-center gap-1 -outline-offset-2 transition-colors duration-300 ease-in-out  focus-visible:-outline-offset-2 ${
                selected
                  ? "text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span
                className={`relative state-layer flex h-8 w-14 items-center justify-center rounded-full`}
              >
                <div
                  className={`absolute top-1/2 left-1/2 h-8 w-14 bg-primary-container text-on-primary-container rounded-full group-hover:[--state-opacity:8%] group-active:[--state-opacity:10%] transition-all duration-300 cubic-bezier(0.4, 0, 0.2, 1) ${selected ? "-translate-y-1/2 -translate-x-1/2 opacity-100" : "-translate-y-1/4 -translate-x-1/2 opacity-0"}`}
                ></div>
                <Icon size={22} aria-hidden className="z-10" />
              </span>
              <span className="max-w-full truncate px-0.5 text-label-m">
                {label}
              </span>
            </Link>
          );
        })}
      </div>
      <div className="mt-auto flex flex-col items-center gap-2">
        <UserAvatar />
        <IconButton
          icon={dark ? Moon : Sun}
          label={dark ? "Switch to light theme" : "Switch to dark theme"}
          onClick={() => void toggleTheme()}
        />
      </div>
    </nav>
  );
}
