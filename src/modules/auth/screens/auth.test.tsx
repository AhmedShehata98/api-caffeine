import { RouterProvider, createMemoryHistory, createRootRoute, createRouter } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fail, ok } from "../../../lib/ipc/result";
import { useToasts } from "../../../components/toast/toast";
import { TooltipProvider } from "../../../components/Tooltip";
import { fakeAuthRepository, maya } from "../../../test/fakeAuth";
import { AuthScreen } from "./AuthScreen";
import { SessionGate } from "./SessionGate";
import { setAuthRepositoryForTests } from "../services/instance";

vi.mock("../../../lib/ipc/links", () => ({ subscribeLinks: () => () => {} }));

function setup(user = null as typeof maya | null) {
  const fake = fakeAuthRepository(user);
  setAuthRepositoryForTests(fake.repo);
  return fake;
}

/** The gate needs a router for its sign-out redirect. */
function renderGate() {
  const rootRoute = createRootRoute({
    component: () => (
      <SessionGate>
        <p>Workspace</p>
      </SessionGate>
    ),
  });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ["/"] }) });
  return render(<RouterProvider router={router} />, { wrapper: TooltipProvider });
}

beforeEach(() => {
  useToasts.setState({ toasts: [] });
});

describe("session gate", () => {
  it("shows the sign-in screen when signed out and the app when signed in", async () => {
    const fake = setup(null);
    renderGate();
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    fake.emit(maya);
    expect(await screen.findByText("Workspace")).toBeInTheDocument();
  });

  it("opens the app for a restored session", async () => {
    setup(maya);
    renderGate();
    expect(await screen.findByText("Workspace")).toBeInTheDocument();
  });

  it("returns to the sign-in screen after sign-out from elsewhere", async () => {
    const fake = setup(maya);
    renderGate();
    await screen.findByText("Workspace");
    fake.emit(null);
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
  });

  it("shows the failure and retries when the session cannot be restored", async () => {
    const fake = setup(null);
    fake.repo.restoreSession.mockResolvedValueOnce(fail({ kind: "network", message: "Cannot reach the server." }));
    renderGate();
    expect(await screen.findByText("Cannot reach the server.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
  });

  it("shows failures from a sign-in callback nobody was waiting for", async () => {
    const fake = setup(null);
    renderGate();
    await screen.findByRole("heading", { name: "Log in" });
    fake.reportCallbackError({ kind: "auth", message: "GitHub sign-in was cancelled." });
    await waitFor(() => expect(useToasts.getState().toasts[0]?.message).toBe("GitHub sign-in was cancelled."));
  });
});

describe("sign-in screen with email disabled", () => {
  it("shows email as coming soon and keeps the fields and button off", async () => {
    setup(null);
    renderGate();
    expect(await screen.findByText("Email and password: coming soon")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(screen.getByLabelText("Password")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Log in" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Forgot password?" })).toBeDisabled();
  });

  it("waits for GitHub, and Cancel returns to the form", async () => {
    const fake = setup(null);
    renderGate();
    await userEvent.click(await screen.findByRole("button", { name: "Continue with GitHub" }));
    expect(await screen.findByRole("heading", { name: "Waiting for GitHub" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(fake.repo.cancelPendingGitHub).toHaveBeenCalled();
    // A cancel is not an error message.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("signs in when the browser returns", async () => {
    const fake = setup(null);
    renderGate();
    await userEvent.click(await screen.findByRole("button", { name: "Continue with GitHub" }));
    await screen.findByRole("heading", { name: "Waiting for GitHub" });
    fake.finishGitHub(ok(maya));
    fake.emit(maya);
    expect(await screen.findByText("Workspace")).toBeInTheDocument();
  });

  it("returns to the form with the failure when GitHub fails", async () => {
    const fake = setup(null);
    renderGate();
    await userEvent.click(await screen.findByRole("button", { name: "Continue with GitHub" }));
    await screen.findByRole("heading", { name: "Waiting for GitHub" });
    fake.finishGitHub(fail({ kind: "auth", message: "GitHub sign-in timed out. Try again." }));
    expect(await screen.findByRole("alert")).toHaveTextContent("GitHub sign-in timed out. Try again.");
    expect(screen.getByRole("heading", { name: "Log in" })).toBeInTheDocument();
  });

  it("switches between log in and create account", async () => {
    setup(null);
    renderGate();
    await userEvent.click(await screen.findByRole("button", { name: "Create an account" }));
    expect(await screen.findByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
  });
});

async function open() {
  const fake = setup(null);
  const rootRoute = createRootRoute({ component: () => <AuthScreen emailEnabled /> });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ["/"] }) });
  render(<RouterProvider router={router} />, { wrapper: TooltipProvider });
  await screen.findByRole("heading", { name: "Log in" });
  return fake;
}

describe("email flows (enabled)", () => {
  it("validates before calling Supabase", async () => {
    const fake = await open();
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(fake.repo.signInWithPassword).not.toHaveBeenCalled();
  });

  it("logs in with a trimmed email", async () => {
    const fake = await open();
    await userEvent.type(screen.getByLabelText("Email"), " maya@acme.dev ");
    await userEvent.type(screen.getByLabelText("Password"), "hunter2hunter2{Enter}");
    await waitFor(() =>
      expect(fake.repo.signInWithPassword).toHaveBeenCalledWith({ email: "maya@acme.dev", password: "hunter2hunter2" }),
    );
  });

  it("shows the message for a wrong password", async () => {
    const fake = await open();
    fake.repo.signInWithPassword.mockResolvedValueOnce(fail({ kind: "auth", message: "Wrong email or password." }));
    await userEvent.type(screen.getByLabelText("Email"), "maya@acme.dev");
    await userEvent.type(screen.getByLabelText("Password"), "nope{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password.");
  });

  it("asks for a code when the email was never confirmed", async () => {
    const fake = await open();
    fake.repo.signInWithPassword.mockResolvedValueOnce(
      fail({ kind: "emailNotConfirmed", message: "Confirm your email to finish creating your account." }),
    );
    await userEvent.type(screen.getByLabelText("Email"), "maya@acme.dev");
    await userEvent.type(screen.getByLabelText("Password"), "hunter2hunter2{Enter}");
    expect(await screen.findByRole("heading", { name: "Confirm your email" })).toBeInTheDocument();
    expect(fake.repo.resendEmailCode).toHaveBeenCalledWith({ email: "maya@acme.dev", purpose: "signUp" });
  });

  it("signs up: details, then the 6-digit code, then the session opens", async () => {
    const fake = await open();
    await userEvent.click(screen.getByRole("button", { name: "Create an account" }));
    await userEvent.type(await screen.findByLabelText("Full name"), "  Maya Lin ");
    await userEvent.type(screen.getByLabelText("Email"), "maya@acme.dev");
    await userEvent.type(screen.getByLabelText("Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Use at least 8 characters.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Password"));
    await userEvent.type(screen.getByLabelText("Password"), "longenough1");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(fake.repo.signUp).toHaveBeenCalledWith({ fullName: "Maya Lin", email: "maya@acme.dev", password: "longenough1" });
    expect(await screen.findByRole("heading", { name: "Confirm your email" })).toBeInTheDocument();

    const code = screen.getByLabelText("Code");
    await userEvent.type(code, "12ab34c56");
    expect(code).toHaveValue("123456"); // digits only, at most six
    await userEvent.click(screen.getByRole("button", { name: "Confirm email" }));
    await waitFor(() =>
      expect(fake.repo.verifyEmailCode).toHaveBeenCalledWith({ email: "maya@acme.dev", code: "123456", purpose: "signUp" }),
    );
  });

  it("sends a new code on request and says so", async () => {
    const fake = await open();
    await userEvent.click(screen.getByRole("button", { name: "Create an account" }));
    await userEvent.type(await screen.findByLabelText("Full name"), "Maya");
    await userEvent.type(screen.getByLabelText("Email"), "maya@acme.dev");
    await userEvent.type(screen.getByLabelText("Password"), "longenough1");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    await userEvent.click(await screen.findByRole("button", { name: "Send a new one" }));
    expect(await screen.findByText("We sent you a new code.")).toBeInTheDocument();
    expect(fake.repo.resendEmailCode).toHaveBeenCalledWith({ email: "maya@acme.dev", purpose: "signUp" });
  });

  it("resets a password with an emailed code", async () => {
    const fake = await open();
    await userEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    await userEvent.type(await screen.findByLabelText("Email"), "maya@acme.dev{Enter}");
    expect(await screen.findByRole("heading", { name: "Set a new password" })).toBeInTheDocument();
    expect(fake.repo.sendPasswordReset).toHaveBeenCalledWith("maya@acme.dev");
    await userEvent.type(screen.getByLabelText("Code"), "654321");
    await userEvent.type(screen.getByLabelText("New password"), "brandnewpass{Enter}");
    await waitFor(() =>
      expect(fake.repo.verifyEmailCode).toHaveBeenCalledWith({ email: "maya@acme.dev", code: "654321", purpose: "passwordReset" }),
    );
    await waitFor(() => expect(fake.repo.updatePassword).toHaveBeenCalledWith("brandnewpass"));
  });

  it("does not send an accepted code again when a later step is retried", async () => {
    const fake = await open();
    fake.repo.updatePassword.mockResolvedValueOnce(fail({ kind: "network", message: "Cannot reach the server." }));
    await userEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    await userEvent.type(await screen.findByLabelText("Email"), "maya@acme.dev{Enter}");
    await userEvent.type(await screen.findByLabelText("Code"), "654321");
    await userEvent.type(screen.getByLabelText("New password"), "brandnewpass{Enter}");
    expect(await screen.findByText("Cannot reach the server.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save and log in" }));
    await waitFor(() => expect(fake.repo.updatePassword).toHaveBeenCalledTimes(2));
    expect(fake.repo.verifyEmailCode).toHaveBeenCalledTimes(1);
  });

  it("closes a half-finished session when the user goes back after the code was accepted", async () => {
    const fake = await open();
    fake.repo.updatePassword.mockResolvedValueOnce(fail({ kind: "network", message: "Cannot reach the server." }));
    await userEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    await userEvent.type(await screen.findByLabelText("Email"), "maya@acme.dev{Enter}");
    await userEvent.type(await screen.findByLabelText("Code"), "654321");
    await userEvent.type(screen.getByLabelText("New password"), "brandnewpass{Enter}");
    await screen.findByText("Cannot reach the server.");
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(fake.repo.signOut).toHaveBeenCalled());
    expect(await screen.findByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
  });
});

describe("account dialog", () => {
  it("shows the name and email, and signs out", async () => {
    const fake = setup(maya);
    const { UserAvatar } = await import("../components/UserAvatar");
    const rootRoute = createRootRoute({
      component: () => (
        <TooltipProvider>
          <SessionGate>
            <UserAvatar />
          </SessionGate>
        </TooltipProvider>
      ),
    });
    const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ["/"] }) });
    render(<RouterProvider router={router} />, { wrapper: TooltipProvider });
    await userEvent.click(await screen.findByRole("button", { name: "Maya Lin" }));
    expect(await screen.findByRole("dialog", { name: "Account" })).toBeInTheDocument();
    expect(screen.getByText("maya@acme.dev")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(fake.repo.signOut).toHaveBeenCalled();
  });
});
