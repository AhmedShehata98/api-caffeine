import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useEffect } from "react";

import { startLinkBus } from "../lib/ipc/links";
import { queryClient } from "../lib/query";
import { readSupabaseConfig } from "../lib/supabase/client";
import { ToastHost } from "../components/toast/ToastHost";
import { TooltipProvider } from "../components/Tooltip";
import { LegacyImportNotice } from "../modules/legacy_import/legacy_import";
import { useSettingsStore } from "../modules/settings/settings";
import { watchNetworkStatus } from "../store/connection";
import { ReleaseNotesDialog, watchUpdates } from "../modules/updates/updates";
import { router as appRouter } from "./router";
import { wireWorkspace } from "./wiring";
import { useThemeEffect } from "./theme";

/** `router` is a parameter so tests can start each case on a fresh one. */
export function App({ router = appRouter }: { router?: typeof appRouter } = {}) {
  const loaded = useSettingsStore((s) => s.loaded);
  useEffect(() => {
    void useSettingsStore.getState().load();
  }, []);
  useThemeEffect();
  useEffect(() => watchNetworkStatus(), []);
  // A dev build is not an installed app, so there is nothing to update.
  useEffect(() => (import.meta.env.PROD ? watchUpdates() : undefined), []);
  useEffect(() => (readSupabaseConfig() ? wireWorkspace() : undefined), []);
  useEffect(() => {
    // OS links (sign-in callback, invitations) reach the app through Rust.
    const started = startLinkBus().catch((error: unknown) => {
      console.error("Could not start link delivery.", error);
      return () => {};
    });
    return () => void started.then((stop) => stop());
  }, []);
  if (!readSupabaseConfig()) return <MissingConfig />;
  // Wait for the stored settings so the first paint already has the right theme.
  if (!loaded) return null;
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
        <ToastHost />
        <LegacyImportNotice />
        <ReleaseNotesDialog />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

/** Shown when the build has no Supabase values (see agents.md). */
function MissingConfig() {
  return (
    <div className="flex h-full items-center justify-center p-8 text-center">
      <p>Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. Set them in .env.local (see agents.md).</p>
    </div>
  );
}
