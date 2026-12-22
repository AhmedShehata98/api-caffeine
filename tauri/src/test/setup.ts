import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { setRealtimeFactoryForTests } from "../modules/project/realtime";
import { fakeRealtime } from "./fakeRealtime";

afterEach(() => cleanup());

// jsdom has no matchMedia; the theme code reads it for "system".
vi.stubGlobal(
  "matchMedia",
  (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }),
);

// A developer's `.env.local` must not change what the tests see.
vi.stubEnv("VITE_EMAIL_SIGN_IN", "false");

// No test opens a socket: the live channel is a stand-in unless a test installs its own.
beforeEach(() => setRealtimeFactoryForTests(() => fakeRealtime().realtime));

// jsdom has no ResizeObserver; the resizable panels and the code editor use it.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
