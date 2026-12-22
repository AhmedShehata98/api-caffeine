// Runs a saved pipeline end to end in the real Tauri window under `tauri dev` (WebView2 debug
// port 9222) against local Supabase: seeded rows, the app's own services, device secrets and
// the Rust runner. Signs in with the local seed user when signed out. Removes its rows after.
// It hosts its own server on 127.0.0.1:4010.
import http from "node:http";

const seen = [];
const server = http.createServer((req, res) => {
  seen.push(`${req.url} ${req.headers["x-key"] ?? ""}`.trim());
  if (req.url === "/hang") return;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(req.url === "/a" ? { token: "tok-1", echo: req.headers["x-key"] } : { ok: true }));
});
await new Promise((r) => server.listen(4010, "127.0.0.1", r));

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
  if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails));
  return r.result.result.value;
};
const until = async (expr, label, ms = 30000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evalJs(expr)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timeout: ${label}`);
};

const appReady = `!!document.querySelector('nav[aria-label="Sections"]')`;
await until(`${appReady} || document.querySelector('h1')?.textContent === 'Log in'`, "first screen", 90000);
if (!(await evalJs(appReady))) {
  console.log("• sign in as the local seed user");
  await evalJs(`(() => {
    const set = (label, value) => {
      const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim() === label);
      const el = document.getElementById(l.htmlFor);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set('Email', 'dev@api-caffeine.local');
    set('Password', 'password123');
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Log in').click();
    return true;
  })()`);
  await until(appReady, "app shell");
}
await until(`!!document.querySelector('button[aria-label^="Organization:"]')`, "organization switcher");

const tag = `E2E pipe ${Date.now() % 100000}`;
let failed = false;
const check = (label, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  failed ||= !same;
  console.log(same ? "PASS" : "FAIL", label, same ? "" : JSON.stringify(got));
};

try {
  // The app's own modules, as Vite serves them, so the signed-in client is shared.
  await evalJs(`(async () => {
    const [c, r, e, p, s] = await Promise.all([
      import('/src/modules/collections/collections.ts'),
      import('/src/modules/requests/requests.ts'),
      import('/src/modules/environments/environments.ts'),
      import('/src/modules/pipelines/pipelines.ts'),
      import('/src/lib/supabase/client.ts'),
    ]);
    const need = (result) => { if (!result.ok) throw new Error(result.failure.message); return result.value; };
    const db = s.getSupabase();
    const t = window.__TAURI_INTERNALS__;
    const projectId = (await t.invoke('get_last_selection')).projectId
      // Nothing is stored until the user switches projects: take the oldest one.
      ?? (await db.from('projects').select('id').order('created_at').limit(1)).data?.[0]?.id;
    if (!projectId) throw new Error('no project');
    const world = (window.__e2e = { run: p.runSavedPipeline, db, projectId });

    world.collection = need(await c.getCollectionService().create({ projectId, name: ${JSON.stringify(tag)}, existing: [] }));
    const draft = (path, extra = {}) => ({
      method: 'GET', url: '{{host}}' + path, params: [], headers: [], auth: { type: 'none' },
      body: { type: 'none', text: '', fields: [] }, responseSchemaEnabled: false, responseSchemaSource: '', ...extra,
    });
    const make = async (name, value) => need(await r.getSavedRequestService().create({
      collectionId: world.collection.id, name, draft: value, existing: [],
    }));
    const a = await make('a', draft('/a', { headers: [{ key: 'X-Key', value: '{{key}}', enabled: true }] }));
    const b = await make('b', draft('/b'));
    const hang = await make('hang', draft('/hang'));

    const service = e.getEnvironmentService();
    let environment = need(await service.create({ projectId, name: ${JSON.stringify(tag)} }));
    const variable = (key, value, secret) => ({ id: null, key, value, secret, enabled: true, missingOnDevice: false });
    environment = need(await service.saveVariables(environment.id, [
      variable('host', 'http://127.0.0.1:4010', false),
      variable('key', 'e2e-secret-value', true),
    ]));
    world.environment = need(await service.setProduction(environment.id, true));
    world.removeEnvironment = () => service.delete(world.environment.id);

    const step = (stepId, requestId, extra = {}) => ({
      id: stepId, name: stepId, requestId, kind: 'http_request', enabled: true, overrides: [], assertions: [], ...extra,
    });
    const bind = { target: { kind: 'query', key: 't' }, operation: 'set',
      value: { kind: 'reference', source: 'step', stepId: '1', path: ['body', 'token'] } };
    const pipeline = async (name, steps) => {
      const { data, error } = await db.from('pipelines')
        .insert({ project_id: projectId, name, definition: { steps } }).select().single();
      if (error) throw new Error(error.message);
      return { id: data.id, projectId, name, formatVersion: data.format_version, revision: data.version, definition: data.definition };
    };
    world.chain = await pipeline(${JSON.stringify(tag)}, [step('1', a.id), step('2', b.id, { overrides: [bind] })]);
    world.hang = await pipeline(${JSON.stringify(`${tag} hang`)}, [step('1', hang.id), step('2', b.id)]);
    return true;
  })()`);

  const run = (which, { confirmed = true, cancelAfter = null, stale = false } = {}) =>
    evalJs(`(async () => {
      const w = window.__e2e;
      const stop = new AbortController();
      const events = [];
      if (${cancelAfter} !== null) setTimeout(() => stop.abort(), ${cancelAfter});
      const pipeline = ${stale} ? { ...w.${which}, revision: w.${which}.revision + 1 } : w.${which};
      const result = await w.run({
        pipeline, environmentId: w.environment.id, productionConfirmed: ${confirmed}, defaultTimeoutMs: 20000,
        signal: stop.signal, onStep: (s) => events.push(s.stepId + ':' + s.status),
      });
      if (!result.ok) return { error: result.failure.message };
      return {
        status: result.value.status,
        steps: result.value.steps.map((s) => [s.status, s.failure, s.httpStatus, s.sensitiveInputs]),
        leaked: JSON.stringify(result.value).includes('e2e-secret-value'),
        events,
      };
    })()`);

  check("saved pipeline runs with its secret", await run("chain"), {
    status: "passed",
    steps: [["passed", null, 200, true], ["passed", null, 200, true]],
    leaked: false,
    events: ["1:running", "1:passed", "2:running", "2:passed"],
  });
  check("server got the secret and the bound value", seen, ["/a e2e-secret-value", "/b?t=tok-1"]);

  seen.length = 0;
  check("production needs confirmation", await run("chain", { confirmed: false }), {
    error: "Confirm the production environment before running.",
  });
  check("stale pipeline is refused", await run("chain", { stale: true }), {
    error: "Pipeline changed. Reload before running.",
  });
  check("nothing sent when refused", seen, []);

  check("cancel", await run("hang", { cancelAfter: 2000 }), {
    status: "cancelled",
    steps: [["cancelled", null, null, false], ["skipped", null, null, false]],
    leaked: false,
    events: ["1:running", "1:cancelled", "2:skipped"],
  });
} finally {
  const left = await evalJs(`(async () => {
    const w = window.__e2e;
    if (!w) return 'nothing seeded';
    for (const p of [w.chain, w.hang]) if (p) await w.db.from('pipelines').delete().eq('id', p.id);
    if (w.environment) await w.removeEnvironment();
    if (w.collection) await w.db.from('collections').delete().eq('id', w.collection.id);
    const { data } = await w.db.from('pipelines').select('id').like('name', 'E2E pipe%');
    return data.length + ' test pipelines left';
  })()`);
  console.log("cleanup:", left);
  ws.close();
  server.closeAllConnections();
  server.close();
}
process.exit(failed ? 1 : 0);
