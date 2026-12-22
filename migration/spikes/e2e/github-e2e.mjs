// Starts "Continue with GitHub" in the running dev app, then waits for the user to
// approve in the browser. Prints steps only.
const pages = await (await fetch("http://127.0.0.1:9222/json")).json();
const ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const w = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); w.get(d.id)?.(d); };
const ev = (expression) => new Promise((res) => { const n = ++id; w.set(n, res); ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true } })); }).then((r) => r.result.result.value);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = () => ev(`document.body.innerText.slice(0,300)`);
if (await ev(`!!document.querySelector('nav[aria-label="Sections"]')`)) {
  await ev(`document.querySelector('nav button[aria-label]:not([aria-label*="theme"])').click()`);
  await sleep(600);
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Sign out').click()`);
  await sleep(1500);
}
console.log("start:", (await ev(`document.querySelector('h1')?.textContent`)));
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Continue with GitHub')).click()`);
await sleep(1500);
console.log("after click:", await ev(`document.querySelector('h1')?.textContent`));
console.log("waiting up to 3 minutes for GitHub approval...");
for (let i = 0; i < 90; i++) {
  await sleep(2000);
  if (await ev(`!!document.querySelector('nav[aria-label="Sections"]')`)) {
    console.log("SIGNED IN. avatar:", await ev(`document.querySelector('nav button[aria-label]:not([aria-label*="theme"])')?.getAttribute('aria-label')`));
    ws.close(); process.exit(0);
  }
  const h = await ev(`document.querySelector('h1')?.textContent`);
  if (h === "Log in") { console.log("back at Log in:", await ev(`document.querySelector('[role=alert]')?.textContent`)); ws.close(); process.exit(1); }
}
console.log("timeout"); ws.close(); process.exit(2);
