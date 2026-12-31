import { isCredentialHeader } from "../../../../lib/headers";
import type { HttpRequestDraft, SecretColumn } from "../../../requests/requests";
import { headerKey, type ConnectionDraft } from "../../services/models";

/** What a connection's headers table needs to keep secret values on the device. */
export function headerSecrets(
  draft: ConnectionDraft,
  missing: string[],
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void,
) {
  const secrets: SecretColumn = {
    isSecret: (row) => isCredentialHeader(row.key.trim()) || draft.secretKeys.includes(headerKey(row.key)),
    isLocked: (row) => isCredentialHeader(row.key.trim()),
    isMissing: (row) => row.value === "" && missing.includes(headerKey(row.key)),
    onToggle: (row, secret) =>
      onChange((d) => {
        const key = headerKey(row.key);
        const rest = d.secretKeys.filter((k) => k !== key);
        return { ...d, secretKeys: secret ? [...rest, key] : rest };
      }),
  };

  /** A renamed secret header stays secret. */
  const setHeaders = (headers: HttpRequestDraft["headers"]) =>
    onChange((d) => {
      const before = d.request.headers;
      const renamed = headers.length === before.length ? headers : [];
      const carried = renamed.flatMap((row, i) => {
        const old = before[i];
        return old && old.key !== row.key && d.secretKeys.includes(headerKey(old.key)) ? [headerKey(row.key)] : [];
      });
      return { ...d, secretKeys: [...new Set([...d.secretKeys, ...carried])], request: { ...d.request, headers } };
    });

  return { secrets, setHeaders };
}
