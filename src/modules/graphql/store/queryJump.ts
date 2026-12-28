import { create } from "zustand";

/** A place in the query that an error points to, waiting for the editor to show it. */
export const useQueryJump = create<{ nonce: number; target: { line: number; column: number } | null }>(() => ({
  nonce: 0,
  target: null,
}));

export function jumpToQuery(line: number, column: number): void {
  useQueryJump.setState((s) => ({ nonce: s.nonce + 1, target: { line, column } }));
}
