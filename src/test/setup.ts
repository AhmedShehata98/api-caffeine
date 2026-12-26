import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { setRealtimeFactoryForTests } from "../modules/project/services/realtime";
import { fakeRealtime } from "./fakeRealtime";

afterEach(() => cleanup());

// `findBy…` and `waitFor` give up after 1 s by default, which a busy CI machine can exceed.
configure({ asyncUtilTimeout: 3000 });

// A failed check replaces the whole app with the offline screen, so tests start connected.
// A test that needs another answer mocks this module itself.
vi.mock("../lib/ipc/connectivity", () => ({
  checkInternet: async () => true,
  checkSupabase: async () => true,
}));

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

// jsdom has no layout. CodeMirror measures text with ranges on a later frame, which can run after a
// test ends and fail the whole run with an uncaught error (seen on CI, timing dependent).
const emptyRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
const emptyRect = () => new DOMRect(0, 0, 0, 0);
// The integration tests run in node, where there is no DOM.
if (typeof Range !== "undefined") {
  Range.prototype.getClientRects = emptyRects;
  Range.prototype.getBoundingClientRect = emptyRect;
}
