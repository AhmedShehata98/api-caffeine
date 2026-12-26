// Builds `latest.json`, the file the app reads to find an update (tauri.conf.json > plugins > updater).
//
//   node scripts/latest-json.mjs signatures <bundle folder> <out file>
//     In a bundle job: collects the signatures next to the installers into one file.
//   node scripts/latest-json.mjs manifest <release folder> <notes file>
//     In the release job: joins them into latest.json and removes the collected files.
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The updater looks for `{os}-{arch}-{bundle}`. There is no plain `linux-x86_64` on purpose: the Arch package has
 * no bundle name, so that entry would offer it an AppImage it cannot install.
 */
const platforms = [
  ["windows-x86_64-nsis", "_x64-setup.exe"],
  ["windows-x86_64-msi", ".msi"],
  ["darwin-aarch64", "_aarch64.app.tar.gz"],
  ["linux-x86_64-appimage", ".AppImage"],
  ["linux-x86_64-deb", ".deb"],
  ["linux-x86_64-rpm", ".rpm"],
];

/** GitHub replaces the spaces in the name of a release file. */
const assetName = (file) => file.replaceAll(" ", ".");

/**
 * @param {{ version: string, tag: string, repository: string, notes: string, date: string,
 *   files: string[], signatures: Record<string, string> }} release
 */
export function buildManifest({ version, tag, repository, notes, date, files, signatures }) {
  if (tag !== `v${version}`) throw new Error(`The tag is ${tag}, but tauri.conf.json has version ${version}.`);
  const assets = files.map(assetName);
  const signed = new Map(Object.entries(signatures).map(([file, signature]) => [assetName(file), signature]));
  const entries = platforms.map(([platform, ending]) => {
    const matches = assets.filter((name) => name.endsWith(ending));
    if (matches.length !== 1) throw new Error(`${platform}: expected one *${ending}, found ${matches.length}.`);
    const [name] = matches;
    const signature = signed.get(name);
    if (!signature) throw new Error(`${platform}: ${name} has no signature.`);
    const url = `https://github.com/${repository}/releases/download/${tag}/${encodeURIComponent(name)}`;
    return [platform, { signature, url }];
  });
  return { version, notes, pub_date: date, platforms: Object.fromEntries(entries) };
}

function collectSignatures(folder, out) {
  const found = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".sig"));
  if (found.length === 0) throw new Error(`No signatures in ${folder}.`);
  const signatures = found.map((file) => [
    basename(file).slice(0, -".sig".length),
    readFileSync(join(folder, file), "utf8").trim(),
  ]);
  writeFileSync(out, JSON.stringify(Object.fromEntries(signatures), null, 2));
  console.log(`${out}: ${signatures.map(([file]) => file).join(", ")}`);
}

function writeManifest(folder, notesFile) {
  const names = readdirSync(folder);
  const collected = names.filter((name) => /^signatures-.*\.json$/.test(name)).map((name) => join(folder, name));
  const { GITHUB_REF_NAME: tag, GITHUB_REPOSITORY: repository } = process.env;
  if (!tag || !repository) throw new Error("GITHUB_REF_NAME and GITHUB_REPOSITORY must be set.");
  const manifest = buildManifest({
    version: JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).version,
    tag,
    repository,
    notes: readFileSync(notesFile, "utf8").trim(),
    date: new Date().toISOString(),
    files: names,
    signatures: Object.assign({}, ...collected.map((file) => JSON.parse(readFileSync(file, "utf8")))),
  });
  writeFileSync(join(folder, "latest.json"), JSON.stringify(manifest, null, 2));
  for (const file of collected) rmSync(file);
  console.log(JSON.stringify(manifest, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, folder, file] = process.argv.slice(2);
  if (command === "signatures" && folder && file) collectSignatures(folder, file);
  else if (command === "manifest" && folder && file) writeManifest(folder, file);
  else throw new Error("Usage: latest-json.mjs signatures <bundle folder> <out file> | manifest <release folder> <notes file>");
}
