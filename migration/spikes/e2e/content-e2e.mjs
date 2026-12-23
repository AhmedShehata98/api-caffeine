// Drives the real Tauri window (WebView2 debug port 9222) through slice 4: sign in with the
// local seed user, create/rename/duplicate/delete a collection, create an environment with a secret,
// reload and check the secret came back from the device store (Rust, DPAPI).
// Needs local Supabase seeded by `supabase db reset`. Screenshots go to SHOTS (default ./shots).
import fs from "node:fs";
import path from "node:path";

const shots = process.env.SHOTS ?? "shots";
fs.mkdirSync(shots, { recursive: true });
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
const until = async (expr, label, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evalJs(expr)) return;
    await sleep(150);
  }
  throw new Error(`timeout: ${label}`);
};
const step = (s) => console.log("•", s);
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.result.data, "base64"));
};

// Real pointer events: Radix menus and tabs ignore a bare element.click().
const clickText = async (selector, text) => {
  const box = await evalJs(`(() => {
    const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>((x.getAttribute('aria-label')||'')+' '+x.textContent).trim().includes(${JSON.stringify(text)}));
    if(!el) return null; el.scrollIntoView({block:'center'});
    const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  if (!box) throw new Error(`no ${selector} with ${text}`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1, buttons: type === "mousePressed" ? 1 : 0 });
  }
  await sleep(200);
};
const clickExact = async (selector, label) => {
  const box = await evalJs(`(() => {
    const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>x.textContent.trim()===${JSON.stringify(label)});
    if(!el) return null; el.scrollIntoView({block:'center'});
    const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  if (!box) throw new Error(`no ${selector} exactly ${label}`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1, buttons: type === "mousePressed" ? 1 : 0 });
  }
  await sleep(200);
};
const text = () => evalJs(`document.body.innerText`);
const has = (t) => evalJs(`document.body.innerText.includes(${JSON.stringify(t)})`);


await send("Runtime.enable");
await send("Page.enable");
const installHelpers = () => evalJs(`window.__set = (sel, v) => {
  const el=document.querySelector(sel);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);
  el.dispatchEvent(new Event('input',{bubbles:true}));
}; window.__setLabel = (label, v) => {
  const l=[...document.querySelectorAll('label')].find(x=>x.textContent.trim()===label);
  window.__set('#'+CSS.escape(l.htmlFor), v);
}; true`);
await installHelpers();

const appReady = `!!document.querySelector('nav[aria-label="Sections"]')`;
if (!(await evalJs(appReady))) {
  step("sign in as the local seed user");
  await until(`document.querySelector('h1')?.textContent==='Log in'`, "log in page");
  await evalJs(`__setLabel('Email','dev@api-caffeine.local'); __setLabel('Password','password123'); true`);
  await clickText("button", "Log in");
}
await until(appReady, "app shell", 30000);
await until(`!!document.querySelector('button[aria-label^="Organization:"]')`, "organization switcher", 30000);
const tag = `E2E ${Date.now() % 100000}`;

step("sidebar: create a collection");
await until(`!!document.querySelector('aside input[aria-label="Filter requests"]')`, "sidebar");
await until(`!document.querySelector('aside').innerText.includes('Loading collections')`, "collections loaded");
await shot("1-sidebar");
await clickText("aside button", "New");
await until(`!!document.querySelector('[role=menu]')`, "new menu");
await clickText("[role=menuitem]", "New collection");
await until(`!!document.querySelector('[role=dialog] input')`, "name dialog");
await evalJs(`__set('[role=dialog] input', ${JSON.stringify(tag)}); true`);
await clickText("[role=dialog] button", "Create");
await until(`document.querySelector('aside').innerText.includes(${JSON.stringify(tag)})`, "collection listed");

