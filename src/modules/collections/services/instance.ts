import { getSupabase } from "../../../lib/supabase/client";
import { CollectionService } from "./service";
import { SupabaseCollectionRepository } from "./supabaseRepository";
import type { CollectionRepository } from "./repository";

let service: CollectionService | undefined;

export function getCollectionService(): CollectionService {
  service ??= new CollectionService(new SupabaseCollectionRepository(getSupabase()));
  return service;
}

export function setCollectionRepositoryForTests(next: CollectionRepository | undefined): void {
  service = next ? new CollectionService(next) : undefined;
}
