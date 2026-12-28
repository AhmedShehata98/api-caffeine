import { AuthApiError, AuthError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { PostgrestError } from "@supabase/postgrest-js";
import { describe, expect, it } from "vitest";

import fixtures from "../../../../migration/fixtures/auth.json";
import type { Failure } from "../../../lib/failure";
import { TimeoutError } from "../../../lib/supabase/mapError";
import { mapAuthError, mapEmailAuthError } from "./errors";
import { userLabel } from "./models";
import {
  validateAvatar,
  validateEmail,
  validateEmailCode,
  validateFullName,
  validateNewPassword,
  validatePasswordGiven,
} from "./validators";
import { avatarExtensions, emailCodeLength, maxAvatarBytes, minPasswordLength } from "../constants/limits";

// Expected values come from the Dart code (test/migration/slice3_auth_fixtures_test.dart).
const expectFailure = (actual: Failure | null, expected: Record<string, unknown>) => {
  expect(actual ?? {}).toEqual(expected);
};

describe("constants", () => {
  it("match Dart", () => {
    expect(minPasswordLength).toBe(fixtures.constants.minPasswordLength);
    expect(emailCodeLength).toBe(fixtures.constants.emailCodeLength);
    expect(maxAvatarBytes).toBe(fixtures.constants.maxAvatarBytes);
    expect(avatarExtensions).toEqual(fixtures.constants.avatarExtensions);
  });
});

describe("validators match Dart", () => {
  for (const [input, expected] of Object.entries(fixtures.validators)) {
    it(JSON.stringify(input), () => {
      expectFailure(validateFullName(input), expected.fullName);
      expectFailure(validateEmail(input), expected.email);
      expectFailure(validatePasswordGiven(input), expected.passwordGiven);
      expectFailure(validateNewPassword(input), expected.newPassword);
      expectFailure(validateEmailCode(input), expected.emailCode);
    });
  }

  for (const a of fixtures.avatars) {
    it(`avatar ${a.extension || "(none)"} ${a.size} bytes`, () => {
      expectFailure(validateAvatar({ bytes: new Uint8Array(a.size), extension: a.extension }), a.result);
    });
  }
});

describe("labels match Dart", () => {
  for (const row of fixtures.labels) {
    it(JSON.stringify(row), () => {
      expect(userLabel({ fullName: row.fullName, email: row.email })).toBe(row.label);
    });
  }
});

interface ErrorInput {
  type: string;
  code?: string | null;
  statusCode?: string | null;
  message?: string;
  details?: string | null;
}

/** Builds the JavaScript error that corresponds to what the Dart test threw. */
function build(input: ErrorInput): unknown {
  switch (input.type) {
    case "auth": {
      const error = new AuthApiError(input.message ?? "", 400, input.code ?? undefined);
      // A redirect error keeps its `error_code` where an HTTP error keeps the status.
      if (input.statusCode) Object.assign(error, { status: input.statusCode });
      return error;
    }
    case "authRetryable":
      return new AuthRetryableFetchError("offline", 0);
    case "socket":
    case "http":
      return new TypeError("fetch failed");
    case "timeout":
      return new TimeoutError();
    case "postgrest":
      return new PostgrestError({
        message: input.message ?? "",
        details: input.details ?? "",
        hint: "",
        code: input.code ?? "",
      });
    default:
      return new Error("x");
  }
}

describe("error mapping matches Dart", () => {
  for (const row of fixtures.errors) {
    const input = row.input as ErrorInput;
    // Dart passes a status string for redirect errors; JS keeps only numbers, so
    // those cases carry the same text in the code or message and match too.
    const name = `${input.type} ${input.code ?? ""} ${input.statusCode ?? ""} ${input.message ?? ""}`;
    it(`email: ${name}`, () => {
      expect(mapEmailAuthError(build(input))).toEqual(row.email);
    });
    it(`github: ${name}`, () => {
      expect(mapAuthError(build(input))).toEqual(row.github);
    });
  }
  it("a plain AuthError is not a crash", () => {
    expect(mapAuthError(new AuthError("x")).kind).toBe("auth");
  });
});
