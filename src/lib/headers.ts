/** Credential headers are stored on this device by default. Twin of the Rust rule. */
export function isCredentialHeader(name: string): boolean {
  const key = name.toLowerCase();
  return (
    ["authorization", "proxy-authorization", "cookie", "x-api-key"].includes(key) || /-(token|key|secret)$/.test(key)
  );
}
