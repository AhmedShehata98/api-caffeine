import { invoke } from "@tauri-apps/api/core";

import { fail, ok, toFailure, type Result } from "./result";

/**
 * Secret variable values of an environment, kept on this device by Rust. The
 * webview names the environment, never a storage key.
 */
export async function getEnvironmentSecrets(environmentId: string): Promise<Result<Record<string, string>>> {
  try {
    return ok(await invoke<Record<string, string>>("get_environment_secrets", { environmentId }));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** An empty object clears the entry. */
export async function setEnvironmentSecrets(
  environmentId: string,
  values: Record<string, string>,
): Promise<Result<void>> {
  try {
    await invoke("set_environment_secrets", { environmentId, values });
    return ok(undefined);
  } catch (error) {
    return fail(toFailure(error));
  }
}

export async function removeEnvironmentSecrets(environmentId: string): Promise<Result<void>> {
  try {
    await invoke("remove_environment_secrets", { environmentId });
    return ok(undefined);
  } catch (error) {
    return fail(toFailure(error));
  }
}
