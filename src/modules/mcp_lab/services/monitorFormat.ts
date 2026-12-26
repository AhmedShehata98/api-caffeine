const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/** `DateTime.toLocal().toIso8601String()`: local time, no offset. */
export function localIso(millis: number): string {
  const d = new Date(millis);
  return (
    `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
  );
}

/** A header value the sanitizer wrapped in base64 shows as the text it wraps. */
export function headerDisplay(value: string): string {
  if (!value.startsWith("=?base64?") || !value.endsWith("?=")) return value;
  try {
    const binary = atob(value.slice(9, -2));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return value;
  }
}

/** A header value longer than this is cut when shown. */
export const headerLimit = 4096;
