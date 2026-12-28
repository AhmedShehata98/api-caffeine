import { AuthError } from "@supabase/supabase-js";

import type { Failure } from "../../../lib/failure";
import { mapSupabaseError } from "../../../lib/supabase/mapError";

const emailTaken: Failure = {
  kind: "auth",
  message: "That email already has an account. Log in instead.",
};

const tooManyAttempts: Failure = { kind: "auth", message: "Too many attempts. Try again in a minute." };

/** Like `mapAuthError`, for the email and password calls. */
export function mapEmailAuthError(error: unknown): Failure {
  if (error instanceof AuthError) {
    switch (error.code) {
      case "invalid_credentials":
        return { kind: "auth", message: "Wrong email or password." };
      case "email_not_confirmed":
        return { kind: "emailNotConfirmed", message: "Confirm your email to finish creating your account." };
      case "otp_expired":
        return { kind: "auth", message: "That code is wrong or has expired." };
      case "weak_password":
        return { kind: "validation", message: "Choose a stronger password." };
      case "same_password":
        return { kind: "validation", message: "Choose a password that is different from the old one." };
      case "email_exists":
      case "user_already_exists":
        return emailTaken;
      case "email_address_invalid":
      case "validation_failed":
        return { kind: "validation", message: "Enter a valid email address." };
      case "over_email_send_rate_limit":
      case "over_request_rate_limit":
        return tooManyAttempts;
      case "email_address_not_authorized":
        // The project has no SMTP server of its own, so Supabase emails only its team members.
        return { kind: "auth", message: "We cannot send emails right now. Try again later." };
      case "signup_disabled":
      case "email_provider_disabled":
        return { kind: "auth", message: "Email sign-up is not available right now." };
    }
  }
  return mapSupabaseError(error);
}

/**
 * Maps a GitHub sign-in error. The text searched is `code status message`, the
 * same as the Flutter app, because a redirect error carries its reason in any of them.
 */
export function mapAuthError(error: unknown): Failure {
  if (error instanceof AuthError) {
    const text = `${error.code ?? null} ${error.status ?? null} ${error.message}`.toLowerCase();
    const exists = [
      "identity_already_exists",
      "already linked",
      "email_exists",
      "user_already_exists",
      "already been registered",
      "already registered",
      "already exists",
    ];
    if (exists.some((needle) => text.includes(needle))) {
      return { kind: "githubAccountExists", message: "This GitHub account already has an API Caffeine account." };
    }
    if (text.includes("access_denied")) return { kind: "auth", message: "GitHub sign-in was cancelled." };
    if (["provider_disabled", "manual_linking_disabled", "not enabled"].some((n) => text.includes(n))) {
      return { kind: "auth", message: "GitHub sign-in is not available right now." };
    }
    if (text.includes("rate_limit")) return tooManyAttempts;
  }
  return mapSupabaseError(error);
}
