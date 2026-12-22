const inviteScheme = "api-caffeine:";
const inviteHost = "invite";

/** `api-caffeine://invite/<token>` or a bare base64url token (16 or more characters). */
export function parseInviteToken(input: string): string | null {
  const text = input.trim();
  if (text === "") return null;
  const url = tryParse(text);
  if (url && url.protocol === inviteScheme && url.host.toLowerCase() === inviteHost) {
    const segments = url.pathname.split("/").filter((s) => s !== "");
    return segments.length === 1 ? (segments[0] ?? null) : null;
  }
  // A bare token is base64url: no spaces, slashes or colons.
  return /^[A-Za-z0-9_-]{16,}$/.test(text) ? text : null;
}

/** The token of an invitation link that reached the app, or null for any other link. */
export function inviteTokenFromUrl(url: URL): string | null {
  return url.protocol === inviteScheme && url.host.toLowerCase() === inviteHost ? parseInviteToken(url.toString()) : null;
}

function tryParse(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}
