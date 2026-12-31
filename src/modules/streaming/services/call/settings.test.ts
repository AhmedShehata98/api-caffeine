import { describe, expect, it } from "vitest";

import { callSettingsFromJson, callSummary, defaultCallSettings } from "./settings";

describe("call settings", () => {
  it("reads what was saved", () => {
    const saved = { ...defaultCallSettings, size: "1280x720", frameRate: 60, direction: "sendonly", clock: false };
    expect(callSettingsFromJson(saved)).toEqual(saved);
    expect(callSummary(callSettingsFromJson(saved))).toBe("1280 × 720, 60 a second, any codec, send only");
  });

  it("takes the usual value for what is missing or unknown", () => {
    expect(callSettingsFromJson(undefined)).toEqual(defaultCallSettings);
    expect(callSettingsFromJson({ size: "9x9", frameRate: "30", codec: "H265", direction: 1 })).toEqual(defaultCallSettings);
  });
});
