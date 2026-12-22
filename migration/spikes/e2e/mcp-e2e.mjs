// Drives MCP Lab in the real Tauri window (WebView2 debug port 9222) against local Supabase:
// add a local server, approve its launch, connect, disconnect, connect an HTTP server, delete.
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const shots = process.env.SHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });
const pages = await (await fetch("http://127.0.0.1:9222/json")).json();
const ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
const errors = [];
let dragData = null;
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && waiting.has(d.id)) waiting.get(d.id)(d);
  if (d.method === "Input.dragIntercepted") dragData = d.params.data;
  if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? "exception");
  if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
};
const send = (method, params = {}) =>
  new Promise((res) => {
    const n = ++id;
    waiting.set(n, res);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evalJs = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails));
  return r.result.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (expr, label, ms = 30000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evalJs(expr)) return;
    await sleep(150);
  }
  throw new Error(`timeout: ${label}`);
};
// The element whose label (or text) is, or starts with, `text`.
const find = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>{
  const t=(x.getAttribute('aria-label')||x.textContent).trim(); return t===${JSON.stringify(text)}||t.startsWith(${JSON.stringify(text)}+' ');})`;
const center = async (expr, label) => {
  const box = await evalJs(`(() => { const el=${expr}; if(!el) return null; el.scrollIntoView({block:'nearest'});
    const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  if (!box) throw new Error(`no ${label}`);
  return box;
};
const mouse = (type, box, pressed) =>
  send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1, buttons: pressed ? 1 : 0 });
