// Drives the MCP Lab monitor in the real Tauri window (WebView2 debug port 9222) against local Supabase and the
// `startup` fixture server (no capabilities, a stderr line and a stray stdout line): Protocol and Console views, pairing, filter, clear, pin and export.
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
const sql = (q) => execSync(`docker exec supabase_db_api_caffeine psql -U postgres -tAc "${q}"`).toString().trim();
const dialogGone = () => until(noDialog, "dialog closed");
const pick = async (name) => {
  const item = `document.querySelector('aside button[title=${JSON.stringify(name)}]')`;
  await until(`!!${item}`, name);
  await evalJs(`${item}.click()`);
  await sleep(250);
};
const field = (label) => `[...document.querySelectorAll('main label')].find(l=>l.textContent.trim().startsWith(${JSON.stringify(label)}))?.control ?? [...document.querySelectorAll('main label')].find(l=>l.textContent.trim().startsWith(${JSON.stringify(label)}))?.querySelector('input,select')`;
const choose = async (label, value) => {
  await until(`!!(${field(label)})`, `field ${label}`);
  await evalJs(`(() => { const el=${field(label)};
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  await sleep(400);
};
const typeInto = async (label, value) => {
  await until(`!!(${field(label)})`, `field ${label}`);
  await evalJs(`(() => { const el=${field(label)}; el.focus(); el.select(); return true; })()`);
  await send("Input.insertText", { text: value });
  await sleep(200);
};
const callTool = () => click("button", "Call tool");

/** List rows hold several lines of text in one button, so they are found by what they contain. */
const clickRow = async (part) => {
  const row = `[...document.querySelectorAll('main ul button')].find(b=>b.textContent.includes(${JSON.stringify(part)}))`;
  await until(`!!(${row})`, `row ${part}`);
  const box = await center(row, `row ${part}`);
  await mouse("mouseMoved", box);
  await mouse("mousePressed", box, true);
  await mouse("mouseReleased", box);
  await sleep(300);
};
/** A field whose label is exactly `label`, so "path" is not "path type". */
const typeExact = async (label, value) => {
  const el = `[...document.querySelectorAll('main label')].find(l=>l.textContent.trim()===${JSON.stringify(label)})?.control`;
  await until(`!!(${el})`, `field ${label}`);
  await evalJs(`(() => { const el=${el}; el.focus(); el.select(); return true; })()`);
  await send("Input.insertText", { text: value });
  await sleep(200);
};
const viewPart = (label) => `[...document.querySelectorAll('main label')].find(l=>l.textContent.trim().startsWith(${JSON.stringify(label)}))`;
const values = (part) => evalJs(`(${field(part)}).value`);


const rowTitles = () => evalJs(`[...document.querySelectorAll('main ul button .truncate.text-sm')].map(e=>e.textContent)`);

await send("Runtime.enable");
sql("delete from public.mcp_servers where name like 'E2E %'");
await send("Page.reload");
await sleep(3000);
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app", 90000);
await click("nav a", "MCP Lab");
await until(`!!(${find("button", "Add server")}) && !(${find("button", "Add server")}).disabled`, "ready");

await click("button", "Add server");
await fill("Server name", "E2E monitor");
await fill("Command", "node");
await fill("Arguments (JSON array)", JSON.stringify([path.join(fixtures, "mcp_peer.mjs"), "--fixture=startup"]));
await click("[role=dialog] button", "Save server");
await dialogGone();
await click("button", "Connect");
await until(text("Allow local server launch?"), "approval");
await click("[role=dialog] button", "Approve and connect");
await until(text("Connection info"), "connected");
const radios = await evalJs(`[...document.querySelectorAll('[role=radio]')].map(r=>r.textContent.trim())`);
console.log("views offered:", JSON.stringify(radios.filter((r) => ["Protocol", "Console", "Network"].includes(r))));

// Protocol: rows, pairing, detail.
await click("[role=radio]", "Protocol");
await until(text("captures"), "protocol list");
await until(`document.body.textContent.includes('initialize')`, "handshake kept");
const titles = await rowTitles();
console.log("rows:", titles.length, "handshake first:", titles[0]);
console.log("warning captured:", titles.some((t) => t.startsWith("Protocol warning")));
await shot("monitor-protocol");
await clickRow("initialize · id 1");
await until(text("View paired frame"), "paired detail");
console.log("detail shows capture:", await evalJs(text("Sanitized capture")));
await click("button", "View paired frame");
await sleep(400);
console.log("paired frame opened:", await evalJs(text("Capture #")));
await shot("monitor-detail");

// Filter, then direction.
await typeInto("Filter captures", "initialize");
await sleep(500);
const filtered = await rowTitles();
console.log("filtered rows:", filtered.length, "all match:", filtered.every((t) => t.includes("initialize")));
await typeInto("Filter captures", "");
await sleep(400);
await evalJs(`(() => { const el=document.querySelector('main select[aria-label="Frame kind"]');
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,'response');
  el.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
await sleep(500);
const responses = await rowTitles();
console.log("response rows:", responses.length, "all responses:", responses.every((t) => t.includes("response") || t.startsWith("←")));
await evalJs(`(() => { const el=document.querySelector('main select[aria-label="Frame kind"]');
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,'');
  el.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);

// Export: copied, or shown when the page cannot write the clipboard.
await click("button", "Copy filtered sanitized JSON export");
await until(`${text("Sanitized JSON export copied to clipboard.")} || ${text("Sanitized JSON export ready to copy.")}`, "export result");
console.log("export copied:", await evalJs(text("export copied to clipboard")));
await click("button", "Clear export");

// Pin survives leaving the view. A pin left by an earlier run is taken off first.
if (await evalJs(`!!(${find("button", "Unpin monitor")})`)) await click("button", "Unpin monitor");
await click("button", "Pin monitor");
await until(`!!(${find("button", "Unpin monitor")})`, "pinned");
console.log("pinned:", true);

// Console: the server's stderr.
await click("[role=radio]", "Console");
await until(text("startup"), "console line");
console.log("console line shown:", await evalJs(text("startup")));
await shot("monitor-console");

// Clear one list; the other keeps its captures.
await click("button", "Clear captures");
await until(text("No captures yet."), "cleared");
await click("[role=radio]", "Protocol");
await until(text("initialize"), "protocol kept");
console.log("clear is per list:", true);

// Unpin, then disconnect: the views go away.
await click("button", "Unpin monitor");
await click("[role=radio]", "Settings");
await click("button", "Disconnect");
await until(`!!(${find("button", "Connect")})`, "disconnected");
await pick("E2E monitor");
console.log("monitor views gone:", !(await evalJs(`!!(${find("[role=radio]", "Protocol")})`)));
await click("button", "Delete");
await click("[role=dialog] button", "Delete");
await dialogGone();
console.log("rows left:", sql("select count(*) from public.mcp_servers where name like 'E2E %'"));
console.log("page errors:", errors.length ? errors.join(" | ") : "none");
process.exit(0);
