import { useState, type ReactNode } from "react";

import type { Failure } from "../../../lib/failure";
import { useLive } from "../../../lib/useLive";
import { NoticeBanner } from "../../../components/NoticeBanner";
import { showFailure } from "../../../components/toast/toast";
import { outlinedButtonClass } from "../../../components/buttons";
import { CircularProgress } from "../../../components/Progress";
import { AuthBrandPanel } from "../components/AuthBrandPanel";
import { AvatarPicker } from "../components/AvatarPicker";
import {
  AuthLink,
  AuthLinkRow,
  AuthPasswordField,
  AuthSubmitButton,
  AuthTextField,
  GitHubOption,
} from "../components/AuthFields";
import type { AvatarImage, EmailCodePurpose } from "../services/models";
import { useSessionStore } from "../hooks/useSessionStore";
import {
  validateAvatar,
  validateEmail,
  validateEmailCode,
  validateFullName,
  validateNewPassword,
  validatePasswordGiven,
} from "../services/validators";
import { emailCodeLength, minPasswordLength } from "../constants/limits";

type Step = "logIn" | "signUp" | "confirmEmail" | "forgotPassword" | "newPassword" | "gitHub";

/**
 * Email and password are on by default (PRD §5.8). A build with `VITE_EMAIL_SIGN_IN=false`
 * shows them disabled as "coming soon", for a Supabase project without the email provider.
 */
export const emailSignInEnabled = () => import.meta.env.VITE_EMAIL_SIGN_IN !== "false";

interface Props {
  emailEnabled?: boolean;
}

type FieldName = "fullName" | "email" | "password" | "code";
type FieldErrors = Partial<Record<FieldName, string>>;

/** The account opens without its picture, so a toast says what happened. */
function reportPictureFailure() {
  showFailure({ kind: "unexpected", message: "Your account is ready, but the picture could not be saved." });
}

/**
 * Full-screen log in and sign up. It has no "done" callback: a successful step
 * changes the session, and the gate then replaces this screen.
 */
