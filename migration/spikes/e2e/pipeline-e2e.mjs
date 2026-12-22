// Drives the pipeline commands in the real Tauri window (WebView2 debug port 9222): a chained
// run with events and authorization, a refused step, and a cancel. Needs no sign-in and no
// Supabase. It hosts its own server on 127.0.0.1:4010.
import http from "node:http";

const seen = [];
const server = http.createServer((req, res) => {
  seen.push(req.url);
  if (req.url === "/hang") return;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(req.url === "/a" ? { token: "tok-1" } : { ok: true }));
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
  if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception ?? r.result.exceptionDetails));
  return r.result.result.value;
};

// Runs in the window: what `lib/ipc/pipelines.ts` does, without the bundle.
const run = (name, steps, { allow = true, cancelAfter = null } = {}) =>
  evalJs(`(async () => {
    const t = window.__TAURI_INTERNALS__;
    const runId = ${JSON.stringify(name)};
    const events = [];
    const channel = t.transformCallback((raw) => {
      const event = raw.message;
      if (!event) return;
      if (event.type === "step") events.push(event.result.stepId + ":" + event.result.status);
      else {
        events.push("authorize:" + event.requestId);
        t.invoke("answer_pipeline_authorization", { runId, callId: event.callId, allowed: ${allow} });
      }
    });
    const draft = (path) => ({ url: "http://127.0.0.1:4010" + path });
    if (${cancelAfter} !== null) setTimeout(() => t.invoke("cancel_pipeline", { runId }), ${cancelAfter});
    const result = await t.invoke("run_pipeline", {
      runId,
      onEvent: "__CHANNEL__:" + channel,
      input: {
        pipelineId: runId,
        formatVersion: 1,
        definition: { steps: ${JSON.stringify(steps)} },
        requestDrafts: { a: draft("/a"), b: draft("/b"), hang: draft("/hang") },
        environment: {},
        secretEnvironmentKeys: [],
        defaultTimeoutMs: 20000,
      },
    });
    return { status: result.status, steps: result.steps.map((s) => [s.status, s.failure, s.httpStatus]), events };
  })()`);

const step = (stepId, requestId, extra = {}) => ({
  id: stepId,
  name: stepId,
  requestId,
  kind: "http_request",
  enabled: true,
  overrides: [],
  assertions: [],
  ...extra,
});
let failed = false;
const check = (label, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  failed ||= !same;
  console.log(same ? "PASS" : "FAIL", label, same ? "" : JSON.stringify(got));
};

try {
  const bind = {
    target: { kind: "query", key: "t" },
    operation: "set",
    value: { kind: "reference", source: "step", stepId: "1", path: ["body", "token"] },
  };
  check("chained run", await run("e2e-chain", [step("1", "a"), step("2", "b", { overrides: [bind] })]), {
    status: "passed",
    steps: [["passed", null, 200], ["passed", null, 200]],
    events: ["1:running", "authorize:a", "1:passed", "2:running", "authorize:b", "2:passed"],
  });
  check("binding reached the server", seen, ["/a", "/b?t=tok-1"]);

  seen.length = 0;
  check("refused step", await run("e2e-deny", [step("1", "a")], { allow: false }), {
    status: "failed",
    steps: [["failed", "unauthorized", null]],
    events: ["1:running", "authorize:a", "1:failed"],
  });
  check("nothing sent when refused", seen, []);

  check("cancel", await run("e2e-cancel", [step("1", "hang"), step("2", "a")], { cancelAfter: 700 }), {
    status: "cancelled",
    steps: [["cancelled", null, null], ["skipped", null, null]],
    events: ["1:running", "authorize:hang", "1:cancelled", "2:skipped"],
  });
} finally {
  ws.close();
  server.closeAllConnections();
  server.close();
}
process.exit(failed ? 1 : 0);