const click = async (selector, text) => {
  await until(`!!(${find(selector, text)})`, `${selector} ${text}`);
  const box = await center(find(selector, text), `${selector} ${text}`);
  await mouse("mouseMoved", box);
  await mouse("mousePressed", box, true);
  await mouse("mouseReleased", box);
  await sleep(250);
};
const type = (value) =>
  evalJs(`(() => { const el=document.querySelector('[role=dialog] input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
const noDialog = `!document.querySelector('[role=dialog]')`;
const text = (part) => `document.body.textContent.includes(${JSON.stringify(part)})`;
const shot = async (name) => {
  if (!shots) return;
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.result.data, "base64"));
};
const top = `[...document.querySelectorAll('[role=dialog]')].at(-1)`;
const control = (label) => `(${top}?.querySelector(${JSON.stringify(`[aria-label="${label}"]`)}) ||
  [...(${top}?.querySelectorAll('label')??[])].find(l=>l.textContent.trim().startsWith(${JSON.stringify(label)}))?.querySelector('input,select,textarea'))`;
/** Replaces a field's value the way typing does. */
const fill = async (label, value) => {
  await until(`!!(${control(label)})`, `field ${label}`);
  const isSelect = await evalJs(`${control(label)}.tagName === 'SELECT'`);
  if (isSelect) {
    await evalJs(`(() => { const el=${control(label)};
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  } else {
    await evalJs(`(() => { const el=${control(label)}; el.focus(); el.select(); return true; })()`);
    await send("Input.insertText", { text: value });
  }
  await sleep(150);
};

const fixtures = path.resolve(import.meta.dirname, "../../../tauri/src-tauri/crates/core/tests/fixtures");
const secret = "e2e-canary-value";
// Only the fixture servers: other node processes come and go.
const nodes = () =>
  Number(
    execSync(
      `powershell -NoProfile -Command "@(Get-CimInstance Win32_Process | Where-Object CommandLine -match 'mcp_peer[.]mjs').Where({ $_.Name -eq 'node.exe' }).Count"`,
    )
      .toString()
      .trim(),
  );
const sql = (q) => execSync(`docker exec supabase_db_api_caffeine psql -U postgres -tAc "${q}"`).toString().trim();
const dialogGone = () => until(noDialog, "dialog closed");
const pick = async (name) => {
  const item = `document.querySelector('aside button[title=${JSON.stringify(name)}]')`;
  await until(`!!${item}`, name);
  await evalJs(`${item}.click()`);
  await sleep(250);
};
const remove = async (name) => {
  await pick(name);
  await click("button", "Delete");
  await click("[role=dialog] button", "Delete");
  await dialogGone();
  await until(`![...document.querySelectorAll('aside li button')].some(b=>b.title===${JSON.stringify(name)})`, `${name} removed`);
};

await send("Runtime.enable");
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app", 90000);
await click("nav a", "MCP Lab");
await until(`!!(${find("button", "Add server")}) && !(${find("button", "Add server")}).disabled`, "ready");
const before = nodes();

await click("button", "Add server");
await fill("Server name", "E2E stdio");
await fill("Command", "node");
await fill("Arguments (JSON array)", JSON.stringify([path.join(fixtures, "mcp_peer.mjs"), "--fixture=basic"]));
await click("[role=dialog] button", "Add variable");
await fill("Environment variables key", "MCP_TEST_SECRET");
await fill("Environment variables secret value", secret);
await shot("dialog");
await click("[role=dialog] button", "Save server");
await dialogGone();
await until(text("0 missing on this device"), "secret stored");
const row = sql("select env::text || args::text from public.mcp_servers where name = 'E2E stdio'");
console.log("database row holds the secret:", row.includes(secret));
console.log("started by saving:", nodes() - before);

await click("button", "Connect");
await until(text("Allow local server launch?"), "approval");
console.log("started before approval:", nodes() - before);
await shot("approval");
await click("[role=dialog] button", "Cancel");
await dialogGone();
await click("button", "Connect");
await until(text("Allow local server launch?"), "approval again");
await click("[role=dialog] input[type=checkbox]", "");
await click("[role=dialog] button", "Approve and connect");
await until(text("Connection info"), "connected");
console.log("running after connect:", nodes() - before);
await shot("connected");
// EXIT=1: close the window with a server still running, and stop there.
if (process.env.EXIT) {
  send("Runtime.evaluate", { expression: "window.__TAURI_INTERNALS__.invoke('plugin:window|destroy', { label: 'main' })" });
  await sleep(4000);
  console.log("running after app exit:", nodes() - before);
  sql("delete from public.mcp_servers where name = 'E2E stdio'");
  process.exit(0);
}
await click("button", "Disconnect");
await until(`!!(${find("button", "Connect")})`, "disconnected");
await sleep(1000);
console.log("running after disconnect:", nodes() - before);

await click("button", "Connect");
await until(text("Connection info"), "remembered approval");
console.log("remembered approval used: true");
// Leaving the section keeps the session; reloading the webview ends it.
await click("nav a", "Settings");
await click("nav a", "MCP Lab");
await pick("E2E stdio");
await until(text("Connection info"), "still connected");
await send("Page.reload");
await sleep(3000);
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "reloaded", 60000);
await sleep(1500);
console.log("running after reload:", nodes() - before);

const peer = spawn("node", [path.join(fixtures, "mcp_http_peer.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
const line = await new Promise((r) => peer.stdout.once("data", (d) => r(d.toString().trim())));
console.log("http peer says:", line);
await click("nav a", "MCP Lab");
await until(`!!(${find("button", "Add server")}) && !(${find("button", "Add server")}).disabled`, "ready again");
await click("button", "Add server");
await fill("Server name", "E2E http");
await fill("Transport", "http");
await fill("Server URL", `http://127.0.0.1:${line}/mcp`);
await click("[role=dialog] button", "Save server");
await dialogGone();
await click("button", "Connect");
await until(text("Connection info"), "http connected");
console.log("http connected without approval:", !(await evalJs(text("Allow local server launch?"))));
await shot("http");
await click("button", "Disconnect");
await until(`!!(${find("button", "Connect")})`, "http disconnected");
peer.kill();

await remove("E2E http");
await remove("E2E stdio");
console.log("rows left:", sql("select count(*) from public.mcp_servers where name like 'E2E %'"));
console.log("errors:", errors.length ? errors : "none");
ws.close();
