// Drives the override, assertion, sensitive-path, outputs and preview dialogs in the real
// Tauri window (WebView2 debug port 9222) against local Supabase. Same setup as
// pipeline-steps-e2e.mjs; seeds one collection and removes everything it made.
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
    const [c, r, s] = await Promise.all([
      import('/src/modules/collections/collections.ts'),
      import('/src/modules/requests/requests.ts'),
      import('/src/lib/supabase/client.ts'),
    ]);
    const need = (result) => { if (!result.ok) throw new Error(result.failure.message); return result.value; };
    const db = s.getSupabase();
    const projectId = (await db.from('pipelines').select('project_id').eq('name', ${JSON.stringify(tag)})).data[0].project_id;
    const world = (window.__e2e = { db, tag: ${JSON.stringify(tag)} });
    world.collection = need(await c.getCollectionService().create({ projectId, name: ${JSON.stringify(tag)}, existing: [] }));
    const schema = JSON.stringify({ type: 'object', properties: { token: { type: 'string' }, data: { type: 'object', properties: { id: { type: 'number' } } } } });
    for (const [name, method, body] of [['login', 'POST', { type: 'json', text: '{"user":"a"}', fields: [] }], ['orders', 'GET', { type: 'none', text: '', fields: [] }]]) {
      need(await r.getSavedRequestService().create({ collectionId: world.collection.id, name, existing: [], draft: {
        method, url: 'http://127.0.0.1:4010/' + name, params: [], headers: [], auth: { type: 'none' }, body,
        responseSchemaEnabled: true, responseSchemaSource: schema,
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

  console.log("• header override bound to an earlier response, through picker and field browser");
  await click("ol button[aria-current] > span:first-child", "orders");
  await click("[role=tab]", "Inputs");
  await click("button", "Add header override");
  await fill("Header name", "Authorization");
  await fill("Value or variable expression", "Bearer abc");
  await click("[role=dialog] button", "Save override");
  await until(inDialog("Use a single variable reference for sensitive headers."), "literal secret refused");
  await fill("Value or variable expression", "Bearer ");
  await click("[role=dialog] button", "Insert variable");
  await until(inDialog("Earlier step response"), "picker");
  await fill("Source step", await evalJs(`[...${top}.querySelectorAll('option')].find(o=>o.textContent==='login').value`));
  await click("[role=dialog] button", "Browse response fields");
  await until(inDialog("Response fields"), "browser");
  await shot("6-fields");
  await click("[role=dialog] li button", "tokenSchema · string");
  await click("[role=dialog] button", "Insert step reference");
  await until(inDialog('login → body["token"]'), "binding chip");
  await shot("7-header");
  await click("[role=dialog] button", "Save override");
  await until(`${saved} && ${aside("Authorization")} && ${aside("Overridden")}`, "header saved");
  let steps = await stored();
  assert(steps[1].overrides[0].value.text === `Bearer {{steps["${steps[0].id}"].response.body["token"]}}`, "stored header " + JSON.stringify(steps[1].overrides));

  console.log("• query, URL and body overrides");
  await click("button", "Add query override");
  await fill("Parameter name", "page");
  await fill("Operation", "remove");
  await click("[role=dialog] button", "Save override");
  await until(`${saved} && ${aside("Removed")}`, "query saved");
  await click("button", "Add URL override");
  await fill("URL or variable expression", "ftp://example.com");
  await click("[role=dialog] button", "Save override");
  await until(inDialog("Enter a valid HTTP or HTTPS URL."), "bad URL refused");
  await fill("URL or variable expression", "http://127.0.0.1:4010/other");
  await click("[role=dialog] button", "Save override");
  await until(`${saved} && !!document.querySelector('[aria-label="Reset URL override"]')`, "URL saved");
  await click("button", "Reset URL override");
  await until(`${saved} && !!document.querySelector('[aria-label="Add URL override"]')`, "URL reset");
  await click("ol button[aria-current] > span:first-child", "login");
  await click("button", "Add body override");
  await fill("JSON body", '{"password":"abc"}');
  await click("[role=dialog] button", "Save override");
  await until(inDialog("Use a variable reference for sensitive JSON fields."), "secret body refused");
  await fill("JSON body", '{"password":"{{pw}}","n":1}');
  await until(inDialog("Environment → pw"), "body chip");
  await click("[role=dialog] button", "Save override");
  await until(`${saved} && !!document.querySelector('[aria-label="Reset body override"]')`, "body saved");
  await click("button", "Edit body override");
  await until(`JSON.parse(${control("JSON body")}?.value ?? "{}").password === '{{env["pw"]}}'`, "body text restored");
  await click("[role=dialog] button", "Cancel");

  console.log("• sensitive paths and outputs");
  await click("[role=tab]", "Outputs");
  await click("button", "Edit sensitive paths");
  await fill("Response paths", "nope");
  await click("[role=dialog] button", "Save paths");
  await until(inDialog("Enter one valid response path per line."), "bad path refused");
  await fill("Response paths", "body.token");
  await click("[role=dialog] button", "Save paths");
  await until(`${saved} && ${aside("1 marked")}`, "paths saved");
  await click("button", "Step outputs");
  await until(inDialog('.response.status}}'), "outputs");
  await click("[role=dialog] button", "Close");

  console.log("• assertions");
  await click("[role=tab]", "Tests");
  await click("button", "Add assertion");
  await fill("Check", "in_range");
  await fill("Maximum status", "100");
  await click("[role=dialog] button", "Save assertion");
  await until(inDialog("Enter valid HTTP status codes"), "bad range refused");
  await fill("Maximum status", "299");
  await click("[role=dialog] button", "Save assertion");
  await until(`${saved} && ${aside("Status in range")}`, "status assertion");
  await click("button", "Add assertion");
  await fill("Response", "body");
  await fill("Check", "exists");
  await fill("JSON path", "$.token");
  await click("[role=dialog] button", "Save assertion");
  await until(`${saved} && ${aside("JSON exists")}`, "body assertion");
  await shot("8-tests");
  await click("button", "Remove assertion");
  await until(`${saved} && !${aside("Status in range")}`, "removed");

  console.log("• preview, and an issue that leads to its tab");
  await click("[role=tab]", "Config");
  await click("button", "Preview request");
  await until(inDialog("Preview unavailable."), "missing variable");
  await click("[role=dialog] button", "Close");
  await click("button", "Check pipeline");
  await click("[role=dialog] li button", "Environment variable");
  await until(`document.querySelector('[role=tab][data-state=active]').textContent==='Inputs'`, "issue opens Inputs");
  await click("button", "Reset body override");
  await until(saved, "body reset");
  await click("[role=tab]", "Config");
  await click("button", "Preview request");
  await until(inDialog("Request (sensitive values hidden)"), "preview from Rust");
  await shot("9-preview");
  await click("[role=dialog] button", "Close");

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
    const { data } = await w.db.from('pipelines').select('id').like('name', 'E2E pipe%');
    return data.length + ' test pipelines left';
  })()`);
  console.log("cleanup:", left);
}
process.exit(failed ? 1 : 0);
