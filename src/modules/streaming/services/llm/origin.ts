/** The device-only entry that says which address the stored key belongs to. */
export const originKey = "llm.origin";

/**
 * Scheme, host and port of an address as typed, so `{{baseUrl}}/v1` gives `{{baseurl}}`.
 * Rust checks the same before it uses a stored key.
 */
export function originOf(url: string): string {
  const match = /^([a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)/i.exec(url.trim());
  return match ? match[0].toLowerCase() : "";
}
