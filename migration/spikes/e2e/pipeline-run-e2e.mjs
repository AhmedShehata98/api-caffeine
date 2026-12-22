// Drives the run console in the real Tauri window (WebView2 debug port 9222) against local
// Supabase and a throwaway HTTP server on 127.0.0.1:4010. Same setup as
// pipeline-steps-e2e.mjs; seeds one collection and environment and removes what it made.
import fs from "node:fs";
import http from "node:http";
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
const inDialog = (part) => `(${top}?.textContent.includes(${JSON.stringify(part)}) ?? false)`;
const aside = (part) => `document.querySelector('aside[aria-label="Step details"]').textContent.includes(${JSON.stringify(part)})`;
const saved = `${noDialog} && !document.body.textContent.includes('Saving…') && !document.body.textContent.includes('Unsaved changes')`;
const stored = () => evalJs(`window.__e2e.db.from('pipelines').select('definition').eq('name', window.__e2e.tag).then(r=>r.data[0].definition.steps)`);
const assert = (ok, label) => {
  if (!ok) throw new Error(label);
};


let slow = false;
const server = http.createServer((req, res) => {
  const answer = () => {
    res.writeHead(req.url === "/orders" ? 500 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(req.url === "/orders" ? { error: "down" } : { token: "abc123", data: { id: 7 } }));
  };
  if (slow) setTimeout(answer, 8000);
  else answer();
});
await new Promise((r) => server.listen(4010, "127.0.0.1", r));

const console_ = (part) => `(document.querySelector('section[aria-label="Execution console"]')?.textContent.includes(${JSON.stringify(part)}) ?? false)`;
const key = async (name, code, vk, modifiers = 0) => {
  for (const kind of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: kind, key: name, code, windowsVirtualKeyCode: vk, modifiers });
  await sleep(200);
};

await send("Runtime.enable");
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app", 90000);
await until(`!!document.querySelector('button[aria-label^="Organization:"]')`, "organization switcher");
const tag = `E2E pipe ${Date.now() % 100000}`;
let failed = false;

