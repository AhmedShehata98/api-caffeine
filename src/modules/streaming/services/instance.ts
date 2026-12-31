import { readStreamSecrets, writeStreamSecrets } from "../../../lib/ipc/stream";
import { getSupabase } from "../../../lib/supabase/client";
import type { StreamConnectionRepository } from "./repository";
import { StreamCatalogService } from "./service";
import { SupabaseStreamConnectionRepository } from "./supabaseRepository";

let testRepository: StreamConnectionRepository | undefined;

export const getStreamConnectionRepository = (): StreamConnectionRepository =>
  testRepository ?? new SupabaseStreamConnectionRepository(getSupabase());

export function setStreamConnectionRepositoryForTests(next: StreamConnectionRepository | undefined): void {
  testRepository = next;
}

export const streamCatalog = new StreamCatalogService(getStreamConnectionRepository, {
  read: readStreamSecrets,
  write: writeStreamSecrets,
});
