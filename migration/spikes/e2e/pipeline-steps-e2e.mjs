// Drives the pipeline step editor and the sidebar entries in the real Tauri window
// (WebView2 debug port 9222) against local Supabase. Expects the signed-in app (run
// content-e2e.mjs or pipeline-saved-e2e.mjs first). Seeds one collection and removes
// everything it made. Drag-and-drop uses DevTools drag events, not a physical mouse.
import { execFileSync } from "node:child_process";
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
const names = `[...document.querySelectorAll('ol[aria-label="Steps"] > li button[aria-current] > span:first-child')].map(x=>x.textContent)`;
const stepsAre = (want) => until(`JSON.stringify(${names})===${JSON.stringify(JSON.stringify(want))} && !document.body.textContent.includes('Saving…') && !document.body.textContent.includes('Unsaved changes')`, `steps ${want}`);
const text = (part) => `document.body.textContent.includes(${JSON.stringify(part)})`;
const shot = async (name) => {
  if (!shots) return;
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.result.data, "base64"));
};
const stepMenu = async (step, item) => {
  await click("button", `Actions for step ${step}`);
  await click("[role=menuitem]", item);
};

await send("Runtime.enable");
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app", 90000);
await until(`!!document.querySelector('button[aria-label^="Organization:"]')`, "organization switcher");
const tag = `E2E pipe ${Date.now() % 100000}`;
let failed = false;
let closeAtEnd = null;

