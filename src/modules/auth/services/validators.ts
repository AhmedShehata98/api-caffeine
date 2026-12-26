import type { Failure } from "../../../lib/failure";
import { validationFailure } from "../../../lib/failure";
import type { AvatarImage } from "./models";

export const minPasswordLength = 8;
export const emailCodeLength = 6;
export const maxAvatarBytes = 2 * 1024 * 1024;
export const avatarExtensions = ["png", "jpg", "jpeg", "webp"];

const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const code = /^[0-9]{6}$/;

export function validateFullName(value: string): Failure | null {
  const name = value.trim();
  if (name === "") return validationFailure("Enter your full name.");
  if (name.length > 255) return validationFailure("Use 255 characters or fewer.");
  return null;
}

export function validateEmail(value: string): Failure | null {
  return email.test(value.trim()) ? null : validationFailure("Enter a valid email address.");
}

/** For logging in: an old password may not follow today's rules. */
export function validatePasswordGiven(value: string): Failure | null {
  return value === "" ? validationFailure("Enter your password.") : null;
}

export function validateNewPassword(value: string): Failure | null {
  return value.length < minPasswordLength
    ? validationFailure(`Use at least ${minPasswordLength} characters.`)
    : null;
}

export function validateEmailCode(value: string): Failure | null {
  return code.test(value.trim()) ? null : validationFailure(`Enter the ${emailCodeLength}-digit code.`);
}

export function validateAvatar(image: AvatarImage): Failure | null {
  if (!avatarExtensions.includes(image.extension)) {
    return validationFailure("Choose a PNG, JPEG or WebP picture.");
  }
  if (image.bytes.length > maxAvatarBytes) return validationFailure("Choose a picture up to 2 MB.");
  return null;
}
