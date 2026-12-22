// Stands in for an MCP server that starts a helper process (e.g. `npx` -> `node`).
// usage: node tree.mjs <pids-file> [exit-on-eof]
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [, , out, mode] = process.argv;
const grandchild = spawn(process.execPath, [fileURLToPath(new URL("./sleeper.mjs", import.meta.url))], {
  stdio: "ignore",
  // libuv puts every non-detached child of a Node process in a kill-on-close job on
  // Windows, so without this the helper would die with its parent and prove nothing.
  // On Unix, "detached" would start a new session and escape the group kill, so skip it.
  detached: process.platform === "win32",
  windowsHide: true,
});
grandchild.unref();
writeFileSync(out, `${process.pid} ${grandchild.pid}`);
process.stdin.resume();
if (mode === "exit-on-eof") {
  // Polite server: leaves when stdin closes, but forgets its helper.
  process.stdin.on("end", () => process.exit(0));
} else {
  setInterval(() => {}, 1000);
}
