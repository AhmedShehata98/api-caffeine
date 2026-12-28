import { StrictMode, createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ok } from "../../../lib/ipc/result";
import { useResourceList } from "./useResourceList";

const listing = vi.hoisted(() => ({ listMcpResources: vi.fn() }));
vi.mock("../../../lib/ipc/mcp", () => listing);

const item = (name: string) => ({ name, uri: `file:///${name}`, mimeType: null, description: null });

beforeEach(() => listing.listMcpResources.mockReset());

describe("useResourceList", () => {
  it("loads the first page on its own and the next one on request", async () => {
    listing.listMcpResources
      .mockResolvedValueOnce(ok({ items: [item("a")], nextCursor: "p2" }))
      .mockResolvedValueOnce(ok({ items: [item("b")], nextCursor: null }));
    const { result } = renderHook(() => useResourceList("s", false, true));
    await waitFor(() => expect(result.current.list.items).toHaveLength(1));
    expect(listing.listMcpResources).toHaveBeenCalledTimes(1);
    await act(() => result.current.loadNext());
    expect(result.current.list.items.map((i) => i.name)).toEqual(["a", "b"]);
    expect(result.current.list.nextCursor).toBeNull();
  });

  it("stops with a failure when a cursor repeats", async () => {
    listing.listMcpResources
      .mockResolvedValueOnce(ok({ items: [item("a")], nextCursor: "same" }))
      .mockResolvedValueOnce(ok({ items: [item("b")], nextCursor: "same" }));
    const { result } = renderHook(() => useResourceList("s", false, true));
    await waitFor(() => expect(result.current.list.items).toHaveLength(1));
    await act(() => result.current.loadNext());
    expect(result.current.list.failure).toBe(
      "The resource list exceeded its pagination limit or repeated a cursor. Refresh to start again.",
    );
    expect(result.current.list.items).toHaveLength(1);
    expect(result.current.list.nextCursor).toBeNull();
  });

  it("asks once when effects run twice", async () => {
    listing.listMcpResources.mockResolvedValue(ok({ items: [item("a")], nextCursor: "p2" }));
    const wrapper = ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children);
    const { result } = renderHook(() => useResourceList("s", false, true), { wrapper });
    await waitFor(() => expect(result.current.list.items).toHaveLength(1));
    expect(listing.listMcpResources).toHaveBeenCalledTimes(1);
    expect(result.current.list.failure).toBeNull();
  });

  it("asks nothing of a server without resources", () => {
    renderHook(() => useResourceList("s", false, false));
    expect(listing.listMcpResources).not.toHaveBeenCalled();
  });
});
