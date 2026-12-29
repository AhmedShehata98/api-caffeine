/**
 * Streaming is shown in development builds only until release 1 is complete, so a release
 * built from `main` never needs its table. See docs/features/streaming/IMPLEMENTATION_PLAN.md.
 */
export const streamingEnabled = import.meta.env.DEV;
