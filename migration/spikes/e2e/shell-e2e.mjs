// Real Tauri window (WebView2 debug port 9222): bundled fonts, theme colours, reduced motion, no outside requests.
import fs from "node:fs";
import path from "node:path";

const shots = process.env.SHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });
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
const shot = async (name) => {
  if (!shots) return;
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.result.data, "base64"));
};
const primary = () => evalJs(`getComputedStyle(document.documentElement).getPropertyValue('--c-primary').trim()`);

await send("Runtime.enable");
await send("Page.reload");
await sleep(3000);
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "signed-in app");

// Fonts: the three families are loaded from the app itself.
await evalJs(`Promise.all(["Inter","JetBrainsMono","GoogleSansFlex"].map(f=>document.fonts.load('16px '+f)))`);
const fonts = await evalJs(`["Inter","JetBrainsMono","GoogleSansFlex"].map(f=>[f, document.fonts.check('16px '+f)])`);
console.log("fonts loaded:", JSON.stringify(fonts));
const origins = await evalJs(`[...new Set(performance.getEntriesByType('resource').map(e=>new URL(e.name).origin))]`);
console.log("resource origins:", JSON.stringify(origins));

// Theme: dark first, then light.
await evalJs(`document.querySelector('nav[aria-label="Sections"] button[aria-label^="Switch to"]').click()`);
await sleep(600);
const first = [await evalJs(`document.documentElement.dataset.theme`), await primary()];
await shot("theme-a");
await evalJs(`document.querySelector('nav[aria-label="Sections"] button[aria-label^="Switch to"]').click()`);
await sleep(600);
const second = [await evalJs(`document.documentElement.dataset.theme`), await primary()];
await shot("theme-b");
console.log("themes:", JSON.stringify([first, second]));
const dark = [first, second].find(([t]) => t === "dark");
const light = [first, second].find(([t]) => t === "light");
console.log("dark primary #ff6a00:", dark?.[1] === "#ff6a00", "light primary #b84d00:", light?.[1] === "#b84d00");

// Reduced motion: transitions collapse.
const duration = () => evalJs(`getComputedStyle(document.querySelector('nav[aria-label="Sections"] a span')).transitionDuration`);
const normal = await duration();
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
await sleep(200);
const reduced = await duration();
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
console.log("transition normal:", normal, "reduced:", reduced);
process.exit(0);
