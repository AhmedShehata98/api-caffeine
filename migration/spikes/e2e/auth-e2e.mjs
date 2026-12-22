// Drives the real Tauri window over the WebView2 debug port (9222). Start the app with
//   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 npx tauri dev
// and local Supabase running. Prints steps, never secrets.
import fs from "node:fs";
import path from "node:path";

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (expr, label, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evalJs(expr)) return;
    await sleep(150);
  }
  throw new Error(`timeout: ${label}`);
};
const step = (s) => console.log("•", s);

const helpers = `
  window.__set = (label, v) => {
    const l=[...document.querySelectorAll('label')].find(x=>x.textContent.trim()===label);
    const el=document.getElementById(l.htmlFor);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  };
  window.__click = (name) => {
    const b=[...document.querySelectorAll('button')].find(x=>(x.getAttribute('aria-label')||x.textContent).trim()===name);
    if(!b) throw new Error('no button '+name); b.click();
  };
  window.__heading = () => document.querySelector('h1')?.textContent;
  true`;

async function mailCode(to) {
  for (let i = 0; i < 40; i++) {
    const list = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=to:${encodeURIComponent(to)}`)).json();
    const m = list.messages?.[0];
    if (m) {
      const mail = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${m.ID}`)).json();
      const code = /\b(\d{6})\b/.exec(mail.Text)?.[1];
      if (code) return code;
    }
    await sleep(300);
  }
  throw new Error("no mail");
}

await send("Runtime.enable");
await evalJs(helpers);
const email = `e2e-${Date.now()}@example.test`;
const password = "e2e-password-1";

if (await evalJs(`!!document.querySelector('nav[aria-label="Sections"]')`)) {
  step("(left signed in by an earlier run: signing out first)");
  await evalJs(`document.querySelector('nav button[aria-label]:not([aria-label*="theme"])')?.click(); true`);
  await until(`!!document.querySelector('[role=dialog]')`, "dialog");
  await evalJs(`__click('Sign out')`);
}
step("signed-out screen shows Log in");
await until(`window.__heading()==='Log in'`, "log in heading");

step("create an account");
await evalJs(`__click('Create an account')`);
await until(`window.__heading()==='Create your account'`, "sign up heading");
await evalJs(`__set('Full name','E2E Tester'); __set('Email','${email}'); __set('Password','${password}'); true`);
await evalJs(`__click('Create account')`);
await until(`window.__heading()==='Confirm your email'`, "confirm heading");

step("confirm with the emailed code");
const code = await mailCode(email);
await evalJs(`__set('Code','${code}'); true`);
await evalJs(`__click('Confirm email')`);
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "workspace after sign-up");

step("account avatar shows the user");
await until(`!!document.querySelector('button[aria-label="E2E Tester"]')`, "avatar");

const dir = path.join(process.env.APPDATA, "io.github.ahmedshehata98.api-caffeine");
const secrets = fs.readFileSync(path.join(dir, "secrets.json"), "utf8");
const keys = Object.keys(JSON.parse(secrets));
step(`secrets.json keys: ${keys.join(", ")}`);
if (!keys.some((k) => k.startsWith("sb-"))) throw new Error("no session key stored");
if (secrets.includes("access_token") || secrets.includes("refresh_token")) throw new Error("session stored in plain text");
step(`secrets.json is ${secrets.length} bytes and has no plain-text tokens`);

step("reload the window: the session is restored from the device store");
await send("Page.reload");
await sleep(1500);
await evalJs(helpers).catch(() => {});
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "workspace after reload", 20000);
await until(`!!document.querySelector('button[aria-label="E2E Tester"]')`, "avatar after reload");

step("sign out from the Account dialog");
await evalJs(`document.querySelector('button[aria-label="E2E Tester"]').click(); true`);
await until(`!!document.querySelector('[role=dialog]')`, "dialog");
await evalJs(helpers);
await evalJs(`__click('Sign out')`);
await until(`window.__heading()==='Log in'`, "back at log in");
const after = JSON.parse(fs.readFileSync(path.join(dir, "secrets.json"), "utf8"));
step(`after sign-out keys: ${Object.keys(after).join(", ") || "(none)"}`);

step("log in again with the password");
await evalJs(`__set('Email','${email}'); __set('Password','${password}'); true`);
await evalJs(`__click('Log in')`);
await until(`!!document.querySelector('nav[aria-label="Sections"]')`, "workspace after log in");

step("a sign-in callback link from a second launch reaches the running app and shows its error");
const { spawnSync } = await import("node:child_process");
const exe = path.resolve("../../../tauri/src-tauri/target/debug/api-caffeine.exe");
const url = "api-caffeine-beta://auth-callback?error=access_denied&error_code=access_denied&error_description=Access+denied";
const second = spawnSync(exe, [url], { timeout: 15000 });
step(`second launch exited with code ${second.status}`);
await until(`[...document.querySelectorAll('[role=status] div')].some(d=>d.textContent==='GitHub sign-in was cancelled.')`, "toast from link");
console.log("PASS");
ws.close();
