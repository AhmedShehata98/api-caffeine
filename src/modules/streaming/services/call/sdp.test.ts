import { describe, expect, it } from "vitest";

import { sdpOf } from "./sdp";

describe("sdpOf", () => {
  it("reads SDP alone or from JSON and gives its lines their endings back", () => {
    expect(sdpOf("v=0\n  s=-\n\n")).toBe("v=0\r\ns=-\r\n");
    expect(sdpOf('{"type":"answer","sdp":"v=0\\r\\n"}')).toBe("v=0\r\n");
  });

  it("refuses anything else", () => {
    expect(sdpOf("hello")).toBeNull();
    expect(sdpOf('{"sdp":1}')).toBeNull();
    expect(sdpOf("{")).toBeNull();
  });
});
