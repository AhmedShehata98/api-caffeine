import { invoke } from "@tauri-apps/api/core";

import type { ParsedImport } from "./bindings/import_result";
import { fail, ok, toFailure, type Result } from "./result";

export type { ImportedRequest, ParsedImport } from "./bindings/import_result";

/** Reads a cURL command into one request. Nothing is stored. */
export async function parseCurlCommand(command: string): Promise<Result<ParsedImport>> {
  try {
    return ok(await invoke<ParsedImport>("parse_curl_command", { command }));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** Opens the file dialog and reads the chosen Postman collection; `null` when the user cancels. */
export async function pickPostmanCollection(): Promise<Result<ParsedImport | null>> {
  try {
    return ok(await invoke<ParsedImport | null>("pick_postman_collection"));
  } catch (error) {
    return fail(toFailure(error));
  }
}
