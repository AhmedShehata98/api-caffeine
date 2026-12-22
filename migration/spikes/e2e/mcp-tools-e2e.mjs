// Drives MCP Lab tools in the real Tauri window (WebView2 debug port 9222) against local Supabase and the
// `tools` fixture server: pick a tool, fill the form, call it, confirm a destructive call, use raw JSON.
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

await send("Runtime.enable");
sql("delete from public.mcp_servers where name like 'E2E %'");
await send("Page.reload");
await sleep(3000);
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app", 90000);
await click("nav a", "MCP Lab");
await until(`!!(${find("button", "Add server")}) && !(${find("button", "Add server")}).disabled`, "ready");

await click("button", "Add server");
await fill("Server name", "E2E tools");
await fill("Command", "node");
await fill("Arguments (JSON array)", JSON.stringify([path.join(fixtures, "mcp_peer.mjs"), "--fixture=tools"]));
await click("[role=dialog] button", "Save server");
await dialogGone();
await click("button", "Connect");
await until(text("Allow local server launch?"), "approval");
await click("[role=dialog] button", "Approve and connect");
await until(text("Connection info"), "connected");
console.log("tools view offered:", await evalJs(`!!document.querySelector('[role=radio][value=tools], [role=radio][aria-label=Tools]') || [...document.querySelectorAll('[role=radio]')].some(r=>r.textContent.trim()==='Tools')`));
await click("[role=radio]", "Tools");
await until(text("Select tool"), "tools listed");
const names = await evalJs(`[...(${field("Select tool")}).options].map(o=>o.textContent).filter(Boolean)`);
console.log("tools listed:", JSON.stringify(names));

// Form path: required field is checked before anything is sent.
await choose("Select tool", "echo");
await until(text("Returns its arguments."), "echo picked");
await shot("tools-form");
await callTool();
await sleep(500);
console.log("empty required field refused:", !(await evalJs(text("Result · echo"))));
await typeInto("text *", "hello");
await callTool();
await until(text("Result · echo"), "echo result");
console.log("echo status:", (await evalJs(text("Success"))) ? "Success" : "other");
console.log("echo shows text and structured content:", await evalJs(`${text("hello")} && ${text("Structured content")}`));
console.log("output notice:", await evalJs(`(document.querySelector("section[aria-label='Tool result']")?.innerText ?? "").split("\\n").slice(0,6).join(" | ")`));
await shot("tools-result");
await click("button", "Clear result");
console.log("result cleared:", !(await evalJs(text("Result · echo"))));

// Destructive call asks first.
await choose("Select tool", "wipe");
await until(text("Destructive hint"), "wipe picked");
await callTool();
await until(text("Call destructive tool?"), "confirm");
await shot("tools-confirm");
await click("[role=dialog] button", "Cancel");
await dialogGone();
await sleep(400);
console.log("declined sends nothing:", !(await evalJs(text("Result · wipe"))));
await callTool();
await until(text("Call destructive tool?"), "confirm again");
await click("[role=dialog] button", "Call tool");
await dialogGone();
await until(text("Result · wipe"), "wipe result");
console.log("confirmed call ran: true");

// A tool the form cannot show opens the raw editor.
await choose("Select tool", "raw-only");
await until(text("Needs raw JSON."), "raw-only picked");
console.log("raw reason shown:", await evalJs(`document.querySelector('main').innerText.split("\\n").filter(l=>/schema|keyword|support/i.test(l)).join(" | ")`));
console.log("raw-only form disabled:", await evalJs(`[...document.querySelectorAll('[role=radio]')].find(r=>r.textContent.trim()==='Form')?.disabled === true`));
await shot("tools-raw");

// Tool error result.
await choose("Select tool", "fail");
await callTool();
await until(text("Result · fail"), "fail result");
console.log("tool error shown:", await evalJs(text("Tool error")));

// Leaving the section keeps the draft and the result while connected.
await click("nav a", "Settings");
await click("nav a", "MCP Lab");
await pick("E2E tools");
await click("[role=radio]", "Tools");
await until(text("Result · fail"), "result kept");
console.log("result kept after leaving: true");

await click("[role=radio]", "Settings");
await click("button", "Disconnect");
await until(`!!(${find("button", "Connect")})`, "disconnected");
await pick("E2E tools");
await click("button", "Delete");
await click("[role=dialog] button", "Delete");
await dialogGone();
console.log("rows left:", sql("select count(*) from public.mcp_servers where name like 'E2E %'"));
console.log("page errors:", errors.length ? errors.join(" | ") : "none");
process.exit(0);
