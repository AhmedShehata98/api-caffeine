import { getSupabase } from "../../../lib/supabase/client";
import type { TeamRepository } from "./repository";
import { SupabaseTeamRepository } from "./supabaseRepository";

let repository: TeamRepository | undefined;

export function getTeamRepository(): TeamRepository {
  repository ??= new SupabaseTeamRepository(getSupabase());
  return repository;
}

export function setTeamRepositoryForTests(next: TeamRepository | undefined): void {
  repository = next;
}
