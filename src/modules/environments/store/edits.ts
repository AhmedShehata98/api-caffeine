import { create } from "zustand";

import type { Environment, EnvironmentVariable } from "../services/models";

export interface EnvironmentEdits {
  environmentId: string;
  projectId: string;
  /** For the question asked before the edits are dropped. */
  name: string;
  variables: EnvironmentVariable[];
}

/**
 * Variables edited but not saved yet, for one environment at a time. Kept outside the screen so the app
 * can ask before it switches project, signs out or closes.
 */
export const useEnvironmentEdits = create<{ edits: EnvironmentEdits | null }>(() => ({ edits: null }));

export function editVariables(environment: Environment, variables: EnvironmentVariable[]): void {
  const { id, projectId, name } = environment;
  useEnvironmentEdits.setState({ edits: { environmentId: id, projectId, name, variables } });
}

export const discardEnvironmentEdits = (): void => useEnvironmentEdits.setState({ edits: null });

/** Name of the environment with unsaved edits, or null. */
export const unsavedEnvironmentName = (): string | null => useEnvironmentEdits.getState().edits?.name ?? null;
