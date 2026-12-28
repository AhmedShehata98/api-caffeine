import { optNumber } from "../../../lib/supabase/rows";
import { reqString, type Row } from "../../../lib/supabase/rows";

export interface Collection {
  id: string;
  projectId: string;
  name: string;
  position: number;
  /** Row version for optimistic concurrency (bumped by the database). */
  version: number;
}

export function toCollection(row: Row): Collection {
  return {
    id: reqString(row, "id"),
    projectId: reqString(row, "project_id"),
    name: reqString(row, "name"),
    position: optNumber(row, "position") ?? 0,
    version: optNumber(row, "version") ?? 1,
  };
}
