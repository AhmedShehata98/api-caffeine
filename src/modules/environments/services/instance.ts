import { getSupabase } from "../../../lib/supabase/client";
import type { EnvironmentRepository } from "./repository";
import { EnvironmentService, deviceSecrets, type SecretsPort } from "./service";
import { SupabaseEnvironmentRepository } from "./supabaseRepository";

let service: EnvironmentService | undefined;

export function getEnvironmentService(): EnvironmentService {
  service ??= new EnvironmentService(new SupabaseEnvironmentRepository(getSupabase()));
  return service;
}

export function setEnvironmentBackendForTests(
  repository: EnvironmentRepository | undefined,
  secrets: SecretsPort = deviceSecrets,
): void {
  service = repository ? new EnvironmentService(repository, secrets) : undefined;
}
