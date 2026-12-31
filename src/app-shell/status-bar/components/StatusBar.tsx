import { LayoutToggleButton } from "../../LayoutToggleButton";
import { useActiveBaseUrl, useActiveEnvironment } from "../../../modules/environments/environments";
import { useSettingsStore } from "../../../modules/settings/settings";
import { useCameraOn } from "../../../modules/streaming/streaming";
import { connectionStatus, useConnectionStore, type ConnectionStatus } from "../../../store/connection";

const connectionView: Record<ConnectionStatus, { label: string; dot: string }> = {
  offline: { label: "Offline", dot: "bg-status-5xx" },
  online: { label: "Online", dot: "bg-status-4xx" },
  ready: { label: "Ready", dot: "bg-status-2xx" },
};

/** Host of the proxy URL for the status text; "On" if it cannot be read. */
function proxyText(proxyUrl: string | null): string {
  if (proxyUrl === null) return "Proxy: Off";
  try {
    const host = new URL(proxyUrl.trim()).hostname;
    return `Proxy: ${host === "" ? "On" : host}`;
  } catch {
    return "Proxy: On";
  }
}

/** 28 px status bar: state and environment on the left, proxy state on the right. */
export function StatusBar() {
  const cameraOn = useCameraOn((s) => s.on);
  const proxyUrl = useSettingsStore((s) => s.settings.proxyUrl);
  const status = useConnectionStore((s) => connectionStatus(s.networkOnline, s.supabaseUp));
  const connection = connectionView[status];
  const environment = useActiveEnvironment();
  const baseUrl = useActiveBaseUrl();
  const environmentText = environment === null ? "No environment" : baseUrl === null ? environment.name : `${environment.name} · ${baseUrl}`;
  const proxy = proxyText(proxyUrl);
  const style = "text-xs text-on-surface-variant";
  return (
    <footer className="flex h-7 shrink-0 items-center gap-3 bg-surface-container px-3">
      <span aria-hidden className={`size-2 rounded-full ${connection.dot}`} />
      <span className={`${style} whitespace-nowrap`}>{connection.label}</span>
      <span className={`${style} min-w-0 flex-1 truncate`}>{environmentText}</span>
      {cameraOn ? <span className={`${style} whitespace-nowrap`}>Camera or mic on</span> : null}
      <span className={`${style} max-w-[35vw] truncate`} title={proxy}>
        {proxy}
      </span>
      <LayoutToggleButton size="compact" />
    </footer>
  );
}
