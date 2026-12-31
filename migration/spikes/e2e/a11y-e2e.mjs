// Runs axe-core (WCAG 2.2 A/AA, with colour contrast) in the real Tauri window on each section and its main dialogs, in dark and light.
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
  const violations = await evalJs(`axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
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
  const go = async (section) => {
    await evalJs(`[...document.querySelectorAll('nav[aria-label="Sections"] a')].find(a=>a.textContent.trim()===${JSON.stringify(section)}).click()`);
    await sleep(1500);
  };
  const escape = async () => {
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(500);
  };
  for (const section of sections) {
    await go(section);
    await scan(name, section);
  }
  // The dialogs that need no saved data.
  for (const [section, button, label] of [
    ["Collections", "cURL / Postman", "import dialog"],
    ["Environments", "New environment", "new environment dialog"],
    ["Pipelines", "Create pipeline", "new pipeline dialog"],
    ["MCP Lab", "Add server", "add server dialog"],
  ]) {
    await go(section);
    await press("main button", button);
    await until(`!!document.querySelector('[role=dialog]')`, label, 5000);
    await scan(name, label);
    await escape();
  }
  // Streaming shows only in development builds.
  if (await evalJs(`[...document.querySelectorAll('nav[aria-label="Sections"] a')].some(a=>a.textContent.trim()==='Streaming')`)) {
    await go("Streaming");
    await scan(name, "Streaming");
    await press("button", "AI answer");
    await until(`[...document.querySelectorAll('button')].some(x=>x.textContent.trim()==='Connect again')`, "practice answer", 20000);
    await scan(name, "stream answer");
    for (const [button, label] of [["Set up", "stream setup"], ["Fields", "stream fields"]]) {
      await press("button", button);
      await sleep(400);
      await scan(name, label);
    }
    for (const preview of ["Notifications", "Live values"]) {
      await press("button", preview);
      await sleep(400);
      await scan(name, `stream ${preview}`);
    }
    await press("button", "All connections");
    await press('nav[aria-label="Protocols"] button', "WebSocket");
    await scan(name, "WebSocket home");
    await press("main button", "New connection");
    await scan(name, "WebSocket setup");
    await press("button", "All connections");
    // The composer and Flow are there once a connection has messages.
    await press("main button", "Chat");
    await until(`!![...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Send a raw message')`, "practice chat", 20000);
    await press("button", "Send a raw message");
    await scan(name, "WebSocket chat, Flow and composer");
    await press("button", "Set up");
    await press("button", "Participants");
    await press("button", "Add participant");
    await press("button", "Add participant");
    await press("button", "Reconnect to apply");
    await press("button", "Set up");
    await sleep(1500);
    await scan(name, "Flow with two participants");
    // Release 3: checks, failure tests, and what the "More" menu does with a session.
    await evalJs(`[...document.querySelectorAll('[role=tab]')].find(x=>x.textContent.startsWith('Checks'))?.focus()`);
    await until(`!!document.querySelector('[aria-label="Add a check"]')`, "checks tab", 5000);
    await scan(name, "checks");
    // Radix menus open on a key, not on a synthetic click.
    const menu = async (button, label) => {
      await evalJs(`[...document.querySelectorAll('main button')].find(x=>(x.getAttribute('aria-label')||x.textContent).trim().startsWith(${JSON.stringify(button)}))?.focus()`);
      for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined });
      await until(`!!document.querySelector('[role=menu]')`, label, 5000);
      await scan(name, label);
    };
    await menu("Test a failure", "failure tests menu");
    await escape();
    await menu("More for", "connection menu");
    await press("[role=menuitem]", "Export session");
    await until(`!!document.querySelector('[role=dialog], [role=alertdialog]')`, "export question", 5000);
    await scan(name, "export question");
    await escape();
    await press("button", "Disconnect");
    await press("button", "All connections");
    await press('nav[aria-label="Protocols"] button', "SSE");
  }
  await go("Collections");
  await press("main button", "New request");
  // An empty workspace names its button for the kind of request.
  await press("main button", "New HTTP request");
  await until(`!!document.querySelector('[aria-label="Request URL"]')`, "request screen", 5000);
  for (const tab of ["Params", "Headers", "Auth", "Body", "Test"]) {
    await evalJs(`[...document.querySelectorAll('[aria-label="Request sections"] [role=tab]')].find(x=>x.textContent.startsWith(${JSON.stringify(tab)}))?.focus()`);
    await sleep(400);
    await scan(name, `request ${tab}`);
  }
  await press("button", "Close Untitled request");
  if (pass === 0) await toggle();
}
await toggle();
console.log("---");
for (const [rule, where] of found) console.log(rule, "\n  " + where.join("\n  "));
if (found.size === 0) console.log("no violations");
process.exit(0);
