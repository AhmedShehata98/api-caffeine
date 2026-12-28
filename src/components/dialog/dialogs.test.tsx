import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DialogHost } from "./DialogHost";
import { askConfirm } from "./dialogs";

const ask = (title: string) => askConfirm({ title, message: "Sure?", confirmLabel: "Yes" });

describe("the dialog queue", () => {
  it("does not drop the next dialog when one is answered twice", async () => {
    render(<DialogHost />);
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    act(() => {
      first = ask("First");
      second = ask("Second");
    });
    await screen.findByRole("dialog", { name: "First" });
    const yes = screen.getByRole("button", { name: "Yes" });
    // Both clicks land before React replaces the dialog.
    act(() => {
      yes.click();
      yes.click();
    });
    expect(await first).toBe(true);
    await screen.findByRole("dialog", { name: "Second" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await second).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
