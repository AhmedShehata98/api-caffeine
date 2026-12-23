// Drives the real Tauri window (WebView2 debug port 9222) against local Supabase: unsaved requests and
// environment edits on project switch, sign-out and window close; the environment kept per project; and an
// MCP server started with `npx`. Signs in as the seed user, removes what it made, and ends the app.
// Windows only. Run from the repo root.
import { execSync } from "node:child_process";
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
const evalJs = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails));
  return r.result.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (expr, label, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evalJs(expr)) return;
    await sleep(100);
  }
  throw new Error(`timeout: ${label}`);
};
const assert = (ok, label) => {
  if (!ok) throw new Error(label);
};
const shot = async (name) => {
  if (!shots) return;
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.result.data, "base64"));
};
// The last match wins: a dialog comes after the page behind it.
const find = (selector, name) => `[...document.querySelectorAll(${JSON.stringify(selector)})].findLast(x=>
  (x.getAttribute('aria-label')||x.textContent).trim()===${JSON.stringify(name)})`;
const click = async (selector, name) => {
  await until(`!!(${find(selector, name)}) && !(${find(selector, name)}).disabled`, `${selector} ${name}`);
  const box = await evalJs(`(() => { const el=${find(selector, name)}; el.scrollIntoView({block:'nearest'});
    const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1, buttons: type === "mousePressed" ? 1 : 0 });
  }
  await sleep(200);
};
const labelled = (label) => `(document.querySelector(${JSON.stringify(`input[aria-label="${label}"]`)}) ??
  [...document.querySelectorAll('label')].findLast(l=>l.textContent.trim().startsWith(${JSON.stringify(label)}))?.control)`;
const fill = async (label, value) => {
  await until(`!!(${labelled(label)})`, `field ${label}`);
  await evalJs(`(() => { const el=${labelled(label)}; el.focus(); el.select(); return true; })()`);
  await send("Input.insertText", { text: value });
  await sleep(150);
};
const text = (part) => `document.body.textContent.includes(${JSON.stringify(part)})`;
const signedIn = `!!document.querySelector('button[aria-label^="Organization:"]')`;
const signIn = async () => {
  await until(`document.querySelector('h1')?.textContent==='Log in'`, "log in page", 40000);
  await fill("Email", "dev@api-caffeine.local");
  await fill("Password", "password123");
  await click("button", "Log in");
  await until(signedIn, "workspace", 30000);
};
const question = "Discard unsaved changes?";
const state = () => evalJs(`({ tabs: window.__e2e.requests.useRequestTabs.getState().tabs.length, environment: window.__e2e.environments.unsavedEnvironmentName() })`);
const makeEdits = async () => {
  await click("nav a", "Collections");
  await click("header button", "New request");
  await fill("Request URL", "https://api.test/unsaved");
  await click("nav a", "Environments");
  await click("aside button", tag);
  await fill("Value, baseUrl", "http://edited.test");
  await until(text("Unsaved changes"), "environment marked unsaved");
};
const tag = `E2E ${Date.now() % 100000}`;
const pids = (filter) =>
  execSync(`powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { ${filter} } | ForEach-Object { $_.ProcessId }"`).toString().split(/\s+/).filter(Boolean);
const appPids = () => pids(`$_.ExecutablePath -like '*src-tauri*target*api-caffeine.exe'`);
const peerPids = () => pids(`$_.Name -eq 'node.exe' -and $_.CommandLine -like '*mcp_peer*'`);
const closeWindow = () => execSync(`powershell -NoProfile -Command "(Get-Process -Id ${appPids()[0]}).CloseMainWindow() | Out-Null"`);

const cleanup = () => evalJs(`(async () => {
  const w = window.__e2e; if (!w) return 'nothing made';
  const ids = [w.home, w.other].filter(Boolean).map((p) => p.id);
  await w.db.from('environments').delete().in('project_id', ids).like('name', 'E2E %');
  await w.db.from('mcp_servers').delete().in('project_id', ids).like('name', 'E2E %');
  await w.db.from('pipelines').delete().in('project_id', ids).like('name', 'E2E %');
  if (w.made) await w.db.from('projects').delete().eq('id', w.made);
  const left = await w.db.from('environments').select('id').like('name', 'E2E %');
  return left.data.length + ' test environments left';
})()`);

let failed = false;
try {
  await send("Runtime.enable");
  await until(`${signedIn} || document.querySelector('h1')?.textContent==='Log in'`, "app", 60000);
  if (!(await evalJs(signedIn))) await signIn();

  console.log("• two projects with an environment each, and a pipeline in the second");
  await evalJs(`(async () => {
    const [environments, requests, client, project] = await Promise.all([
      import('/src/modules/environments/environments.ts'), import('/src/modules/requests/requests.ts'),
      import('/src/lib/supabase/client.ts'), import('/src/modules/project/project.ts'),
    ]);
    const db = client.getSupabase();
    const need = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };
    const projects = need(await db.from('projects').select('id,name,organization_id,organizations(type)')).filter((p) => p.organizations.type === 'company');
    const teams = Map.groupBy(projects, (p) => p.organization_id);
    const list = [...teams.values()].sort((a, b) => b.length - a.length)[0];
    const w = (window.__e2e = { db, environments, requests, project, home: list[0], other: list[1] });
    if (!w.other) {
      const made = await project.projectController.create(w.home.organization_id, ${JSON.stringify(tag)});
      if (!made.ok) throw new Error(made.failure.message);
      w.other = made.value;
      w.made = w.other.id;
    }
    const service = environments.getEnvironmentService();
    for (const [p, name] of [[w.home, ${JSON.stringify(tag)}], [w.other, ${JSON.stringify(`${tag} other`)}]]) {
      const made = await service.create({ projectId: p.id, name });
      if (!made.ok) throw new Error(made.failure.message);
      await service.saveVariables(made.value.id, [{ id: crypto.randomUUID(), key: 'baseUrl', value: 'http://saved.test', secret: false, enabled: true, missingOnDevice: false }]);
      if (p === w.home) w.environmentId = made.value.id;
    }
    need(await db.from('pipelines').insert({ project_id: w.other.id, name: ${JSON.stringify(tag)} }));
    const org = await import('/src/modules/organization/organization.ts');
    await org.useOrganizationSelection.getState().select(w.home.organization_id);
    await project.useProjectSelection.getState().select(w.home.id);
    const { queryClient } = await import('/src/lib/query.ts');
    await queryClient.invalidateQueries();
    return true;
  })()`);
  await until(`!!document.querySelector('button[aria-label^="Environment:"]')`, "top bar");

  console.log("• switching project: Cancel keeps, Discard switches");
  await makeEdits();
  const open = (which) => evalJs(`void window.__e2e.project.projectController.open(window.__e2e.${which}.id); true`);
  await open("other");
  await until(text(question), "question on switch");
  assert(await evalJs(text(`1 request and the environment "${tag}" have unsaved changes`)), "names both");
  await shot("1-switch");
  await click("[role=dialog] button, [role=alertdialog] button", "Cancel");
  assert(JSON.stringify(await state()) === JSON.stringify({ tabs: 1, environment: tag }), "Cancel kept both");
  await open("other");
  await click("[role=dialog] button, [role=alertdialog] button", "Discard");
  await until(`window.__e2e.project.useProjectSelection.getState().selectedId === window.__e2e.other.id`, "switched");
  assert(JSON.stringify(await state()) === JSON.stringify({ tabs: 0, environment: null }), "Discard dropped both");

  console.log("• the environment stays with its project, and pipelines are not blocked");
  await open("home");
  await evalJs(`window.__e2e.environments.selectEnvironment(window.__e2e.home.id, window.__e2e.environmentId)`);
  await until(`!!(${find("button", `Environment: ${tag}`)})`, "selected");
  await open("other");
  await until(`!!(${find("button", "Environment: No environment")})`, "no environment here");
  await click("nav a", "Pipelines");
  await click("aside button", tag);
  await until(`!!(${find("button", "Check pipeline")})`, "pipeline open");
  await sleep(1000);
  assert(!(await evalJs(text("missing or inaccessible"))), "pipeline is not blocked");
  await click("button", "Check pipeline");
  await sleep(300);
  assert(!(await evalJs(text("Selected environment is missing"))), "check does not name the environment");
  await shot("2-pipeline");
  await click("[role=dialog] button", "Close");
  await open("home");
  await until(`!!(${find("button", `Environment: ${tag}`)})`, "choice restored");

  console.log("• an MCP server started with npx");
  const peer = path.resolve("src-tauri/crates/core/tests/fixtures/mcp_peer.mjs").replaceAll("\\", "/");
  await click("nav a", "MCP Lab");
  await click("button", "Add server");
  await fill("Server name", `${tag} npx`);
  await fill("Command", "npx");
  await fill("Arguments (JSON array)", JSON.stringify(["-c", `node ${peer} --fixture=tools`]));
  await click("[role=dialog] button", "Save server");
  await click("button", "Connect");
  await until(text("Allow local server launch?"), "approval");
  assert(await evalJs(`document.querySelector('[role=dialog]').textContent.toLowerCase().includes('npx.cmd')`), "approval names npx.cmd");
  await shot("3-approval");
  await click("[role=dialog] button", "Approve and connect");
  await until(text("Connection info"), "connected through npx", 40000);
  assert(peerPids().length > 0, "server runs");
  await shot("4-connected");
  await click("button", "Disconnect");
  for (let i = 0; i < 20 && peerPids().length; i++) await sleep(200);
  assert(peerPids().length === 0, "server process left after disconnect");

  console.log("• sign out: Cancel stays, Discard signs out");
  await makeEdits();
  const account = async () => {
    await click("button", "Dev One");
    await click("[role=dialog] button", "Sign out");
    await until(text(question), "question on sign-out");
  };
  await account();
  await shot("5-sign-out");
  await click("[role=dialog] button, [role=alertdialog] button", "Cancel");
  assert(JSON.stringify(await state()) === JSON.stringify({ tabs: 1, environment: tag }), "still signed in with both edits");
  await click("[role=dialog] button", "Close");
  await account();
  await click("[role=dialog] button, [role=alertdialog] button", "Discard");
  await until(`document.querySelector('h1')?.textContent==='Log in'`, "signed out");
  await signIn();

  console.log("• closing the window: Cancel stays, Discard closes");
  await makeEdits();
  closeWindow();
  await until(text(question), "question on close");
  closeWindow();
  await sleep(500);
  await shot("6-close");
  await click("[role=dialog] button, [role=alertdialog] button", "Cancel");
  await sleep(300);
  assert(!(await evalJs(text(question))), "a second close did not stack a question");
  assert(JSON.stringify(await state()) === JSON.stringify({ tabs: 1, environment: tag }), "Cancel kept both");
  console.log("cleanup:", await cleanup());
  closeWindow();
  await until(text(question), "question on close again");
  void click("[role=dialog] button, [role=alertdialog] button", "Discard").catch(() => {});
  for (let i = 0; i < 25 && appPids().length; i++) await sleep(200);
  assert(appPids().length === 0, "app still runs after Discard");
  console.log(errors.length ? "console errors:\n" + errors.join("\n") : "no console errors");
  console.log("PASS");
} catch (error) {
  failed = true;
  console.log("FAIL", error.message, errors.join("\n"));
  await shot("failed");
  console.log("cleanup:", await cleanup());
}
process.exit(failed ? 1 : 0);
