import { describe, expect, it } from "vitest";

import { formatDuration, formatSize, isMissingSecret } from "./responseFormat";
import { splitVariables, variableCompletions } from "./variableCompletion";

const names = ["baseUrl", "token", "BaseHost"];

describe("variableCompletions", () => {
  it("offers names that start with what follows an open {{", () => {
    const out = variableCompletions("{{ba", 4, 4, names);
    expect(out.map((o) => o.name)).toEqual(["baseUrl", "BaseHost"]);
    expect(out[0]).toMatchObject({ text: "{{baseUrl}}", cursor: 11 });
  });

  it("adds no second }} when it is already there", () => {
    expect(variableCompletions("{{to}}/x", 4, 4, names)[0]).toMatchObject({ text: "{{token}}/x", cursor: 9 });
  });

  it("offers nothing outside an open {{, or with a selection", () => {
    expect(variableCompletions("{{a}} b", 7, 7, names)).toEqual([]);
    expect(variableCompletions("plain", 5, 5, names)).toEqual([]);
    expect(variableCompletions("{{ba", 2, 4, names)).toEqual([]);
  });
});

describe("splitVariables", () => {
  it("marks known and unknown variables", () => {
    const parts = splitVariables("{{baseUrl}}/a/{{nope}}", new Set(["baseUrl"]));
    expect(parts).toEqual([
      { text: "{{baseUrl}}", variable: { resolved: true } },
      { text: "/a/" },
      { text: "{{nope}}", variable: { resolved: false } },
    ]);
  });
});

describe("response numbers", () => {
  it("formats time and size like the Flutter app", () => {
    expect(formatDuration(850)).toBe("850 ms");
    expect(formatDuration(1234)).toBe("1.23 s");
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(1536)).toBe("1.5 KB");
    expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });

  it("recognises the missing-secret failure", () => {
    expect(isMissingSecret('Request requires a secret that is not set on this device ("token"). Set it in Environments.')).toBe(true);
    expect(isMissingSecret("Could not connect to the server.")).toBe(false);
  });
});
