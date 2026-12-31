import { describe, expect, it } from "vitest";

import { defaultCallSettings } from "../call/settings";
import { noNumbers } from "../call/numbers";
import { commandFrom, reportFrom, reportOf } from "./protocol";

describe("the call page protocol", () => {
  it("reads the commands of the app and nothing else", () => {
    expect(commandFrom('{"type":"mute","muted":true}')).toEqual({ type: "mute", muted: true });
    expect(commandFrom('{"type":"camera","on":false}')).toEqual({ type: "camera", on: false });
    expect(commandFrom('{"type":"reboot"}')).toBeNull();
    expect(commandFrom("no")).toBeNull();
  });

  it("carries a report across unchanged", () => {
    const report = reportOf({
      phase: "live",
      camera: "sending",
      muted: true,
      cameraStopped: false,
      numbers: { ...noNumbers, rttMs: 4, codec: "VP8" },
      problems: ["x"],
      settings: { ...defaultCallSettings, direction: "sendonly" },
      own: null,
      remote: null,
      picture: null,
      exchange: null,
      devices: [],
    });
    expect(reportFrom(JSON.stringify(report))).toEqual(report);
    expect(report.receives).toBe(false);
  });

  it("takes anything strange as an idle call", () => {
    expect(reportFrom("[1]")).toMatchObject({ phase: "idle", camera: "off", devices: [] });
  });
});
