// Runs axe-core (WCAG A/AA, with colour contrast) in the real Tauri window on each section, in dark and light.
// Run from the repo root with the dev app up and signed in. Prints rule, impact and a short selector per node, never page text.
import fs from "node:fs";
import path from "node:path";

const axeSource = fs.readFileSync(path.resolve("node_modules/axe-core/axe.min.js"), "utf8");
const pages = await (await fetch("http://127.0.0.1:9222/json")).json();
const ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && waiting.has(d.id)) waiting.get(d.id)(d);
};
const send = (method, params = {}) =>
  new Promise((res) => {
    const n = ++id;
    waiting.set(n, res);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evalJs = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description));
  return r.result.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (expr, label, ms = 90000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evalJs(expr)) return;
    await sleep(200);
  }
  throw new Error(`timeout: ${label}`);
};

await send("Runtime.enable");
await send("Page.reload");
await sleep(3000);
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app");
await evalJs(axeSource);

const theme = () => evalJs(`document.documentElement.dataset.theme`);
const toggle = async () => {
  await evalJs(`document.querySelector('nav[aria-label="Sections"] button[aria-label^="Switch to"]').click()`);
  await sleep(500);
};
const sections = ["Collections", "Environments", "Pipelines", "MCP Lab", "Settings"];
const found = new Map();
const scan = async (name, label) => {
  const violations = await evalJs(`axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
    .then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target.join(' ').slice(0,90))})))`);
  for (const v of violations) {
    const key = `${v.id} (${v.impact})`;
    const list = found.get(key) ?? [];
    list.push(`${name}/${label}: ${v.nodes.slice(0, 3).join(" | ")}${v.nodes.length > 3 ? ` +${v.nodes.length - 3}` : ""}`);
    found.set(key, list);
  }
  console.log(`${name} ${label}: ${violations.length} rules failed`);
};
const press = async (selector, text) => {
  await evalJs(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>(x.getAttribute('aria-label')||x.textContent).trim().includes(${JSON.stringify(text)}))?.click()`);
  await sleep(700);
};
for (let pass = 0; pass < 2; pass++) {
  const name = await theme();
  for (const section of sections) {
    await evalJs(`[...document.querySelectorAll('nav[aria-label="Sections"] a')].find(a=>a.textContent.trim()===${JSON.stringify(section)}).click()`);
    await sleep(1500);
    const violations = await evalJs(`axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
      .then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target.join(' ').slice(0,90))})))`);
    for (const v of violations) {
      const key = `${v.id} (${v.impact})`;
      const list = found.get(key) ?? [];
      list.push(`${name}/${section}: ${v.nodes.slice(0, 3).join(" | ")}${v.nodes.length > 3 ? ` +${v.nodes.length - 3}` : ""}`);
      found.set(key, list);
    }
    console.log(`${name} ${section}: ${violations.length} rules failed`);
  }
  // A request tab, and the dialogs people meet first.
  await evalJs(`[...document.querySelectorAll('nav[aria-label="Sections"] a')].find(a=>a.textContent.trim()==='Collections').click()`);
  await sleep(1000);
  await press("main button", "New request");
  await scan(name, "request screen");
  await press("button", "Close Untitled request");
  await sleep(500);
  await press("main button", "cURL / Postman").catch(() => {});
  await scan(name, "import dialog");
  await evalJs(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  await sleep(500);
  if (pass === 0) await toggle();
}
await toggle();
console.log("---");
for (const [rule, where] of found) console.log(rule, "\n  " + where.join("\n  "));
if (found.size === 0) console.log("no violations");
process.exit(0);
