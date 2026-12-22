import { create } from "zustand";

/** A request from the sidebar, waiting for the Pipelines screen to take it. */
export type PipelineLaunch =
  | { kind: "collection"; projectId: string; collectionId: string }
  | { kind: "request"; projectId: string; collectionId: string; requestId: string };

export const usePipelineLaunch = create<{ launch: PipelineLaunch | null }>(() => ({ launch: null }));

export function createPipelineFrom(collection: { id: string; projectId: string }): void {
  usePipelineLaunch.setState({
    launch: { kind: "collection", projectId: collection.projectId, collectionId: collection.id },
  });
}

export function addRequestToPipeline(request: { id: string; collectionId: string }, projectId: string): void {
  usePipelineLaunch.setState({
    launch: { kind: "request", projectId, collectionId: request.collectionId, requestId: request.id },
  });
}
