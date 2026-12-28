import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { Dialog } from "./Dialog";

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Rename
      </button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>More</DropdownMenu.Trigger>
        <DropdownMenu.Content>
          <DropdownMenu.Item onSelect={() => setOpen(true)}>Rename from menu</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <Dialog open={open} onOpenChange={setOpen} title="Rename collection">
        <input autoFocus aria-label="Name" />
      </Dialog>
    </>
  );
}

const closeWithEscape = async () => {
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus());
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

describe("closing a dialog", () => {
  it("returns focus to the button that opened it", async () => {
    render(<Host />);
    const button = screen.getByRole("button", { name: "Rename" });
    button.focus();
    fireEvent.click(button);
    await closeWithEscape();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("returns focus to the menu's button when it was picked from a menu", async () => {
    render(<Host />);
    const trigger = screen.getByRole("button", { name: "More" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    const item = await screen.findByRole("menuitem", { name: "Rename from menu" });
    item.focus();
    fireEvent.click(item);
    await closeWithEscape();
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
