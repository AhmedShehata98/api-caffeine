import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildManifest } from "../../../../scripts/latest-json.mjs";

/** The files of v3.0.1 as Tauri names them, plus the macOS update. */
const files = [
  "api-caffeine-3.0.1-1-x86_64.pkg.tar.zst",
  "API Caffeine-3.0.1-1.x86_64.rpm",
  "API Caffeine_3.0.1_aarch64.app.tar.gz",
  "API Caffeine_3.0.1_aarch64.dmg",
  "API Caffeine_3.0.1_amd64.AppImage",
  "API Caffeine_3.0.1_amd64.deb",
  "API Caffeine_3.0.1_x64-setup.exe",
  "API Caffeine_3.0.1_x64_en-US.msi",
];
const signatures = Object.fromEntries(files.map((file) => [file, `signature of ${file}`]));
const release = {
  version: "3.0.1",
  tag: "v3.0.1",
  repository: "AhmedShehata98/api-caffeine",
  notes: "Notes",
  date: "2026-12-24T00:00:00.000Z",
  files,
  signatures,
};

describe("latest.json", () => {
  it("points every platform at its release file, with that file's signature", () => {
    const { platforms, ...rest } = buildManifest(release);
    expect(rest).toEqual({ version: "3.0.1", notes: "Notes", pub_date: "2026-12-24T00:00:00.000Z" });
    const base = "https://github.com/AhmedShehata98/api-caffeine/releases/download/v3.0.1";
    expect(platforms).toEqual({
      "windows-x86_64-nsis": { url: `${base}/API.Caffeine_3.0.1_x64-setup.exe`, signature: signatures[files[6]!] },
      "windows-x86_64-msi": { url: `${base}/API.Caffeine_3.0.1_x64_en-US.msi`, signature: signatures[files[7]!] },
      "darwin-aarch64": { url: `${base}/API.Caffeine_3.0.1_aarch64.app.tar.gz`, signature: signatures[files[2]!] },
      "linux-x86_64-appimage": { url: `${base}/API.Caffeine_3.0.1_amd64.AppImage`, signature: signatures[files[4]!] },
      "linux-x86_64-deb": { url: `${base}/API.Caffeine_3.0.1_amd64.deb`, signature: signatures[files[5]!] },
      "linux-x86_64-rpm": { url: `${base}/API.Caffeine-3.0.1-1.x86_64.rpm`, signature: signatures[files[1]!] },
    });
  });

  it("stops the release when a file, a signature or the version is wrong", () => {
    expect(() => buildManifest({ ...release, files: files.slice(0, 7) })).toThrow("expected one *.msi, found 0");
    expect(() => buildManifest({ ...release, signatures: {} })).toThrow("has no signature");
    expect(() => buildManifest({ ...release, tag: "v3.0.2" })).toThrow("The tag is v3.0.2");
  });

  it("is what the app asks for", () => {
    const { plugins } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
    expect(plugins.updater.endpoints).toEqual([
      `https://github.com/${release.repository}/releases/latest/download/latest.json`,
    ]);
  });
});