try {
  await click("nav a", "Pipelines");
  await click("aside button", "Create pipeline");
  await type(tag);
  await click("[role=dialog] button", "Create");
  await until(`${noDialog} && ${text("This pipeline has no steps yet.")}`, "blank pipeline");
  await evalJs(`(async () => {
    const [c, r, s, e] = await Promise.all([
      import('/src/modules/collections/collections.ts'),
      import('/src/modules/requests/requests.ts'),
      import('/src/lib/supabase/client.ts'),
      import('/src/modules/environments/environments.ts'),
    ]);
    const need = (result) => { if (!result.ok) throw new Error(result.failure.message); return result.value; };
    const db = s.getSupabase();
    const projectId = (await db.from('pipelines').select('project_id').eq('name', ${JSON.stringify(tag)})).data[0].project_id;
    const world = (window.__e2e = { db, tag: ${JSON.stringify(tag)}, env: e });
    const made = need(await e.getEnvironmentService().create({ projectId, name: ${JSON.stringify(tag)} }));
    world.environment = need(await e.getEnvironmentService().setProduction(made.id, true));
    world.collection = need(await c.getCollectionService().create({ projectId, name: ${JSON.stringify(tag)}, existing: [] }));
    for (const [name, method] of [['login', 'POST'], ['orders', 'GET']]) {
      need(await r.getSavedRequestService().create({ collectionId: world.collection.id, name, existing: [], draft: {
        method, url: 'http://127.0.0.1:4010/' + name, params: [], headers: [], auth: { type: 'none' }, body: { type: 'none', text: '', fields: [] },
        responseSchemaEnabled: false, responseSchemaSource: '',
      } }));
    }
    return true;
  })()`);
  for (const name of ["login", "orders"]) {
    await click("button", "Add step");
    await until(`!!document.querySelector('[role=group][aria-label="${tag}"] [role=option]')`, "new requests in the picker", 60000);
    await evalJs(`[...document.querySelectorAll('[role=option]')].find(x=>x.textContent.includes(${JSON.stringify(name)}) && x.closest('[role=group]').getAttribute('aria-label')===${JSON.stringify(tag)}).click()`);
    await until(noDialog, "picker closed");
  }
  await stepsAre(["login", "orders"]);
  const runButton = `(${find("button", "Run pipeline")})`;
  await until(`${runButton} && !${runButton}.disabled`, "ready to run");

  console.log("• Ctrl+Enter runs, the console opens on a failure");
  await evalJs(`document.activeElement?.blur()`);
  await key("Enter", "Enter", 13, 2);
  await until(text("Pipeline failed."), "run failed");
  await until(console_("1 passed · 1 failed · 0 skipped · 0 disabled"), "summary");
  await until(console_("Failure: HTTP status"), "failed step is selected");
  await shot("10-console");
  await click("section button", "Inspect step");
  await click("aside summary", "Latest prepared request");
  await until(aside("Request (sensitive values hidden)"), "prepared request");

  console.log("• result menu, sample fields in outputs and picker");
  await click("button", "Step result");
  await click("[role=menuitem]", "login");
  await until(console_("Response preview"), "login preview");
  await click("ol button[aria-current] > span:first-child", "login");
  await click("[role=tab]", "Outputs");
  await click("button", "Step outputs");
  await until(inDialog("Latest run sample · values masked."), "sample note");
  await click("[role=dialog] button", "Browse response fields");
  await until(inDialog("Sample · "), "sample fields");
  await shot("11-samples");
  await key("Escape", "Escape", 27);
  await until(inDialog("Step outputs") + " || " + inDialog("Latest run sample"), "back to outputs");
  await click("[role=dialog] button", "Close");
  await click("ol button[aria-current] > span:first-child", "orders");
  await click("[role=tab]", "Inputs");
  await click("button", "Add header override");
  await fill("Header name", "X-Id");
  await click("[role=dialog] button", "Insert variable");
  await fill("Source step", await evalJs(`[...${top}.querySelectorAll('option')].find(o=>o.textContent==='login').value`));
  await until(inDialog("Latest run sample · values masked."), "picker sample");
  await key("Escape", "Escape", 27);
  await key("Escape", "Escape", 27);
  await until(noDialog, "dialogs closed");

  console.log("• a production environment asks first; Stop cancels");
  await evalJs(`window.__e2e.env.useActiveEnvironmentId.getState().select(window.__e2e.environment.id)`);
  await until(`${runButton} && !${runButton}.disabled`, "ready again");
  slow = true;
  await click("button", "Run pipeline");
  await until(inDialog("Run in production?"), "confirm");
  await click("[role=alertdialog] button, [role=dialog] button", "Run pipeline");
  await until(text("Running pipeline. Editing is locked."), "running");
  await until(`(${find("button", "Add step")}).disabled`, "locked");
  await shot("12-running");
  await click("button", "Stop");
  await until(text("Pipeline cancelled."), "cancelled");
  await evalJs(`window.__e2e.env.useActiveEnvironmentId.getState().select(null)`);

  console.log(errors.length ? "console errors:\n" + errors.join("\n") : "no console errors");
  console.log("PASS");
} catch (error) {
  failed = true;
  await shot("failed");
  console.log("FAIL", error.message, errors.join("\n"));
} finally {
  const left = await evalJs(`(async () => {
    const w = window.__e2e;
    if (!w) return 'nothing seeded';
    await w.db.from('pipelines').delete().like('name', ${JSON.stringify(`${tag}%`)});
    if (w.collection) await w.db.from('collections').delete().eq('id', w.collection.id);
    if (w.environment) await w.env.getEnvironmentService().delete(w.environment.id);
    const { data } = await w.db.from('pipelines').select('id').like('name', 'E2E pipe%');
    return data.length + ' test pipelines left';
  })()`);
  console.log("cleanup:", left);
  server.close();
}
process.exit(failed ? 1 : 0);
