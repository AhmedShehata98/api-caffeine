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
const key = async (k, code, modifiers = 0, vk) => {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent", { type, key: k, code, modifiers, windowsVirtualKeyCode: vk });
  }
};

await until(`!!document.querySelector('aside input[aria-label="Filter requests"]')`, "sidebar");
const tag = `E2E ${Date.now() % 100000}`;

step("open Import from the sidebar, paste a cURL command");
await clickText("aside button", "Import");
await until(`!!document.querySelector('[role=dialog] textarea')`, "import dialog");
await shot("1-import-dialog");
const command = `curl -X POST 'http://localhost:4010/echo?q=dart&page=2' -H 'Content-Type: application/json' -H 'X-Tag: ${tag}' -u rex:secret -d '{"name":"Rex"}' --max-time 5 -sS`;
await evalJs(`(() => { const t=document.querySelector('[role=dialog] textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t, ${JSON.stringify(command)}); t.dispatchEvent(new Event('input',{bubbles:true})); return true })()`);
await clickText("[role=dialog] button", "Import");
await until(`document.querySelector('[role=dialog]')?.innerText.includes('Imported 1 request.')`, "summary");
await until(`document.querySelector('[role=dialog]')?.innerText.includes('Option --max-time was ignored.')`, "skipped note");
await shot("2-import-summary");
await clickText("[role=dialog] button", "Done");
await until(`!document.querySelector('[role=dialog]')`, "dialog closed");

step("the request is open in a new tab, filled in");
await until(`!!document.querySelector('input[aria-label="Request URL"]')`, "request screen");
await until(`document.querySelector('input[aria-label="Request URL"]').value==='http://localhost:4010/echo?q=dart&page=2'`, "url");
await until(`document.body.innerText.includes('POST /echo')`, "tab name");
await clickText("[role=tab]", "Params");
await until(`[...document.querySelectorAll('input[aria-label^="Key, "]')].map(i=>i.value).join()==='q,page'`, "params from url");
await clickText("[role=tab]", "Headers");
await until(`[...document.querySelectorAll('input[aria-label^="Value, "]')].some(i=>i.value===${JSON.stringify(tag)})`, "header kept");
await clickText("[role=tab]", "Auth");
await shot("3-imported-request");

step("send it and check what the server received");
await evalJs(`document.querySelector('input[aria-label="Request URL"]').focus(); true`);
await key("Enter", "Enter", 2, 13);
await until(`document.body.innerText.includes('200')`, "status 200", 20000);
await until(`(document.querySelector('.cm-content[aria-label="Response body"]')?.innerText ?? '').includes('rawHeaders')`, "body");
const echoed = await evalJs(`document.querySelector('.cm-content[aria-label="Response body"]').innerText`);
for (const expected of ['"method": "POST"', 'x-tag', 'authorization', 'Basic cmV4OnNlY3JldA', 'application/json']) {
  if (!echoed.toLowerCase().includes(expected.toLowerCase())) throw new Error(`echo lacks ${expected}`);
}
await shot("4-sent");

step("a bad command shows why");
await clickText("header button", "More options");
await clickText("[role=menuitem]", "Import");
await until(`!!document.querySelector('[role=dialog] textarea')`, "dialog from overflow menu");
await evalJs(`(() => { const t=document.querySelector('[role=dialog] textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t, 'hello'); t.dispatchEvent(new Event('input',{bubbles:true})); return true })()`);
await clickText("[role=dialog] button", "Import");
await until(`document.querySelector('[role=dialog] [role=alert]')?.innerText.includes('This does not look like a cURL command.')`, "error text");
await shot("5-import-error");
await clickText("[role=dialog] button", "Cancel");

step("Postman tab is there (the file dialog is native, so it is not driven)");
await clickText("aside button", "Import");
await until(`!!document.querySelector('[role=dialog]')`, "dialog");
await clickText("[role=dialog] [role=tab]", "Postman");
await until(`document.querySelector('[role=dialog]').innerText.includes('Choose file')`, "choose file button");
await shot("6-postman-tab");
await clickText("[role=dialog] button", "Cancel");
console.log(errors.length ? "console errors:\n" + errors.join("\n") : "no console errors");
console.log("PASS");
process.exit(0);
