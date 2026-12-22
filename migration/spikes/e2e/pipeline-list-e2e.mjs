// Drives the Pipelines screen in the real Tauri window (WebView2 debug port 9222) against
// local Supabase: create blank, rename, duplicate, delete. Expects the signed-in app (run
// content-e2e.mjs or pipeline-saved-e2e.mjs first). Removes what it made.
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
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && waiting.has(d.id)) waiting.get(d.id)(d);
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
// Real pointer events: Radix menus ignore a bare element.click().
const click = async (selector, text) => {
  const box = await evalJs(`(() => {
    const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>(x.getAttribute('aria-label')||x.textContent.trim())===${JSON.stringify(text)});
    if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  if (!box) throw new Error(`no ${selector} ${text}`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1, buttons: type === "mousePressed" ? 1 : 0 });
  }
  await sleep(250);
};
const type = (value) =>
  evalJs(`(() => { const el=document.querySelector('[role=dialog] input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
const listed = (name) => `[...document.querySelectorAll('aside button')].some(b=>b.textContent.trim()===${JSON.stringify(name)})`;
const noDialog = `!document.querySelector('[role=dialog]')`;
const shot = async (name) => {
  if (!shots) return;
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.result.data, "base64"));
};

await send("Runtime.enable");
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app", 90000);
await click("nav a", "Pipelines");
await until(`!!document.querySelector('button[aria-label="Create pipeline"]')`, "pipelines screen");
const tag = `E2E pipe ${Date.now() % 100000}`;

console.log("• create");
await click("aside button", "Create pipeline");
await until(`!!document.querySelector('[role=dialog] input')`, "create dialog");
await type(tag);
await shot("1-create");
await click("[role=dialog] button", "Create");
await until(`${noDialog} && ${listed(tag)} && document.querySelector('section h2')?.textContent===${JSON.stringify(tag)}`, "created and selected");

console.log("• rename");
await click("aside button", `Actions for ${tag}`);
await click("[role=menuitem]", "Rename");
await until(`!!document.querySelector('[role=dialog] input')`, "rename dialog");
await type(`${tag} v2`);
await click("[role=dialog] button", "Rename");
await until(`${noDialog} && ${listed(`${tag} v2`)}`, "renamed");

console.log("• duplicate");
await click("aside button", `Actions for ${tag} v2`);
await click("[role=menuitem]", "Duplicate");
await until(listed(`${tag} v2 copy`), "duplicated");
await shot("2-list");

console.log("• delete both");
for (const name of [`${tag} v2 copy`, `${tag} v2`]) {
  await click("aside button", `Actions for ${name}`);
  await click("[role=menuitem]", "Delete");
  await until(`!!document.querySelector('[role=dialog]')`, "confirm");
  await click("[role=dialog] button", "Delete");
  await until(`${noDialog} && !${listed(name)}`, "deleted");
}

console.log(errors.length ? "console errors:\n" + errors.join("\n") : "no console errors");
console.log("PASS");
process.exit(0);
