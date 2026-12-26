/**
 * Form values for tool arguments. A picked variant is held as
 * `{"$variant": index, "value": ...}`; Rust makes and reads that wrapper.
 */
export interface VariantValue {
  $variant: number;
  value: unknown;
}

export function isVariantValue(value: unknown): value is VariantValue {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 2 && typeof (value as Record<string, unknown>)["$variant"] === "number" && "value" in value;
}

/** The plain JSON of a form value: variant wrappers removed. */
export function jsonValue(value: unknown): unknown {
  if (isVariantValue(value)) return jsonValue(value.value);
  if (Array.isArray(value)) return value.map(jsonValue);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, jsonValue(entry)]));
  }
  return value;
}

export const argumentsText = (value: unknown): string => JSON.stringify(jsonValue(value));

/** The first `limit` UTF-16 units, without cutting a surrogate pair. */
export function cut(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const last = text.charCodeAt(limit - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit);
}
