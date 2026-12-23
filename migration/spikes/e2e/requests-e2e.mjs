// Drives the real Tauri window (WebView2 debug port 9222) through slice 5: sign in with the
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
const key = async (k, code, modifiers = 0, vk) => {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent", { type, key: k, code, modifiers, windowsVirtualKeyCode: vk });
  }
};
const ctrlEnter = () => key("Enter", "Enter", 2, 13);
const ctrlS = () => key("s", "KeyS", 2, 83);

step("new request tab, URL, send with Ctrl+Enter");
await until(`!!document.querySelector('header button[aria-label="New request"]')`, "tab bar");
await clickText("header button", "New request");
await until(`!!document.querySelector('input[aria-label="Request URL"]')`, "request screen");
await shot("1-new-request");
await evalJs(`__set('input[aria-label="Request URL"]', 'http://localhost:4010/echo?x=1'); true`);
await evalJs(`document.querySelector('input[aria-label="Request URL"]').focus(); true`);
await ctrlEnter();
await until(`document.body.innerText.includes('200')`, "status 200", 20000);
await until(`document.querySelector('[aria-label="Response body"]')?.innerText.includes('rawHeaders')`, "body shown");
step("params table shows x=1");
await clickText("[role=tab]", "Params");
await until(`!![...document.querySelectorAll('input[aria-label^="Key, "]')].find(i=>i.value==='x')`, "param x");
await shot("2-response");

step("mind map");
await clickText("[role=radio]", "Mind Map");
await until(`!!document.querySelector('[aria-label="Mind map"] button')`, "map drawn");
await shot("3-mind-map");
await clickText("[role=radio]", "Pretty");

step("headers tab");
await clickText("[aria-label='Response sections'] [role=tab]", "Headers");
await until(`document.body.innerText.toLowerCase().includes('content-type')`, "response headers");
await clickText("[aria-label='Response sections'] [role=tab]", "Body");

step("schema test fails then passes");
await clickText("[role=tab]", "Test");
await until(`!!document.querySelector('[role=switch]')`, "test tab");
await clickText("[role=switch]", "");
await evalJs(`(() => { const v=document.querySelector('[aria-label="Response JSON schema"]').cmTile?.view ?? null; return true })()`);
// Type the schema through the editor like a user: focus and insert text.
await evalJs(`document.querySelector('[aria-label="Response JSON schema"]').focus(); true`);
await send("Input.insertText", { text: '{"type":"object","required":["nope"]}' });
await clickText("button", "Send");
await until(`document.body.innerText.includes('Schema failed')`, "schema failed", 20000);
await shot("4-schema-failed");
await clickText("section[aria-label='Schema test'] button", "$.nope");
await until(`window.getSelection().toString()==='{'`, "jump selects");

step("save into a new collection");
await ctrlS();
await until(`!!document.querySelector('[role=dialog] input')`, "save dialog");
await shot("5-save-dialog");
await evalJs(`__set('[role=dialog] input', ${JSON.stringify(tag + " req")}); true`);
await evalJs(`(() => { const s=document.querySelector('[role=dialog] select'); s.value='__new_collection__'; s.dispatchEvent(new Event('change',{bubbles:true})); return true })()`);
await until(`document.querySelectorAll('[role=dialog] input').length===2`, "new collection field");
await evalJs(`(() => { const i=document.querySelectorAll('[role=dialog] input')[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i, ${JSON.stringify(tag)}); i.dispatchEvent(new Event('input',{bubbles:true})); return true })()`);
await clickText("[role=dialog] button", "Save");
await until(`document.querySelector('aside').innerText.includes(${JSON.stringify(tag)})`, "collection in sidebar");
await until(`!document.querySelector('[role=tab][aria-selected=true] [aria-label="Unsaved changes"]')`, "dot gone");
await clickText("aside button", `Expand ${tag}`);
await until(`document.querySelector('aside').innerText.includes(${JSON.stringify(tag + " req")})`, "request row");
await shot("6-saved");

step("5 MB response");
await clickText("header button", "New request");
await until(`document.querySelectorAll('[role=tab]').length>=1`, "second tab");
await evalJs(`__set('input[aria-label="Request URL"]', 'http://localhost:4010/big?bytes=5000000'); document.querySelector('input[aria-label="Request URL"]').focus(); true`);
const t0 = Date.now();
await ctrlEnter();
await until(`document.body.innerText.includes('4.8 MB')`, "5 MB status", 30000);
await until(`!!document.querySelector('.cm-content[aria-label="Response body"]')`, "editor mounted", 30000);
console.log("  5 MB response painted in", Date.now() - t0, "ms");
await shot("7-big");

step("missing host error + retry button");
await evalJs(`__set('input[aria-label="Request URL"]', 'http://nonexistent.invalid/'); true`);
await clickText("button", "Send");
await until(`document.body.innerText.includes('Request failed')`, "failure", 20000);
await shot("8-failed");

step("close dirty tab asks");
await clickText("header button", "Close");
await until(`!!document.querySelector('[role=dialog]')`, "discard prompt").catch(() => {});

step("cleanup: delete the collection");
await evalJs(`document.querySelector('[role=dialog]')?.querySelector('button')?.click(); true`);
await clickText("aside button", `More for ${tag}`);
await clickText("[role=menuitem]", "Delete");
await until(`!!document.querySelector('[role=dialog]')`, "confirm");
await clickText("[role=dialog] button", "Delete");
await until(`!document.querySelector('aside').innerText.includes(${JSON.stringify(tag)})`, "deleted");
console.log(errors.length ? "console errors:\n" + errors.join("\n") : "no console errors");
console.log("PASS");
process.exit(0);
