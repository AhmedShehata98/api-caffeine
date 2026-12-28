import { getSupabase } from "../../../lib/supabase/client";
import type { AuditRepository } from "./repository";
import { SupabaseAuditRepository } from "./supabaseRepository";

let repository: AuditRepository | undefined;

export function getAuditRepository(): AuditRepository {
  repository ??= new SupabaseAuditRepository(getSupabase());
  return repository;
}

export function setAuditRepositoryForTests(next: AuditRepository | undefined): void {
  repository = next;
}