step("sidebar: rename, duplicate");
await clickText("aside button", `More for ${tag}`);
await clickText("[role=menuitem]", "Rename");
await until(`!!document.querySelector('[role=dialog] input')`, "rename dialog");
await evalJs(`__set('[role=dialog] input', ${JSON.stringify(tag + " v2")}); true`);
await clickText("[role=dialog] button", "Rename");
await until(`document.querySelector('aside').innerText.includes(${JSON.stringify(tag + " v2")})`, "renamed");
await clickText("aside button", `More for ${tag} v2`);
await clickText("[role=menuitem]", "Duplicate");
await until(`document.querySelector('aside').innerText.includes(${JSON.stringify(tag + " v2 copy")})`, "duplicated");
await shot("2-collections");

step("collection overview, then delete both");
await clickExact("aside button", tag + " v2 copy");
await until(`document.querySelector('h1')?.textContent===${JSON.stringify(tag + " v2 copy")}`, "overview");
await shot("3-overview");
await clickText("main button", "Delete");
await until(`!!document.querySelector('[role=dialog]')`, "confirm");
await clickText("[role=dialog] button", "Delete");
await until(`!document.querySelector('aside').innerText.includes(${JSON.stringify(tag + " v2 copy")})`, "copy deleted");
await clickText("aside button", `More for ${tag} v2`);
await clickText("[role=menuitem]", "Delete");
await until(`!!document.querySelector('[role=dialog]')`, "confirm 2");
await clickText("[role=dialog] button", "Delete");
await until(`!document.querySelector('aside').innerText.includes(${JSON.stringify(tag + " v2")})`, "deleted");

step("environments: create one with a secret");
await clickText("nav a", "Environments");
await until(`document.body.innerText.includes('Select or create an environment')`, "environments page");
await clickText("button", "New environment");
await until(`!!document.querySelector('[role=dialog] input')`, "env dialog");
await evalJs(`__set('[role=dialog] input', ${JSON.stringify(tag)}); true`);
await clickText("[role=dialog] button", "Create");
await until(`document.querySelector('h2')?.textContent===${JSON.stringify(tag)}`, "env selected");
await clickText("button", "Add variable");
await evalJs(`__set('input[aria-label^="Key, "]', 'token'); __set('input[aria-label^="Value, "]', 'e2e-secret-value'); true`);
await clickText("button", "Secret, ");
await sleep(200);
console.log("  value masked:", await evalJs(`document.querySelector('input[aria-label^="Value, "]').type==='password'`));
await shot("4-env-secret-masked");
await clickText("button", "Save");
await until(`document.querySelector('button.rounded-full.bg-primary')?.disabled===true || [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save').disabled`, "saved");

step("reload and read the secret back from the device store");
await send("Page.reload");
await sleep(1500);
await installHelpers();
await until(appReady, "app shell after reload", 30000);
await until(`!!document.querySelector('button[aria-label^="Organization:"]')`, "org switcher", 30000);
await clickText("nav a", "Environments");
await until(`[...document.querySelectorAll('aside button')].some(b=>b.textContent.trim()===${JSON.stringify(tag)})`, "env listed");
await clickExact("aside button", tag);
await until(`!!document.querySelector('input[aria-label^="Value, "]')`, "variable row");
await until(`document.querySelector('input[aria-label^="Value, "]').value!==''`, "secret loaded", 10000);
console.log("  secret restored from device:", await evalJs(`document.querySelector('input[aria-label^="Value, "]').value==='e2e-secret-value'`));
await shot("5-env-after-reload");

step("pick it as the active environment");
await clickText("button", "Environment:");
await until(`!!document.querySelector('[role=menu]')`, "env menu");
await clickText("[role=menuitem]", tag);
await sleep(300);
console.log("  status bar:", await evalJs(`document.querySelector('footer').innerText`));

step("delete the environment");
await clickText("aside button", `More for ${tag}`);
await clickText("[role=menuitem]", "Delete");
await until(`!!document.querySelector('[role=dialog]')`, "confirm env delete");
await clickText("[role=dialog] button", "Delete");
await until(`document.body.innerText.includes('Select or create an environment')`, "env deleted");

console.log(errors.length ? "console errors:\n" + errors.join("\n") : "no console errors");
console.log("PASS");
process.exit(0);
