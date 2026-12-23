import type { User } from "@supabase/supabase-js";

export interface AuthUser {
  id: string;
  isAnonymous: boolean;
  email?: string | null;
  fullName?: string | null;
  avatarUrl?: string | null;
}

export interface AvatarImage {
  bytes: Uint8Array;
  /** Lower case, without the dot. */
  extension: string;
}

/** What an emailed 6-digit code confirms. */
export type EmailCodePurpose = "signUp" | "passwordReset";

/** Full name, else email, else nothing. */
export function userLabel(user: Pick<AuthUser, "fullName" | "email">): string | null {
  for (const value of [user.fullName, user.email]) {
    if (value) return value;
  }
  return null;
}

function firstString(metadata: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "string" && value !== "") return value;
  }
  return null;
}

/** Same key order as the database trigger that fills `users.full_name`. */
export function toAuthUser(user: User | null | undefined): AuthUser | null {
  if (!user) return null;
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    id: user.id,
    isAnonymous: user.is_anonymous ?? false,
    email: user.email ?? null,
    fullName: firstString(metadata, ["full_name", "name", "user_name"]),
    avatarUrl: firstString(metadata, ["avatar_url"]),
  };
}
