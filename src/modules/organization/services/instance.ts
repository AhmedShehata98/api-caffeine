import { getSupabase } from "../../../lib/supabase/client";
import type { OrganizationRepository } from "./repository";
import { OrganizationService } from "./service";
import { SupabaseOrganizationRepository } from "./supabaseRepository";

let repository: OrganizationRepository | undefined;
let service: OrganizationService | undefined;

/** Built on first use so tests and the config check never need Supabase. */
export function getOrganizationRepository(): OrganizationRepository {
  repository ??= new SupabaseOrganizationRepository(getSupabase());
  return repository;
}

export function getOrganizationService(): OrganizationService {
  service ??= new OrganizationService(getOrganizationRepository());
  return service;
}

export function setOrganizationRepositoryForTests(next: OrganizationRepository | undefined): void {
  repository = next;
  service = undefined;
}
