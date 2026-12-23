import { useState, type ReactNode } from "react";

import type { ThemeMode } from "../../lib/ipc/bindings/settings";
import type { Result } from "../../lib/ipc/result";
import { SegmentedControl } from "../../lib/ui/SegmentedControl";
import { Switch } from "../../lib/ui/Switch";
import { showFailure } from "../../lib/ui/toast";
import { TextField } from "../../lib/ui/TextField";
import { settingsActions, useSettingsStore } from "./store";

const MIN_TIMEOUT = 1;
const MAX_TIMEOUT = 300;

const themeOptions: { value: ThemeMode; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "System" },
];

function report(result: Result<unknown>) {
  if (!result.ok) showFailure(result.failure);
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
  const [timeoutError, setTimeoutError] = useState<string | null>(null);
  const [proxyError, setProxyError] = useState<string | null>(null);
  const [proxyOn, setProxyOn] = useState(settings.proxyUrl !== null);

  // A value that could not be stored stays in its field with the reason under it.
  async function applyTimeout() {
    const text = timeout.trim();
    if (!/^[+-]?\d+$/.test(text)) {
      setTimeoutError("Timeout must be a whole number of seconds.");
      return;
    }
    const result = await actions.setTimeoutSeconds(Number(text));
    setTimeoutError(result.ok ? null : result.failure.message);
  }

  async function applyProxy(on = proxyOn) {
    const result = await actions.setProxyUrl(on ? proxy : null);
    setProxyError(result.ok ? null : result.failure.message);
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
          <h1 className="font-headline text-headline-s">Settings</h1>
          <p className="mt-1 text-sm text-on-surface-variant">Customize the project and request behavior.</p>
        </header>

        <Group title="Appearance" subtitle="Choose how API Caffeine looks.">
          <div>
            <SegmentedControl
              label="Theme"
              value={settings.themeMode}
              options={themeOptions}
              onChange={(mode) => void actions.setThemeMode(mode).then(report)}
            />
          </div>
        </Group>

        <Group title="Request defaults" subtitle="Applied when creating or sending requests.">
          <div className="max-w-60">
            <TextField
              label="Timeout (seconds)"
              inputMode="numeric"
              value={timeout}
              error={timeoutError}
              helper={`Between ${MIN_TIMEOUT} and ${MAX_TIMEOUT}.`}
              onChange={(e) => setTimeoutText(e.target.value)}
              onBlur={() => void applyTimeout()}
              onKeyDown={(e) => e.key === "Enter" && void applyTimeout()}
            />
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
            <TextField
              label="Proxy URL"
              value={proxy}
              error={proxyError}
              placeholder="http://127.0.0.1:8888"
              className="font-mono"
              onChange={(e) => setProxyText(e.target.value)}
              onBlur={() => void applyProxy()}
              onKeyDown={(e) => e.key === "Enter" && void applyProxy()}
            />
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
        <h2 className="text-title-m">{title}</h2>
        <p className="mt-1 text-xs text-on-surface-variant">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}
