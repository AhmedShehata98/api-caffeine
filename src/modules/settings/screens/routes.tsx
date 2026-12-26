import { createRoute, type AnyRoute } from "@tanstack/react-router";
import { createElement, type ComponentType } from "react";

import { SettingsScreen } from "./SettingsScreen";

export const settingsPath = "/settings";

/** `More` adds groups from modules that depend on this one, which this module therefore cannot import. */
export const settingsRoute = <P extends AnyRoute>(parent: P, More: ComponentType) =>
  createRoute({
    getParentRoute: () => parent,
    path: settingsPath,
    component: () => createElement(SettingsScreen, null, createElement(More)),
  });
