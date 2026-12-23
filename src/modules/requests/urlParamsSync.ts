import type { KeyValue } from "./models";
import { newRow } from "./models";

/** Where the query string starts and ends in a URL, ignoring the fragment. */
function queryOf(url: string): string {
  const hash = url.indexOf("#");
  const withoutFragment = hash === -1 ? url : url.slice(0, hash);
  const at = withoutFragment.indexOf("?");
  return at === -1 ? "" : withoutFragment.slice(at + 1);
}

function pairOf(pair: string): KeyValue {
  const eq = pair.indexOf("=");
  return eq === -1 ? newRow(pair) : newRow(pair.slice(0, eq), pair.slice(eq + 1));
}

/**
 * The query string of `url` as rows, then the rows that are switched off (they are not in the
 * URL, so they would be lost). Port of `UrlParamsSync.paramsFromUrl`.
 */
export function paramsFromUrl(url: string, existing: KeyValue[]): KeyValue[] {
  const query = queryOf(url);
  const fromUrl = query === "" ? [] : query.split("&").filter((p) => p !== "").map(pairOf);
  return [...fromUrl, ...existing.filter((p) => !p.enabled)];
}

/** `url` with its query string replaced by the enabled rows. Port of `UrlParamsSync.urlWithParams`. */
export function urlWithParams(url: string, params: KeyValue[]): string {
  const hash = url.indexOf("#");
  const fragment = hash === -1 ? "" : url.slice(hash);
  const withoutFragment = hash === -1 ? url : url.slice(0, hash);
  const at = withoutFragment.indexOf("?");
  const base = at === -1 ? withoutFragment : withoutFragment.slice(0, at);
  const query = params
    .filter((p) => p.enabled && p.key !== "")
    .map((p) => (p.value === "" ? p.key : `${p.key}=${p.value}`))
    .join("&");
  return `${base}${query === "" ? "" : `?${query}`}${fragment}`;
}
