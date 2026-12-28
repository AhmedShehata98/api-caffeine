import { create } from "zustand";

/** Asks the request editor to show its Test tab ("Edit schema" in the response). */
export const useSchemaEditorRequest = create<{ nonce: number }>(() => ({ nonce: 0 }));

export const openSchemaEditor = (): void => useSchemaEditorRequest.setState((s) => ({ nonce: s.nonce + 1 }));
