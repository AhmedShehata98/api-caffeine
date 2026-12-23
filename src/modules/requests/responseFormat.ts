/** `1.23 s` from one second on, else `850 ms`. Port of `_formatDuration`. */
export const formatDuration = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms} ms`);

/** `512 B`, `1.5 KB`, `5.0 MB`. Port of `_formatSize`. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The failure Rust gives when a request uses a secret that has no value on this device. */
export const isMissingSecret = (message: string): boolean => message.startsWith("Request requires a secret that is not set on this device");
