/** Small guards for rows that come back from Supabase as `unknown`. */
export type Row = Record<string, unknown>;

export function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A list of rows; anything else is an empty list. */
export function rowsOf(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : [];
}

/** Functions that return `setof` come back as an array; others as one object. */
export function firstRow(value: unknown): Row {
  const row = Array.isArray(value) ? value[0] : value;
  if (!isRow(row)) throw new Error("Unexpected response.");
  return row;
}

export function reqString(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error(`Missing ${key}.`);
  return value;
}

export function optString(row: Row, key: string): string | null {
  const value = row[key];
  return typeof value === "string" ? value : null;
}

export function optNumber(row: Row, key: string): number | null {
  const value = row[key];
  return typeof value === "number" ? value : null;
}

export function optBool(row: Row, key: string): boolean | null {
  const value = row[key];
  return typeof value === "boolean" ? value : null;
}

/** The joined `users(name:full_name, email, avatar_url)` part of a member row. */
export function userPart(row: Row): { name: string | null; email: string | null; avatarUrl: string | null } {
  const user = isRow(row.users) ? row.users : {};
  return { name: optString(user, "name"), email: optString(user, "email"), avatarUrl: optString(user, "avatar_url") };
}
