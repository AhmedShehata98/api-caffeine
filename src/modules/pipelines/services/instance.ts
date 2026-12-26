import { getCollectionService } from "../../collections/collections";
import { getEnvironmentService } from "../../environments/environments";
import { getSavedRequestService } from "../../requests/requests";
import { runPipeline } from "../../../lib/ipc/pipelines";
import { getSupabase } from "../../../lib/supabase/client";
import { PipelineExecutionService, type RunRequest } from "./executionService";
import { PipelineProjectAccess } from "./projectAccess";
import type { PipelineRepository } from "./repository";
import { PipelineService } from "./service";
import { SupabasePipelineRepository } from "./supabaseRepository";

let testRepository: PipelineRepository | undefined;

const repository = (): PipelineRepository => testRepository ?? new SupabasePipelineRepository(getSupabase());

export function setPipelineRepositoryForTests(next: PipelineRepository | undefined): void {
  testRepository = next;
}

export function getPipelineService(): PipelineService {
  return new PipelineService(repository(), {
    collections: getCollectionService(),
    requests: getSavedRequestService(),
  });
}

/** Runs a saved pipeline with the project data as committed now. */
export function runSavedPipeline(request: RunRequest) {
  const access = new PipelineProjectAccess({
    pipelines: repository(),
    collections: getCollectionService(),
    requests: getSavedRequestService(),
  });
  return new PipelineExecutionService(access, getEnvironmentService(), runPipeline).run(request);
}
