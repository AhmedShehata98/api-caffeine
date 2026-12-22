import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { FakeEnvironmentWorld } from "../../test/fakeEnvironments";
import { environmentValues, type EnvironmentVariable } from "./models";
import { applyVariables, resolveVariables, variableNamesIn } from "./resolver";
import { EnvironmentService } from "./service";

interface VariableJson {
  id?: string | null;
  key?: string;
  value?: string;
  secret?: boolean;
  enabled?: boolean;
  missingOnDevice?: boolean;
}

// Written by the Dart code: flutter test test/migration/slice4_fixtures_test.dart
interface Fixtures {
  resolver: { values: Record<string, string>; input: string; text: string; unresolved: string[]; names: string[] }[];
  environmentValues: { variables: VariableJson[]; values: Record<string, string> }[];
  environmentService: {
    name: string;
    op: "save" | "list";
    input?: VariableJson[];
    synced?: VariableJson[];
    secrets?: Record<string, string>;
    rawSecrets?: string;
    secretFailure?: string;
    result: {
      ok: boolean;
      failure: { message: string } | null;
      variables: Required<VariableJson>[] | null;
      synced: Required<VariableJson>[];
      device: unknown;
    };
  }[];
}
const fixtures: Fixtures = JSON.parse(readFileSync("../migration/fixtures/workspace.json", "utf8"));

const variable = (j: VariableJson): EnvironmentVariable => ({
  id: j.id ?? null,
  key: j.key ?? "",
  value: j.value ?? "",
  secret: j.secret ?? false,
  enabled: j.enabled ?? true,
  missingOnDevice: j.missingOnDevice ?? false,
});

describe("variable resolution (fixtures from the Dart resolver)", () => {
  it("expands, reports unresolved names and finds names like Dart", () => {
    expect(fixtures.resolver.length).toBeGreaterThan(10);
    for (const c of fixtures.resolver) {
      const values = new Map(Object.entries(c.values));
      const resolved = resolveVariables(values, c.input);
      expect(resolved.text, c.input).toBe(c.text);
      expect(resolved.unresolved, c.input).toEqual(c.unresolved);
      expect(variableNamesIn(c.input), c.input).toEqual(c.names);
    }
  });

  it("does not treat $ in a value as a replacement pattern", () => {
    expect(applyVariables(new Map([["a", "$1 $& $`"]]), "{{a}}")).toBe("$1 $& $`");
  });

  it("keeps a name like __proto__ as plain data", () => {
    expect(applyVariables(new Map(), "{{__proto__}}")).toBe("{{__proto__}}");
    expect(applyVariables(new Map([["__proto__", "x"]]), "{{__proto__}}")).toBe("x");
  });

  it("takes only enabled, set variables with a key, the last one winning", () => {
    for (const c of fixtures.environmentValues) {
      const values = environmentValues({ variables: c.variables.map(variable) });
      expect(Object.fromEntries(values)).toEqual(c.values);
    }
  });
});

describe("environment service (fixtures from the Dart service)", () => {
  for (const scenario of fixtures.environmentService) {
    it(scenario.name, async () => {
      const world = new FakeEnvironmentWorld([
        {
          id: "e1",
          projectId: "p",
          name: "Dev",
          isProduction: false,
          version: 1,
          variables: (scenario.synced ?? []).map(variable),
        },
      ]);
      if (scenario.secrets) world.device.set("e1", JSON.stringify(scenario.secrets));
      if (scenario.rawSecrets !== undefined) world.device.set("e1", scenario.rawSecrets);
      if (scenario.secretFailure) world.secretFailure = scenario.secretFailure;
      const service = new EnvironmentService(world.repository, world.secrets);

      const result =
        scenario.op === "save"
          ? await service.saveVariables("e1", (scenario.input ?? []).map(variable))
          : await (async () => {
              const listed = await service.list("p");
              return listed.ok ? { ok: true as const, value: listed.value[0]! } : listed;
            })();

      const expected = scenario.result;
      expect(result.ok).toBe(expected.ok);
      if (!result.ok) expect(result.failure.message).toBe(expected.failure?.message);
      if (result.ok) expect(result.value.variables).toEqual(expected.variables);
      expect(world.environments[0]!.variables).toEqual(expected.synced);
      const raw = world.device.get("e1");
      const device: unknown = raw === undefined ? null : (() => {
        try {
          return JSON.parse(raw);
        } catch {
          return raw;
        }
      })();
      expect(device).toEqual(expected.device);
    });
  }

  it("never sends a secret value to Supabase", async () => {
    const world = new FakeEnvironmentWorld([
      { id: "e1", projectId: "p", name: "Dev", isProduction: false, version: 1, variables: [] },
    ]);
    const service = new EnvironmentService(world.repository, world.secrets);
    await service.saveVariables("e1", [variable({ key: "token", value: "s3cret", secret: true })]);
    expect(JSON.stringify(world.environments)).not.toContain("s3cret");
  });

  it("keeps device secrets when the name or production flag changes", async () => {
    const world = new FakeEnvironmentWorld([
      { id: "e1", projectId: "p", name: "Dev", isProduction: false, version: 1, variables: [] },
    ]);
    const service = new EnvironmentService(world.repository, world.secrets);
    await service.saveVariables("e1", [variable({ key: "token", value: "s3cret", secret: true })]);
    const updated = await service.setProduction("e1", true);
    expect(updated.ok && environmentValues(updated.value).get("token")).toBe("s3cret");
    const renamed = await service.rename("e1", "  Prod ");
    expect(renamed.ok && renamed.value.name).toBe("Prod");
  });

  it("rejects a blank environment name and reports a stale rename as a conflict", async () => {
    const world = new FakeEnvironmentWorld([
      { id: "e1", projectId: "p", name: "Dev", isProduction: false, version: 2, variables: [] },
    ]);
    const service = new EnvironmentService(world.repository, world.secrets);
    const blank = await service.create({ projectId: "p", name: " " });
    expect(!blank.ok && blank.failure.message).toBe("Environment name is required.");
    const stale = await service.rename("e1", "New", 1);
    expect(!stale.ok && stale.failure.kind).toBe("conflict");
  });

  it("removes the device secrets with the environment", async () => {
    const world = new FakeEnvironmentWorld([
      { id: "e1", projectId: "p", name: "Dev", isProduction: false, version: 1, variables: [] },
    ]);
    const service = new EnvironmentService(world.repository, world.secrets);
    await service.saveVariables("e1", [variable({ key: "t", value: "x", secret: true })]);
    expect((await service.delete("e1")).ok).toBe(true);
    expect(world.device.has("e1")).toBe(false);
  });
});
