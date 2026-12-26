import { getSupabase } from "../../../lib/supabase/client";
import type { ProjectRepository } from "./repository";
import { SupabaseProjectRepository } from "./supabaseRepository";

let repository: ProjectRepository | undefined;

export function getProjectRepository(): ProjectRepository {
  repository ??= new SupabaseProjectRepository(getSupabase());
  return repository;
}

export function setProjectRepositoryForTests(next: ProjectRepository | undefined): void {
  repository = next;
}
