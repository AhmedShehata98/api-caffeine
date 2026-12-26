// A stdio MCP server for tests. Port of test/fixtures/mcp/stdio_peer.dart.
import { spawn } from "node:child_process";
import readline from "node:readline";

const args = process.argv.slice(2);
const mode = (args.find((a) => a.startsWith("--fixture=")) ?? "--fixture=basic").slice(10);
const secret = process.env.MCP_TEST_SECRET ?? "";
const methods = [];
let waitingCall = null;

const write = (value) => process.stdout.write(typeof value === "string" ? value + "\n" : JSON.stringify(value) + "\n");
const reply = (id, result) => write({ jsonrpc: "2.0", id, result, "x-wire-extension": true });
const serverInfo = { name: "fixture", version: "1" };
const capabilities = () =>
  mode === "tools" ? { tools: {} } : mode === "primitives" ? { resources: {}, prompts: {}, completions: {} } : {};
const resourcePages = [
  [{ uri: "file:///a.txt", name: "a", title: "Alpha", mimeType: "text/plain" }],
  [{ uri: "file:///b.bin", name: "b", mimeType: "application/octet-stream" }],
];
const prompts = [
  { name: "greet", title: "Greeting", description: "Says hello", arguments: [{ name: "who", required: true }, { name: "tone" }] },
  { name: "plain" },
];
const toolPages = [
  [
    {
      name: "echo",
      title: "Echo",
      description: "Returns its arguments.",
      inputSchema: {
        type: "object",
        required: ["text"],
        properties: { text: { type: "string", description: "What to say" }, times: { type: "integer", default: 1 } },
      },
      outputSchema: { type: "object", required: ["arguments"], properties: { arguments: { type: "object" } } },
      annotations: { readOnlyHint: true },
    },
    {
      name: "wipe",
      description: "Removes a path.",
      inputSchema: { type: "object", properties: { path: { type: "string" } } },
      annotations: { destructiveHint: true },
    },
    { name: "fail", inputSchema: { type: "object" } },
  ],
  [
    { name: "raw-only", description: "Needs raw JSON.", inputSchema: { type: "object", properties: { n: { type: "integer", minimum: 1 } } } },
    { name: "pending", inputSchema: { type: "object" } },
    { name: "never", inputSchema: { type: "object" } },
  ],
];

if (mode === "startup") {
  write(`startup ${secret}`);
  process.stderr.write(`startup ${secret}\n`);
}
if (mode === "hang") setInterval(() => {}, 1000);

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const value = JSON.parse(line);
  const { method, id, params } = value;
  if (method === undefined && id === "server-request") {
    reply(waitingCall, { clientErrorCode: value.error.code });
    return;
  }
  methods.push(method);
  // Never answers the handshake, so the client is still opening.
  if (mode === "silent") return;
  if (method === "initialize") {
    reply(id, { protocolVersion: mode === "old" ? "1999-01-01" : "2025-11-25", capabilities: capabilities(), serverInfo });
  } else if (method === "server/discover") {
    if (mode === "legacy-only") write({ jsonrpc: "2.0", id, error: { code: -32601, message: "no" } });
    else reply(id, { supportedVersions: ["2026-07-28"], capabilities: {}, serverInfo });
  } else if (method === "resources/list") {
    reply(id, params?.cursor ? { resources: resourcePages[1] } : { resources: resourcePages[0], nextCursor: "r2" });
  } else if (method === "resources/templates/list") {
    reply(id, { resourceTemplates: [{ uriTemplate: "file:///{+path}{?q}", name: "files", description: "Any file" }] });
  } else if (method === "resources/read") {
    if (params.uri === "file:///a.txt") reply(id, { contents: [{ uri: params.uri, mimeType: "text/plain", text: "alpha" }] });
    else if (params.uri === "file:///b.bin") reply(id, { contents: [{ uri: params.uri, blob: "AAEC" }] });
    else if (params.uri === "file:///bad") reply(id, { contents: [{ uri: params.uri }] });
    else write({ jsonrpc: "2.0", id, error: { code: -32002, message: "not found" } });
  } else if (method === "prompts/list") {
    reply(id, { prompts });
  } else if (method === "prompts/get") {
    reply(id, {
      description: "Greeting for " + params.arguments.who,
      messages: [{ role: "user", content: { type: "text", text: `Hello ${params.arguments.who}` } }],
    });
  } else if (method === "completion/complete") {
    reply(id, { completion: { values: [params.argument.value + "1", params.argument.value + "2"], total: 2, hasMore: false, seen: params.context ?? null } });
  } else if (method === "tools/list") {
    reply(id, params?.cursor ? { tools: toolPages[1] } : { tools: toolPages[0], nextCursor: "p2" });
  } else if (method === "tools/call" && mode === "tools") {
    const { name, arguments: given } = params;
    if (name === "never") return;
    if (name === "echo") {
      reply(id, { content: [{ type: "text", text: JSON.stringify(given) }], structuredContent: { arguments: given } });
    } else if (name === "fail") {
      reply(id, { content: [{ type: "text", text: "it failed" }], isError: true });
    } else if (name === "pending") {
      reply(id, { resultType: "input_required", content: [] });
    } else {
      reply(id, { content: [{ type: "text", text: `${name} done` }] });
    }
  } else if (method === "tools/call") {
    if (params.name === "binary-20-mib") {
      reply(id, { content: [{ type: "image", mimeType: "image/png", data: Buffer.alloc(20 * 1024 * 1024).toString("base64") }] });
      return;
    }
    if (params.name === "oversized-frame") {
      for (let i = 0; i < 513; i++) process.stdout.write("x".repeat(64 * 1024));
      return;
    }
    if (params.name === "spawn-child") {
      const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
      reply(id, { pid: child.pid, serverPid: process.pid });
      return;
    }
    if (params.name === "exit-leaving-child") {
      const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
      process.stderr.write(`child ${child.pid}\n`, () => process.exit(3));
      return;
    }
    if (mode === "crash") {
      process.stderr.write(`crash ${secret}\n`, () => process.exit(7));
      return;
    }
    if (mode === "hang" || params.name === "never") return;
    if (mode === "noisy") {
      write(`noise ${secret}`);
      write('{"jsonrpc":"2.0","method":123,"id":999,"result":{}}');
      const split = Math.floor(secret.length / 2);
      process.stderr.write(secret.slice(0, split));
      process.stderr.write(secret.slice(split) + "\n");
    }
    if (params.name === "ask") {
      waitingCall = id;
      write({ jsonrpc: "2.0", id: "server-request", method: "sampling/createMessage", params: {} });
    } else {
      reply(id, {
        resultType: params.name === "needs-input" ? "input_required" : "complete",
        content: [{ type: "text", text: secret }],
        args,
        cwd: process.cwd(),
        foo: process.env.FOO,
        parentLeaked: "UNRELATED_PRIVATE_KEY" in process.env,
        methods,
        observedMeta: params._meta,
      });
    }
  }
});
