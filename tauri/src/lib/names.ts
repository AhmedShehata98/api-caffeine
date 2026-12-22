import type { Failure } from "./failure";
import { validationFailure } from "./failure";

export const maxNameLength = 255;

/** Trims, then checks length. Port of `validateName` in `core/utils/names.dart`. */
export function validateName(
  input: string,
  label = "Name",
): { name: string; failure: null } | { name: null; failure: Failure } {
  const name = input.trim();
  if (name === "") return { name: null, failure: validationFailure(`${label} is required.`) };
  if (name.length > maxNameLength) {
    return { name: null, failure: validationFailure(`${label} must be ${maxNameLength} characters or fewer.`) };
  }
  return { name, failure: null };
}

const copySuffix = / copy( \d+)?$/;

/** "A" -> "A copy" -> "A copy 2", skipping names already taken (case-insensitive). */
export function nextCopyName(name: string, existing: Iterable<string>): string {
  const taken = new Set([...existing].map((n) => n.toLowerCase()));
  const base = name.replace(copySuffix, "");
  let candidate = `${base} copy`;
  for (let i = 2; taken.has(candidate.toLowerCase()); i += 1) candidate = `${base} copy ${i}`;
  return candidate;
}
