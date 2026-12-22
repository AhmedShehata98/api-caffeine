import { describe, expect, it, vi } from "vitest";

import { onCloseRequested } from "./closeGuard";

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ destroy: vi.fn() }) }));

describe("close guard", () => {
  it("closes when nothing needs asking", async () => {
    const event = { preventDefault: vi.fn() };
    const destroy = vi.fn(async () => {});
    await onCloseRequested(event, async () => true, destroy);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("stays open when the user keeps editing", async () => {
    const destroy = vi.fn(async () => {});
    await onCloseRequested({ preventDefault: vi.fn() }, async () => false, destroy);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("asks even when only an editor is open", async () => {
    const { useDrafts } = await import("../modules/pipelines/drafts");
    const { onCloseRequested: real } = await import("./closeGuard");
    useDrafts.setState({ openEditors: 1 });
    const destroy = vi.fn(async () => {});
    await real({ preventDefault: vi.fn() }, undefined, destroy);
    expect(destroy).not.toHaveBeenCalled();
    useDrafts.setState({ openEditors: 0 });
  });
});
