import { requestPath } from "../modules/requests/requests";
import { destinations } from "./nav-rail/services/destinations";

export type NavigationMotion = "nav-forward" | "nav-backward" | "nav-down" | "nav-up";

/** The rail section a path belongs to. An open request belongs to its collection. */
export function sectionOf(pathname: string): string {
  const [first = ""] = pathname.split("/").filter(Boolean);
  return `/${first}` === requestPath ? "collections" : first;
}

/** Place in the rail. Pages opened from the top bar are not in it (-1), so they count as above. */
const railIndex = (pathname: string) => destinations.findIndex((d) => d.to === `/${sectionOf(pathname)}`);

/**
 * How deep a page is in its section. Collections: welcome, one collection, a request.
 * Streaming: the home of a protocol, then one connection.
 */
function depthOf(pathname: string): number {
  if (pathname.startsWith(requestPath)) return 2;
  const parts = pathname.split("/").filter(Boolean).length;
  return parts > (sectionOf(pathname) === "streaming" ? 2 : 1) ? 1 : 0;
}

/**
 * Which way the pages move: along the rail between sections, sideways between levels of one.
 * Null when neither page is further along than the other.
 */
export function navigationMotion(from: string, to: string): NavigationMotion | null {
  if (sectionOf(from) !== sectionOf(to)) return railIndex(to) > railIndex(from) ? "nav-down" : "nav-up";
  const levelled = ["collections", "streaming"].includes(sectionOf(to));
  const step = levelled ? depthOf(to) - depthOf(from) : 0;
  if (step === 0) return null;
  return step > 0 ? "nav-forward" : "nav-backward";
}
