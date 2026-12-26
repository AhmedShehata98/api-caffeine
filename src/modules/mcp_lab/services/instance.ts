import { getSupabase } from "../../../lib/supabase/client";
import type { McpServerRepository } from "./repository";
import { McpCatalogService } from "./service";
import { SupabaseMcpServerRepository } from "./supabaseRepository";

let testRepository: McpServerRepository | undefined;

export const getMcpServerRepository = (): McpServerRepository =>
  testRepository ?? new SupabaseMcpServerRepository(getSupabase());

export function setMcpServerRepositoryForTests(next: McpServerRepository | undefined): void {
  testRepository = next;
}

export const mcpCatalog = new McpCatalogService(getMcpServerRepository);
