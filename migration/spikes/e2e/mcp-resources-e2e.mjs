// Drives MCP Lab resources and prompts in the real Tauri window (WebView2 debug port 9222) against local Supabase
// and the `primitives` fixture server: list, page, read, fill a template, complete, get a prompt, follow a link.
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

await send("Runtime.enable");
sql("delete from public.mcp_servers where name like 'E2E %'");
await send("Page.reload");
await sleep(3000);
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app", 90000);
await click("nav a", "MCP Lab");
await until(`!!(${find("button", "Add server")}) && !(${find("button", "Add server")}).disabled`, "ready");

await click("button", "Add server");
await fill("Server name", "E2E primitives");
await fill("Command", "node");
await fill("Arguments (JSON array)", JSON.stringify([path.join(fixtures, "mcp_peer.mjs"), "--fixture=primitives"]));
await click("[role=dialog] button", "Save server");
await dialogGone();
await click("button", "Connect");
await until(text("Allow local server launch?"), "approval");
await click("[role=dialog] button", "Approve and connect");
await until(text("Connection info"), "connected");
const radios = await evalJs(`[...document.querySelectorAll('[role=radio]')].map(r=>r.textContent.trim())`);
console.log("views offered:", JSON.stringify(radios.filter((r) => ["Settings", "Tools", "Prompts", "Resources"].includes(r))));

// Resources: list, page, read.
await click("[role=radio]", "Resources");
await until(text("file:///a.txt"), "resources listed");
console.log("first page:", await evalJs(text("Alpha")), "next page offered:", await evalJs(text("Load next page")));
await click("button", "Load next page");
await until(text("file:///b.bin"), "second page");
await shot("resources-list");
await clickRow("file:///a.txt");
await until(`(${field("Resource URI")}).value === 'file:///a.txt'`, "uri chosen");
await click("button", "Read resource");
await until(text("Read result · file:///a.txt"), "read result");
console.log("text shown:", await evalJs(text("alpha")));
await shot("resources-read");
await click("button", "Clear resource result");
console.log("result cleared:", !(await evalJs(text("Read result"))));

// A binary resource offers Save; the native dialog is not driven here.
await clickRow("file:///b.bin");
await click("button", "Read resource");
await until(text("Read result · file:///b.bin"), "binary result");
console.log("save offered for binary:", await evalJs(`!!(${find("button", "Save resource")})`));
await shot("resources-binary");

// A missing resource shows the server's message and keeps the URI.
await typeInto("Resource URI", "file:///missing");
await click("button", "Read resource");
await until(text("not found"), "read failure");
console.log("failure shown, uri kept:", await values("Resource URI"));

// Template: choose, include a variable, see the URI, ask for suggestions, take one.
await click("[role=radio]", "Templates");
await until(text("file:///{+path}{?q}"), "templates listed");
await clickRow("file:///{+path}{?q}");
await until(text("Template arguments"), "template form");
await evalJs(`(() => { const c=[...document.querySelectorAll('main label')].find(l=>l.textContent.trim()==='Include path').querySelector('input'); c.click(); return true; })()`);
await typeExact("path", "docs");
await until(`(${field("Resource URI")}).value === 'file:///docs'`, "expanded uri");
console.log("expanded:", await values("Resource URI"));
await click("button", "Suggest path");
await until(text("2 suggestions of 2"), "suggestions");
await click("button", "docs2");
await until(`(${field("Resource URI")}).value === 'file:///docs2'`, "suggestion taken");
console.log("suggestion taken:", await values("Resource URI"));
await shot("resources-template");

// Prompts: required argument, completion, result, link into Resources.
await click("[role=radio]", "Prompts");
await until(text("Select prompt"), "prompts listed");
await choose("Select prompt", "greet");
await until(text("Says hello"), "greet picked");
await click("button", "Get prompt");
await until(text("Enter Person"), "required refused").catch(() => {});
console.log("required refused:", await evalJs(text("Enter who.")));
await typeInto("who *", "Ada");
await click("button", "Suggest who");
await until(text("2 suggestions of 2"), "prompt suggestions");
await click("button", "Get prompt");
await until(text("Messages · greet"), "prompt result");
console.log("message shown:", await evalJs(text("Hello Ada")));
await shot("prompts-result");
await click("button", "Clear prompt result");
console.log("prompt cleared:", !(await evalJs(text("Messages · greet"))));

// State kept after leaving the section, dropped on disconnect.
await click("nav a", "Settings");
await click("nav a", "MCP Lab");
await pick("E2E primitives");
await click("[role=radio]", "Resources");
await until(`(${field("Resource URI")}).value === 'file:///docs2'`, "draft kept");
console.log("draft kept after leaving: true");

await click("[role=radio]", "Settings");
await click("button", "Disconnect");
await until(`!!(${find("button", "Connect")})`, "disconnected");
await pick("E2E primitives");
await click("button", "Delete");
await click("[role=dialog] button", "Delete");
await dialogGone();
console.log("rows left:", sql("select count(*) from public.mcp_servers where name like 'E2E %'"));
console.log("page errors:", errors.length ? errors.join(" | ") : "none");
process.exit(0);