export function AuthScreen({ emailEnabled = emailSignInEnabled() }: Props) {
  const store = useSessionStore((s) => s);

  const [step, setStep] = useState<Step>("logIn");
  const [origin, setOrigin] = useState<Step>("logIn");
  const [codePurpose, setCodePurpose] = useState<EmailCodePurpose>("signUp");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [avatar, setAvatar] = useState<AvatarImage | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // `step` as the unmount handler sees it, so leaving mid-wait cancels GitHub.
  const cancelGitHub = store.cancelGitHub;
  const waiting = step === "gitHub";
  const live = useLive(() => {
    if (waiting) cancelGitHub();
  });

  const emailText = email.trim();

  function go(next: Step, clearPassword = false) {
    setStep(next);
    setCode("");
    if (clearPassword) setPassword("");
    setBusy(false);
    setError(null);
    setNotice(null);
    setFieldErrors({});
  }

  /** Runs the checks and shows each failed field; true if all passed. */
  function check(checks: [FieldName, Failure | null][]): boolean {
    const errors: FieldErrors = {};
    for (const [name, failure] of checks) {
      if (failure) errors[name] = failure.message;
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0 && !busy;
  }

  /** Runs one step with the button busy. Returns its result, or null when the screen is gone. */
  async function run<T>(call: () => Promise<{ ok: true; value: T } | { ok: false; failure: Failure }>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await call();
    if (!live.isMounted()) return null;
    setBusy(false);
    setError(result.ok ? null : result.failure.message);
    return result;
  }

  async function logIn() {
    if (!check([["email", validateEmail(email)], ["password", validatePasswordGiven(password)]])) return;
    const result = await run(() => store.signInWithPassword({ email: emailText, password }));
    if (result?.ok !== false || result.failure.kind !== "emailNotConfirmed") return;
    // The account exists but its email was never confirmed: send a new code.
    const sent = await run(() => store.resendEmailCode({ email: emailText, purpose: "signUp" }));
    if (!sent?.ok) return;
    setAvatar(null);
    setOrigin("logIn");
    setCodePurpose("signUp");
    go("confirmEmail");
  }

  async function signUp() {
    if (
      !check([
        ["fullName", validateFullName(fullName)],
        ["email", validateEmail(email)],
        ["password", validateNewPassword(password)],
      ])
    ) {
      return;
    }
    const result = await run(async () => {
      const signedUp = await store.signUp({ fullName: fullName.trim(), email: emailText, password, avatar });
      // Reported here because the open session has already replaced this screen.
      if (signedUp.ok && signedUp.value.status === "ready" && signedUp.value.pictureFailure) reportPictureFailure();
      return signedUp;
    });
    if (!result?.ok || result.value.status === "ready") return;
    // This server wants the email confirmed first.
    setOrigin("signUp");
    setCodePurpose("signUp");
    go("confirmEmail");
  }

  async function confirmEmail() {
    if (!check([["code", validateEmailCode(code)]])) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await store.completeSignUp({ email: emailText, code, purpose: codePurpose, avatar });
    if (result.ok && result.value) reportPictureFailure();
    if (live.isMounted()) {
      setBusy(false);
      setError(result.ok ? null : result.failure.message);
    }
  }

  async function sendReset() {
    if (!check([["email", validateEmail(email)]])) return;
    const result = await run(() => store.sendPasswordReset(emailText));
    if (!result?.ok) return;
    setCodePurpose("passwordReset");
    go("newPassword", true);
  }

  async function resetPassword() {
    if (!check([["code", validateEmailCode(code)], ["password", validateNewPassword(password)]])) return;
    await run(() => store.resetPassword({ email: emailText, code, password }));
  }

  async function resendCode() {
    const result = await run(() => store.resendEmailCode({ email: emailText, purpose: codePurpose }));
    if (result?.ok) setNotice("We sent you a new code.");
  }

  async function leaveCode(to: Step) {
    setBusy(true);
    await store.abandonCode();
    if (live.isMounted()) go(to);
  }

  function pickAvatar(picked: AvatarImage) {
    const failure = validateAvatar(picked);
    setAvatarError(failure?.message ?? null);
    if (!failure) setAvatar(picked);
  }

  /** Shows the waiting step until the browser returns. */
  async function continueWithGitHub() {
    const from = step;
    setOrigin(from);
    live.setCancelled(false);
    go("gitHub");
    const result = await store.signInWithGitHub();
    if (!live.isMounted() || live.isCancelled()) return;
    go(from); // nothing left to cancel on unmount
    if (!result.ok) setError(result.failure.message);
  }

  function cancelWaiting() {
    live.setCancelled(true);
    store.cancelGitHub();
    go(origin);
  }

  const messages = (
    <>
      {error ?? notice ? <NoticeBanner message={(error ?? notice)!} tone={error ? "danger" : "info"} /> : null}
    </>
  );
  const comingSoon = emailEnabled ? null : <Muted>Email and password: coming soon</Muted>;
  const emailField = (autoFocus = true, onSubmit?: () => void) => (
    <AuthTextField
      label="Email"
      value={email}
      onChange={setEmail}
      hint="maya@acme.dev"
      error={fieldErrors.email}
      disabled={!emailEnabled}
      autoFocus={autoFocus}
      inputMode="email"
      autoComplete="email"
      onSubmit={onSubmit}
    />
  );
  const codeField = (onSubmit?: () => void) => (
    <AuthTextField
      label="Code"
      value={code}
      onChange={(v) => setCode(v.replace(/\D/g, "").slice(0, emailCodeLength))}
      hint="000000"
      mono
      inputMode="numeric"
      error={fieldErrors.code}
      autoFocus
      onSubmit={onSubmit}
    />
  );
  const codeIntro = (
    <>
      <Muted>Enter the {emailCodeLength}-digit code we sent to</Muted>
      <p className="mt-1 mb-6 truncate font-semibold">{emailText}</p>
    </>
  );
  const resendRow = <AuthLinkRow text="No code yet?" label="Send a new one" onClick={busy ? undefined : () => void resendCode()} />;
  const backLink = (onClick: () => void) => (
    <div className="-ml-1">
      <AuthLink label="Back" onClick={busy ? undefined : onClick} />
    </div>
  );

  const forms: Record<Step, ReactNode> = {
    logIn: (
      <>
        <Heading>Log in</Heading>
        <GitHubOption onClick={busy ? undefined : () => void continueWithGitHub()} />
        {comingSoon}
        {emailField()}
        <AuthPasswordField
          label="Password"
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
          disabled={!emailEnabled}
          autoComplete="current-password"
          onSubmit={() => void logIn()}
          labelAction={
            <AuthLink
              label="Forgot password?"
              onClick={busy || !emailEnabled ? undefined : () => go("forgotPassword", true)}
            />
          }
        />
        {messages}
        <AuthSubmitButton label="Log in" busy={busy} onClick={emailEnabled ? () => void logIn() : undefined} />
        <AuthLinkRow text="New to API Caffeine?" label="Create an account" onClick={busy ? undefined : () => go("signUp", true)} />
      </>
    ),
    signUp: (
      <>
        <Heading>Create your account</Heading>
        <GitHubOption onClick={busy ? undefined : () => void continueWithGitHub()} />
        {comingSoon}
        <AvatarPicker
          image={avatar}
          error={avatarError}
          onPick={emailEnabled ? pickAvatar : null}
          onRemove={() => setAvatar(null)}
        />
        <AuthTextField
          label="Full name"
          value={fullName}
          onChange={setFullName}
          hint="Maya Lin"
          error={fieldErrors.fullName}
          disabled={!emailEnabled}
          autoFocus
        />
        {emailField(false)}
        <AuthPasswordField
          label="Password"
          value={password}
          onChange={setPassword}
          hint="Create a password"
          helper={`At least ${minPasswordLength} characters`}
          error={fieldErrors.password}
          disabled={!emailEnabled}
          autoComplete="new-password"
          onSubmit={() => void signUp()}
        />
        {messages}
        <AuthSubmitButton label="Create account" busy={busy} onClick={emailEnabled ? () => void signUp() : undefined} />
        <AuthLinkRow text="Already have an account?" label="Log in" onClick={busy ? undefined : () => go("logIn", true)} />
      </>
    ),
    confirmEmail: (
      <>
        <Heading>Confirm your email</Heading>
        <div>{codeIntro}</div>
        {codeField(() => void confirmEmail())}
        {messages}
        <AuthSubmitButton label="Confirm email" busy={busy} onClick={() => void confirmEmail()} />
        {resendRow}
        {backLink(() => void leaveCode(origin))}
      </>
    ),
    forgotPassword: (
      <>
        <Heading>Reset your password</Heading>
        <Muted>We will email you a {emailCodeLength}-digit code.</Muted>
        {emailField(true, () => void sendReset())}
        {messages}
        <AuthSubmitButton label="Send code" busy={busy} onClick={() => void sendReset()} />
        {backLink(() => go("logIn"))}
      </>
    ),
    newPassword: (
      <>
        <Heading>Set a new password</Heading>
        <div>{codeIntro}</div>
        {codeField()}
        <AuthPasswordField
          label="New password"
          value={password}
          onChange={setPassword}
          helper={`At least ${minPasswordLength} characters`}
          error={fieldErrors.password}
          autoComplete="new-password"
          onSubmit={() => void resetPassword()}
        />
        {messages}
        <AuthSubmitButton label="Save and log in" busy={busy} onClick={() => void resetPassword()} />
        {resendRow}
        {backLink(() => void leaveCode("forgotPassword"))}
      </>
    ),
    gitHub: (
      <>
        <Heading>Waiting for GitHub</Heading>
        <Muted>Finish signing in in your browser.</Muted>
        <Muted>We will bring you back here when you are done.</Muted>
        <div className="flex justify-center py-6">
          <CircularProgress label="Waiting for GitHub" size={40} />
        </div>
        <button type="button" onClick={cancelWaiting} className={`${outlinedButtonClass} h-12! w-full`}>
          Cancel
        </button>
      </>
    ),
  };

  return (
    <div className="flex h-full bg-surface">
      <div className="hidden min-[900px]:block" style={{ width: "min(44%, 520px)" }}>
        <AuthBrandPanel />
      </div>
      <main className="flex min-w-0 flex-1 overflow-y-auto p-8">
        <form
          key={step}
          noValidate
          onSubmit={(e) => e.preventDefault()}
          className="m-auto flex w-[400px] max-w-full flex-col gap-4"
        >
          {forms[step]}
        </form>
      </main>
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h1 className="truncate font-headline text-headline-m font-semibold">{children}</h1>;
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="truncate text-on-surface-variant">{children}</p>;
}
