import { describe, expect, it } from "vitest";

import fixtures from "../../../../migration/fixtures/organization.json";
import type { Failure } from "../../../lib/failure";
import { maxNameLength, nextCopyName, validateName } from "../../../lib/names";
import { changedFields, describeAudit, relativeTime } from "../../audit/services/text";
import { auditEntityTypes } from "../../audit/constants/entityTypes";
import { canEdit, parseProjectRole } from "../../project/services/models";
import { inviteTokenFromUrl, parseInviteToken } from "./inviteLink";
import { isAdminRole, memberDisplayName, type OrganizationRole } from "./models";
import { invitationFailureMessage, invitationProblem } from "./service";

// Expected values come from the Dart code (test/migration/slice3b_fixtures_test.dart).
describe("names", () => {
  it("matches validateName for every input and label", () => {
    expect(maxNameLength).toBe(fixtures.maxNameLength);
    for (const [input, byLabel] of Object.entries(fixtures.validateName)) {
      for (const [label, expected] of Object.entries(byLabel)) {
        const actual = validateName(input, label);
        expect({ name: actual.name, message: actual.failure?.message ?? null }, `${JSON.stringify(input)} / ${label}`).toEqual(
          expected,
        );
      }
    }
  });

  it("matches nextCopyName", () => {
    for (const c of fixtures.nextCopyName) expect(nextCopyName(c.name, c.existing), c.name).toBe(c.result);
  });
});

describe("invitation links", () => {
  it("parses tokens like Dart", () => {
    for (const [input, expected] of Object.entries(fixtures.inviteTokens)) {
      expect(parseInviteToken(input), JSON.stringify(input)).toBe(expected);
    }
  });

  it("reads the token of a link that reached the app", () => {
    for (const [input, expected] of Object.entries(fixtures.inviteFromUri)) {
      expect(inviteTokenFromUrl(new URL(input)), input).toBe(expected);
    }
  });
});

describe("invitation messages", () => {
  it("maps failures", () => {
    for (const { input, message } of fixtures.invitationFailureMessages) {
      const failure: Failure =
        input.kind === "storage"
          ? { kind: "storage", message: input.message, reason: input.reason ?? undefined }
          : input.kind === "permission"
            ? { kind: "permission", message: input.message, code: input.code ?? "" }
            : { kind: "network", message: input.message };
      expect(invitationFailureMessage(failure), JSON.stringify(input)).toBe(message);
    }
  });

  it("flags expired and used previews", () => {
    for (const [status, expected] of Object.entries(fixtures.invitationProblems)) {
      expect(invitationProblem({ status }), status).toBe(expected);
    }
  });
});

describe("roles and display names", () => {
  it("matches member display names", () => {
    for (const m of fixtures.memberDisplayNames) {
      expect(memberDisplayName({ userId: m.userId, name: m.name, email: m.email })).toBe(m.displayName);
    }
  });

  it("matches the role helpers", () => {
    const orgRoles: Record<string, OrganizationRole> = { owner: "owner", admin: "admin", member: "member" };
    for (const [name, expected] of Object.entries(fixtures.roles.orgIsAdmin)) {
      const role = orgRoles[name];
      expect(role, name).toBeDefined();
      if (role) expect(isAdminRole(role), name).toBe(expected);
    }
    for (const [name, expected] of Object.entries(fixtures.roles.projectCanEdit)) {
      expect(canEdit(parseProjectRole(name)), name).toBe(expected);
    }
    for (const [input, expected] of Object.entries(fixtures.roles.projectParse)) {
      expect(parseProjectRole(input === "null" ? null : input), input).toBe(expected ?? null);
    }
  });
});

describe("audit text", () => {
  it("matches describeAudit and changedFields", () => {
    for (const a of fixtures.audit) {
      const entry = { action: a.action, entityType: a.entityType, metadata: a.metadata };
      expect(describeAudit(entry), a.action).toBe(a.text);
      expect(changedFields(entry), a.action).toEqual(a.fields);
    }
    // Streaming is newer than the ported fixture.
    expect(auditEntityTypes.filter((type) => type !== "stream_connection")).toEqual(fixtures.auditEntityTypes);
    expect(auditEntityTypes).toContain("stream_connection");
  });

  it("matches relativeTime", () => {
    const now = new Date("2030-06-15T12:00:00Z");
    for (const c of fixtures.relativeTime) {
      expect(relativeTime(new Date(now.getTime() - c.ageSeconds * 1000), now), `${c.ageSeconds}s`).toBe(c.text);
    }
  });
});
