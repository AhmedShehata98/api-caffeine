import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { outlinedButtonClass } from "../../lib/ui/Dialog";

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  hint?: string;
  helper?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  type?: string;
  mono?: boolean;
  maxLength?: number;
  inputMode?: "numeric" | "text" | "email";
  autoComplete?: string;
  onSubmit?: () => void;
  /** Shown at the end of the label row (Forgot password?). */
  labelAction?: ReactNode;
  trailing?: ReactNode;
}

/** A text field with its label above it, as on every sign-in form. */
export function AuthTextField(props: FieldProps) {
  const id = useId();
  const { label, error, helper, labelAction } = props;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="truncate text-sm font-medium">
          {label}
        </label>
        {labelAction}
      </div>
      <div className="relative">
        <input
          id={id}
          type={props.type ?? "text"}
          value={props.value}
          disabled={props.disabled}
          autoFocus={props.autoFocus}
          maxLength={props.maxLength}
          inputMode={props.inputMode}
          autoComplete={props.autoComplete ?? "off"}
          placeholder={props.hint}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || helper ? `${id}-note` : undefined}
          onChange={(e) => props.onChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && props.onSubmit?.()}
          className={`h-12 w-full rounded-card border bg-surface-lowest px-3 outline-none focus:border-primary disabled:opacity-50 ${
            error ? "border-error" : "border-input-border"
          } ${props.mono ? "font-mono text-xl tracking-[0.5em]" : ""} ${props.trailing ? "pr-11" : ""}`}
        />
        {props.trailing ? <div className="absolute inset-y-0 right-1 flex items-center">{props.trailing}</div> : null}
      </div>
      {error || helper ? (
        <p id={`${id}-note`} className={`text-xs ${error ? "text-error" : "text-on-surface-variant"}`}>
          {error ?? helper}
        </p>
      ) : null}
    </div>
  );
}

export function AuthPasswordField(props: Omit<FieldProps, "type" | "trailing">) {
  const [visible, setVisible] = useState(false);
  const label = visible ? "Hide password" : "Show password";
  return (
    <AuthTextField
      {...props}
      type={visible ? "text" : "password"}
      autoComplete={props.autoComplete ?? "off"}
      trailing={
        <button
          type="button"
          aria-label={label}
          title={label}
          disabled={props.disabled}
          onClick={() => setVisible((v) => !v)}
          className="flex h-9 w-9 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-highest disabled:opacity-50"
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      }
    />
  );
}

export function AuthSubmitButton({
  label,
  busy,
  onClick,
}: {
  label: string;
  busy: boolean;
  onClick: (() => void) | undefined;
}) {
  return (
    <button
      type="button"
      disabled={busy || !onClick}
      onClick={onClick}
      className="flex h-12 w-full items-center justify-center rounded-full bg-primary font-medium text-on-primary hover:opacity-90 disabled:opacity-60"
    >
      {busy ? (
        <span
          role="progressbar"
          aria-label={label}
          className="h-5 w-5 animate-spin rounded-full border-2 border-on-primary border-t-transparent"
        />
      ) : (
        <span className="truncate">{label}</span>
      )}
    </button>
  );
}

/** A compact text button that lines up with the text around it. */
export function AuthLink({ label, onClick }: { label: string; onClick: (() => void) | undefined }) {
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className="truncate rounded px-1 text-sm font-medium text-primary hover:underline disabled:opacity-50"
    >
      {label}
    </button>
  );
}

export function AuthLinkRow({ text, label, onClick }: { text: string; label: string; onClick: (() => void) | undefined }) {
  return (
    <div className="flex items-center justify-center gap-1 text-sm">
      <span className="truncate text-on-surface-variant">{text}</span>
      <AuthLink label={label} onClick={onClick} />
    </div>
  );
}

function GitHubMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** "Continue with GitHub" and the "or" divider under it. */
export function GitHubOption({ onClick }: { onClick: (() => void) | undefined }) {
  return (
    <div className="flex flex-col gap-4">
      <button type="button" disabled={!onClick} onClick={onClick} className={`${outlinedButtonClass} !h-12 gap-2`}>
        <GitHubMark />
        <span className="truncate">Continue with GitHub</span>
      </button>
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-outline/50" />
        <span className="text-xs text-on-surface-variant">or</span>
        <span className="h-px flex-1 bg-outline/50" />
      </div>
    </div>
  );
}
