import { create } from "zustand";

/** The environment variables resolve against, per project, so coming back to a project restores its choice. */
export const useSelection = create<{ byProject: Record<string, string | null> }>(() => ({ byProject: {} }));

export const activeEnvironmentId = (projectId: string): string | null =>
  useSelection.getState().byProject[projectId] ?? null;

export const selectEnvironment = (projectId: string, id: string | null): void =>
  useSelection.setState((s) => ({ byProject: { ...s.byProject, [projectId]: id } }));

export const clearEnvironmentSelection = (): void => useSelection.setState({ byProject: {} });
