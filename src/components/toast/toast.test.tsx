import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { showFailure, useToasts } from "./toast";
import { ToastHost } from "./ToastHost";
import { TooltipProvider } from "../Tooltip";

const status = () => screen.getByRole("status");
const show = (message: string) => act(() => useToasts.getState().show(message));
const fail = (message: string) => act(() => showFailure({ kind: "unexpected", message }));
const wait = (ms: number) => void act(() => vi.advanceTimersByTime(ms));

describe("messages", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToasts.setState({ toasts: [] });
    render(<ToastHost />, { wrapper: TooltipProvider });
  });
  afterEach(() => vi.useRealTimers());

  it("a message leaves after 4 seconds", () => {
    show("Link copied");
    expect(status()).toHaveTextContent("Link copied");
    wait(4100);
    expect(status()).toBeEmptyDOMElement();
  });

  it("an error stays until it is dismissed", () => {
    fail("Could not save");
    wait(60_000);
    expect(status()).toHaveTextContent("Could not save");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
    expect(status()).toBeEmptyDOMElement();
  });

  it("shows one at a time, and an unread error comes back after a newer message", () => {
    fail("Could not save");
    show("Link copied");
    expect(status()).toHaveTextContent("Link copied");
    expect(status()).not.toHaveTextContent("Could not save");
    wait(4100);
    expect(status()).toHaveTextContent("Could not save");
  });

  it("does not leave while the pointer is on it", () => {
    show("Link copied");
    fireEvent.mouseEnter(screen.getByText("Link copied").parentElement!);
    wait(10_000);
    expect(status()).toHaveTextContent("Link copied");
    fireEvent.mouseLeave(screen.getByText("Link copied").parentElement!);
    wait(4100);
    expect(status()).toBeEmptyDOMElement();
  });
});
