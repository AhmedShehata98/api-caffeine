import type { HttpRequestDraft } from "./ipc/bindings/request";

/**
 * Hooks the app wires up so modules never import each other's internals
 * (the Dart app did this with provider overrides in `app/di`).
 */
let confirmLeave: () => Promise<boolean> = () => Promise.resolve(true);
let projectSelector: (projectId: string | null) => Promise<void> = () => Promise.resolve();

/** Asked before the open project or organization changes; tabs answer false to keep unsaved edits. */
export const confirmProjectSwitch = () => confirmLeave();
export const setConfirmProjectSwitch = (fn: () => Promise<boolean>) => void (confirmLeave = fn);

/** Opens a project (null: the organization's default one). */
export const selectProject = (projectId: string | null) => projectSelector(projectId);
export const setProjectSelector = (fn: (projectId: string | null) => Promise<void>) => void (projectSelector = fn);

let confirmAccount: () => Promise<boolean> = () => Promise.resolve(true);

/** Asked before signing out: unsaved work that lives in memory would be lost. */
export const confirmAccountChange = () => confirmAccount();
export const setConfirmAccountChange = (fn: () => Promise<boolean>) => void (confirmAccount = fn);

let streamOpener: (projectId: string, request: HttpRequestDraft) => string | null = () => null;

/** Opens a request as a new event stream connection; returns where to go, or `null`. */
export const openInStreaming = (projectId: string, request: HttpRequestDraft) => streamOpener(projectId, request);
export const setStreamOpener = (fn: typeof streamOpener) => void (streamOpener = fn);
