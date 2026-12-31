import { describe, expect, it } from "vitest";

import { dataUrl, prepareImage, toBase64 } from "./image";

describe("images", () => {
  it("keeps a small image as it is", async () => {
    const image = await prepareImage(new File(["abc"], "a.png", { type: "image/png" }));
    expect(image).toMatchObject({ name: "a.png", mediaType: "image/png", size: 3, resized: false });
    expect(dataUrl(image)).toBe("data:image/png;base64,YWJj");
  });

  it("refuses other files", async () => {
    await expect(prepareImage(new File(["x"], "a.gif", { type: "image/gif" }))).rejects.toThrow("PNG, JPEG and WebP");
  });

  it("encodes more bytes than one call takes", () => {
    expect(toBase64(new Uint8Array(200_000).buffer)).toHaveLength(266_668);
  });
});