try {
  await click("nav a", "Pipelines");

  console.log("• create blank, add steps");
  await click("aside button", "Create pipeline");
  await type(tag);
  await click("[role=dialog] button", "Create");
  await until(`${noDialog} && ${text("This pipeline has no steps yet.")}`, "blank pipeline");
  await evalJs(`(async () => {
    const [c, r, s] = await Promise.all([
      import('/src/modules/collections/collections.ts'),
      import('/src/modules/requests/requests.ts'),
      import('/src/lib/supabase/client.ts'),
    ]);
    const need = (result) => { if (!result.ok) throw new Error(result.failure.message); return result.value; };
    const db = s.getSupabase();
    // The project on screen: the one the pipeline just made above belongs to.
    const projectId = (await db.from('pipelines').select('project_id').eq('name', ${JSON.stringify(tag)})).data[0].project_id;
    const world = (window.__e2e = { db });
    world.collection = need(await c.getCollectionService().create({ projectId, name: ${JSON.stringify(tag)}, existing: [] }));
    for (const name of ['login', 'orders']) {
      need(await r.getSavedRequestService().create({ collectionId: world.collection.id, name, existing: [], draft: {
        method: name === 'login' ? 'POST' : 'GET', url: 'http://127.0.0.1:4010/' + name, params: [], headers: [],
        auth: { type: 'bearer', token: 'x' }, body: { type: 'none', text: '', fields: [] },
        responseSchemaEnabled: false, responseSchemaSource: '',
      } }));
    }
    return true;
  })()`);
  for (const name of ["login", "orders"]) {
    await click("button", "Add step");
    await until(`!!document.querySelector('[role=group][aria-label="${tag}"] [role=option]')`, "new requests in the picker", 60000);
    if (name === "login") await shot("1-picker");
    await evalJs(`[...document.querySelectorAll('[role=option]')].find(x=>x.textContent.includes(${JSON.stringify(name)}) && x.closest('[role=group]').getAttribute('aria-label')===${JSON.stringify(tag)}).click()`);
    await until(noDialog, "picker closed");
  }
  await stepsAre(["login", "orders"]);

  console.log("• reorder by menu and by drag");
  await stepMenu("orders", "Move up");
  await stepsAre(["orders", "login"]);
  await send("Input.setInterceptDrags", { enabled: true });
  const row = (n) => `document.querySelectorAll('ol[aria-label="Steps"] > li > span:first-child')[${n}]`;
  const from = await center(row(1), "second row");
  const to = await center(row(0), "first row");
  await mouse("mouseMoved", from);
  await mouse("mousePressed", from, true);
  await mouse("mouseMoved", { x: from.x, y: from.y - 12 }, true);
  for (let i = 0; i < 20 && !dragData; i++) await sleep(100);
  if (!dragData) throw new Error("no drag started");
  for (const kind of ["dragEnter", "dragOver", "drop"]) await send("Input.dispatchDragEvent", { type: kind, x: to.x, y: to.y, data: dragData });
  await mouse("mouseReleased", to);
  await send("Input.setInterceptDrags", { enabled: false });
  await stepsAre(["login", "orders"]);

  console.log("• inspector, disable, timeout, rename, duplicate, remove, replace");
  await click("ol button[aria-current] > span:first-child", "login");
  await until(`${text("Auth: Bearer · inherited")} && ${text("http://127.0.0.1:4010/[path hidden]")}`, "details from Rust");
  await shot("2-editor");
  await stepMenu("login", "Disable");
  await until(`${text("Disabled")} && ${text("Saved")} && !${text("Unsaved changes")} && !${text("Saving…")}`, "disabled and saved");
  await click("[role=tab]", "Advanced");
  await click("button", "Set step timeout");
  await type("500");
  await click("[role=dialog] button", "Save");
  await until(text("Timeout must be between 1 and 300 seconds."), "range refused");
  await type("5000");
  await click("[role=dialog] button", "Save");
  await until(`${noDialog} && ${text("5000 ms")}`, "timeout saved");
  await stepMenu("orders", "Rename step");
  await type("list");
  await click("[role=dialog] button", "Rename");
  await stepsAre(["login", "list"]);
  await stepMenu("login", "Duplicate step");
  await stepsAre(["login", "login copy", "list"]);
  await stepMenu("login copy", "Remove step");
  await click("[role=dialog] button", "Remove");
  await stepsAre(["login", "list"]);
  await click("[role=tab]", "Config");
  await click("button", "Replace request");
  await until(`!!document.querySelector('[role=option]')`, "picker");
  await evalJs(`[...document.querySelectorAll('[role=group][aria-label=${JSON.stringify(tag)}] [role=option]')].find(x=>x.textContent.includes('orders')).click()`);
  await click("[role=dialog] button", "Replace");
  await until(`${noDialog} && ${text("GET")} && !${text("Saving…")}`, "replaced");

  console.log("• sidebar: add to pipeline, create pipeline");
  await click("nav a", "Collections");
  await click("button", `Expand ${tag}`);
  await click("button", "More for orders");
  await click("[role=menuitem]", "Add to pipeline");
  await click("[role=dialog] li button", tag);
  await until(noDialog, "added");
  await stepsAre(["login", "list", "orders"]);
  await click("nav a", "Collections");
  await click("button", `More for ${tag}`);
  await click("[role=menuitem]", "Create pipeline");
  await until(`document.querySelectorAll('ol[aria-label="Execution order"] li').length===2`, "collection prefilled");
  await type(`${tag} from`);
  await click("[role=dialog] button", "Create");
  await until(noDialog, "created");
  await stepsAre(["login", "orders"]);
  await shot("3-from-collection");

  const saved = await evalJs(`(async () => {
    const { data } = await window.__e2e.db.from('pipelines').select('name, definition').eq('name', ${JSON.stringify(tag)});
    return data[0].definition.steps.map((s) => [s.name, s.enabled, s.timeoutMs ?? null]);
  })()`);
  const want = [["login", false, 5000], ["list", true, null], ["orders", true, null]];
  if (JSON.stringify(saved) !== JSON.stringify(want)) throw new Error("stored: " + JSON.stringify(saved));
  console.log("• pipeline check");
  await click("button", "Check pipeline");
  await until(text("No issues found."), "no issues");
  await click("[role=dialog] button", "Close");
  for (const step of ["login", "orders"]) {
    await stepMenu(step, "Disable");
    await until(`!document.body.textContent.includes('Unsaved changes') && !document.body.textContent.includes('Saving…')`, "autosaved");
  }
  await until(text("1 issue"), "issue count");
  await click("button", "Check pipeline");
  await until(text("Add or enable a step."), "issue from Rust");
  await click("[role=dialog] button", "Close");

  console.log("• failed autosave: Retry and Discard");
  const block = (urls) => send("Network.setBlockedURLs", { urls });
  await send("Network.enable");
  await block(["*/rest/v1/pipelines*"]);
  await stepMenu("login", "Enable");
  await until(text("Save failed:"), "save failed");
  await shot("4-save-failed");
  await block([]);
  await click("button", "Retry save");
  await until(`!document.body.textContent.includes('Save failed:')`, "retried");
  await block(["*/rest/v1/pipelines*"]);
  await stepMenu("orders", "Enable");
  await until(text("Save failed:"), "save failed again");

  console.log("• closing the window with an unsaved change");
  // WM_CLOSE to the app this run drives, like the title bar button.
  const close = () => execFileSync("powershell", ["-NoProfile", "-Command",
    "Get-Process api-caffeine | Where-Object { $_.Path -like '*tauri\\src-tauri\\target*' } | ForEach-Object { [void]$_.CloseMainWindow() }"]);
  close();
  await until(text("Unsaved pipeline changes"), "leave dialog", 15000);
  await shot("5-leave");
  await click("[role=dialog] button", "Stay");
  await until(noDialog, "stayed");
  closeAtEnd = close;

  console.log(errors.filter((e) => !e.includes("ERR_BLOCKED")).length ? "console errors:\n" + errors.join("\n") : "no console errors");
  console.log("PASS");
} catch (error) {
  failed = true;
  await shot("failed");
  console.log("FAIL", error.message, errors.join("\n"));
} finally {
  // Cleanup needs the pipelines endpoint back.
  await send("Network.setBlockedURLs", { urls: [] });
  const left = await evalJs(`(async () => {
    const w = window.__e2e;
    if (!w) return 'nothing seeded';
    await w.db.from('pipelines').delete().like('name', ${JSON.stringify(`${tag}%`)});
    if (w.collection) await w.db.from('collections').delete().eq('id', w.collection.id);
    const { data } = await w.db.from('pipelines').select('id').like('name', 'E2E pipe%');
    return data.length + ' test pipelines left';
  })()`);
  console.log("cleanup:", left);
}
if (closeAtEnd) {
  await send("Network.setBlockedURLs", { urls: [] });
  closeAtEnd();
  await click("[role=dialog] button", "Discard changes").catch(() => {});
  let gone = false;
  for (let i = 0; i < 40 && !gone; i++) {
    await sleep(250);
    gone = !(await fetch("http://127.0.0.1:9222/json").then((r) => r.ok, () => false));
  }
  console.log(gone ? "PASS window closed after Discard" : "FAIL window still open");
  failed ||= !gone;
}
process.exit(failed ? 1 : 0);
