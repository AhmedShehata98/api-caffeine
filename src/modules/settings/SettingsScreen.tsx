import { useState, type ReactNode } from "react";

import type { ThemeMode } from "../../lib/ipc/bindings/settings";
import type { Result } from "../../lib/ipc/result";
import { SegmentedControl } from "../../lib/ui/SegmentedControl";
import { Switch } from "../../lib/ui/Switch";
import { showFailure } from "../../lib/ui/toast";
import { settingsActions, useSettingsStore } from "./store";

const MIN_TIMEOUT = 1;
const MAX_TIMEOUT = 300;

const themeOptions: { value: ThemeMode; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "System" },
];

/** Shows the failure; true if the change was stored. */
function report(result: Result<unknown>): boolean {
  if (result.ok) return true;
  showFailure(result.failure);
  return false;
}

/**
 * Theme, request defaults and proxy. Every change is stored and applied at
 * once; text fields apply on Enter or when they lose focus.
 */
export function SettingsScreen() {
  const settings = useSettingsStore((s) => s.settings);
  const actions = settingsActions();

  const [timeout, setTimeoutText] = useState(String(settings.timeoutSeconds));
  const [proxy, setProxyText] = useState(settings.proxyUrl ?? "");
  const [proxyOn, setProxyOn] = useState(settings.proxyUrl !== null);

  async function applyTimeout() {
    const text = timeout.trim();
    const seconds = /^[+-]?\d+$/.test(text) ? Number(text) : null;
    if (seconds === null) {
      showFailure({ kind: "validation", message: "Timeout must be a whole number of seconds." });
      setTimeoutText(String(useSettingsStore.getState().settings.timeoutSeconds));
      return;
    }
    if (!report(await actions.setTimeoutSeconds(seconds))) {
      setTimeoutText(String(useSettingsStore.getState().settings.timeoutSeconds));
    }
  }

  async function applyProxy(on = proxyOn) {
    const ok = report(await actions.setProxyUrl(on ? proxy : null));
    if (!ok) setProxyText(useSettingsStore.getState().settings.proxyUrl ?? "");
  }

  async function changeProxyOn(on: boolean) {
    setProxyOn(on);
    // Turning it off applies at once; turning it on waits for a URL.
    if (!on) await applyProxy(false);
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[760px] flex-col gap-4 p-6">
        <header>
          <h1 className="font-headline text-2xl">Settings</h1>
          <p className="mt-1 text-sm text-on-surface-variant">Customize the project and request behavior.</p>
        </header>

        <Group title="Appearance" subtitle="Choose how API Caffeine looks.">
          <SegmentedControl
            label="Theme"
            value={settings.themeMode}
            options={themeOptions}
            onChange={(mode) => void actions.setThemeMode(mode).then(report)}
          />
        </Group>

        <Group title="Request defaults" subtitle="Applied when creating or sending requests.">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-on-surface-variant" htmlFor="timeout">
              Timeout (seconds)
            </label>
            <input
              id="timeout"
              inputMode="numeric"
              value={timeout}
              onChange={(e) => setTimeoutText(e.target.value)}
              onBlur={() => void applyTimeout()}
              onKeyDown={(e) => e.key === "Enter" && void applyTimeout()}
              className="h-10 rounded-card border border-input-border bg-transparent px-3 focus:border-2 focus:border-primary focus:outline-none"
            />
            <span className="text-xs text-on-surface-variant">
              Between {MIN_TIMEOUT} and {MAX_TIMEOUT}.
            </span>
          </div>
          <Switch
            label="Follow redirects"
            checked={settings.followRedirects}
            onCheckedChange={(v) => void actions.setFollowRedirects(v).then(report)}
          />
        </Group>

        <Group title="Network proxy" subtitle="Route outgoing requests through a proxy server.">
          <Switch label="Use a proxy" checked={proxyOn} onCheckedChange={(v) => void changeProxyOn(v)} />
          {proxyOn && (
            <div className="flex flex-col gap-1">
              <label className="text-xs text-on-surface-variant" htmlFor="proxy">
                Proxy URL
              </label>
              <input
                id="proxy"
                value={proxy}
                placeholder="http://127.0.0.1:8888"
                onChange={(e) => setProxyText(e.target.value)}
                onBlur={() => void applyProxy()}
                onKeyDown={(e) => e.key === "Enter" && void applyProxy()}
                className="h-10 rounded-card border border-input-border bg-transparent px-3 font-mono text-sm focus:border-2 focus:border-primary focus:outline-none"
              />
            </div>
          )}
        </Group>
      </div>
    </div>
  );
}

function Group({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface-container p-4">
      <div>
        <h2 className="text-base font-medium">{title}</h2>
        <p className="mt-1 text-xs text-on-surface-variant">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}
