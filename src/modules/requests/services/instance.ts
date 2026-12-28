import { getSupabase } from "../../../lib/supabase/client";
import type { SavedRequestRepository } from "./repository";
import { SavedRequestService } from "./service";
import { SupabaseSavedRequestRepository } from "./supabaseRepository";

let service: SavedRequestService | undefined;

export function getSavedRequestService(): SavedRequestService {
  service ??= new SavedRequestService(new SupabaseSavedRequestRepository(getSupabase()));
  return service;
}

export function setSavedRequestRepositoryForTests(next: SavedRequestRepository | undefined): void {
  service = next ? new SavedRequestService(next) : undefined;
}
