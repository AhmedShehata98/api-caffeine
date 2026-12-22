import { basicSetup } from "codemirror";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { json } from "@codemirror/lang-json";
import { SearchCursor } from "@codemirror/search";

const out = document.getElementById("out");
const results = (window.__results = {});
const log = (k, v) => { results[k] = v; out.textContent = JSON.stringify(results, null, 1); };
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const t = async (fn) => { const s = performance.now(); const v = await fn(); return [performance.now() - s, v]; };
const params = new URLSearchParams(location.search);
const targetBytes = Number(params.get("mb") ?? 5) * 1024 * 1024;

function makeData() {
  const items = [];
  let size = 0, i = 0;
  while (size < targetBytes) {
    const o = { id: i, uuid: crypto.randomUUID(), name: `Item ${i} café ✓`, active: i % 3 === 0, score: Math.random() * 1000,
      tags: ["alpha", "beta", `t${i % 17}`], address: { street: `${i} Main St`, city: "Springfield", geo: { lat: 40 + Math.random(), lng: -70 - Math.random() } },
      history: Array.from({ length: 3 }, (_, k) => ({ at: 1700000000 + i * 60 + k, event: "update", ok: true })) };
    items.push(o); size += JSON.stringify(o).length + 1; i++;
  }
  return items;
}

async function run() {
  const data = makeData();
  const compact = JSON.stringify(data);
  log("compactBytes", compact.length);

  let [ms] = await t(() => JSON.parse(compact)); log("mainThreadParseMs", Math.round(ms));
  let pretty; [ms, pretty] = await t(() => JSON.stringify(JSON.parse(compact), null, 2));
  log("mainThreadParsePrettyMs", Math.round(ms)); log("prettyBytes", pretty.length);
  log("prettyLines", pretty.split("\n").length);
  const heap0 = performance.memory?.usedJSHeapSize ?? 0;

  // Long-task observer for the whole editor phase.
  const longTasks = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => longTasks.push(Math.round(e.duration)))).observe({ entryTypes: ["longtask"] }); } catch {}

  let view;
  [ms] = await t(async () => {
    view = new EditorView({ parent: document.getElementById("ed"), state: EditorState.create({ doc: pretty, extensions: [basicSetup, json(), EditorState.readOnly.of(true)] }) });
    await frame(); await frame();
  });
  log("editorCreateToFirstPaintMs", Math.round(ms));
  log("renderedLines", view.dom.querySelectorAll(".cm-line").length);
  log("heapGrowthMB", Math.round(((performance.memory?.usedJSHeapSize ?? 0) - heap0) / 1048576));

  // Scroll from top to bottom, recording frame times.
  const sc = view.scrollDOM; const total = sc.scrollHeight - sc.clientHeight;
  const frames = []; let last = performance.now();
  for (let i = 1; i <= 150; i++) { sc.scrollTop = (total * i) / 150; await frame(); const n = performance.now(); frames.push(n - last); last = n; }
  frames.sort((a, b) => a - b);
  log("scrollFrames", { count: frames.length, p50: +frames[Math.floor(frames.length * .5)].toFixed(1), p95: +frames[Math.floor(frames.length * .95)].toFixed(1), max: +frames[frames.length - 1].toFixed(1), over33ms: frames.filter((f) => f > 33).length });
  log("scrollHeightPx", Math.round(sc.scrollHeight));

  // Search: a unique string near the end, then every key "id".
  const needle = `Item ${data.length - 5} café`;
  [ms] = await t(() => { const c = new SearchCursor(view.state.doc, needle); c.next(); return c.done ? -1 : c.value.from; }); log("searchUniqueNearEndMs", Math.round(ms));
  let count = 0; [ms] = await t(() => { const c = new SearchCursor(view.state.doc, '"id"'); while (!c.next().done) count++; });
  log("searchAllMatchesMs", Math.round(ms)); log("searchAllMatchesCount", count);

  // Copy the whole body (what a "copy body" button does).
  [ms] = await t(() => view.state.doc.toString().length); log("docToStringMs", Math.round(ms));
  log("longTasksMs", longTasks);

  if (params.get("single") === "1") {
    view.destroy();
    const s = performance.now();
    const v2 = new EditorView({ parent: document.getElementById("ed"), state: EditorState.create({ doc: compact, extensions: [basicSetup, json(), EditorState.readOnly.of(true)] }) });
    await frame(); await frame();
    log("singleLine5MBFirstPaintMs", Math.round(performance.now() - s));
    v2.destroy();
  }
  log("done", true);
}
run().catch((e) => log("error", String(e?.stack ?? e)));
