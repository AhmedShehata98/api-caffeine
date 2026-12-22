// Drives the real Tauri window (WebView2 debug port 9222) through slice 3b: sign in with the
// local seed user, switch organization and project, open organization settings and each tab.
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
const text = () => evalJs(`document.body.innerText`);
const has = (t) => evalJs(`document.body.innerText.includes(${JSON.stringify(t)})`);

await send("Runtime.enable");
await send("Page.enable");
await evalJs(`window.__set = (label, v) => {
  const l=[...document.querySelectorAll('label')].find(x=>x.textContent.trim()===label);
  const el=document.getElementById(l.htmlFor);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);
  el.dispatchEvent(new Event('input',{bubbles:true}));
}; true`);

if (!(await evalJs(`!!document.querySelector('nav[aria-label="Sections"]')`))) {
  step("sign in as the local seed user");
  await until(`document.querySelector('h1')?.textContent==='Log in'`, "log in page");
  await evalJs(`__set('Email','dev@api-caffeine.local'); __set('Password','password123'); true`);
  await clickText("button", "Log in");
}
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "app shell", 30000);
await until(`!!document.querySelector('button[aria-label^="Organization:"]')`, "organization switcher", 30000);
step("top bar: " + (await evalJs(`document.querySelector('button[aria-label^="Organization:"]').getAttribute('aria-label')`)));
await shot("1-topbar");

if (process.env.ORG) {
  step(`switch to ${process.env.ORG}`);
  await clickText("button", "Organization:");
  await until(`!!document.querySelector('[role=menu]')`, "menu");
  await clickText("[role=menuitem]", process.env.ORG);
  await until(`document.querySelector('button[aria-label^="Organization:"]').getAttribute('aria-label').includes(${JSON.stringify(process.env.ORG)})`, "switched");
  await sleep(800);
}
step("open the organization menu");
await clickText("button", "Organization:");
await until(`!!document.querySelector('[role=menu]')`, "menu");
await shot("2-org-menu");
console.log("  menu:", (await evalJs(`[...document.querySelectorAll('[role=menuitem]')].map(x=>x.textContent.trim()).join(' | ')`)));
await clickText("[role=menuitem]", "Organization settings");
await until(`document.querySelector('h1')?.textContent==='Organization settings'`, "settings page");
await shot("3-overview");

for (const tab of ["Members", "Teams", "Projects", "Audit log"]) {
  if (tab === "Audit log" && !(await has("Audit log"))) {
    step("no audit tab for this organization (personal or not admin)");
    continue;
  }
  step(`tab ${tab}`);
  await clickText("[role=tab]", tab);
  await sleep(1200);
  await shot(`4-${tab.toLowerCase().replace(" ", "-")}`);
}

step("join dialog");
await clickText("button", "Organization:");
await until(`!!document.querySelector('[role=menu]')`, "menu");
await clickText("[role=menuitem]", "Join with invitation link");
await until(`!!document.querySelector('[role=dialog]')`, "join dialog");
await shot("5-join");
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await sleep(300);

console.log(errors.length ? "console errors:\n" + errors.join("\n") : "no console errors");
console.log("PASS");
process.exit(0);
