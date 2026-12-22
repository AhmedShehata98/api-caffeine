// A loopback MCP server over HTTP for tests. Port of test/fixtures/mcp/http_peer.dart
// and deprecated_sse_peer.dart. Tests steer it with POST /__control and read what it
// saw with GET /__state. It exits when its standard input closes.
import http from "node:http";

const SECRET = "http-canary+private";
const OLD_TOKEN = "old-endpoint-private";

const flags = {};
const state = { bodies: [], headers: [], urls: [], gets: 0, deletes: 0, reply: null };
const resumable = new Map();
let waiting = null;
let notifications = null;
let oldStream = null;

const json = (message) => JSON.stringify(message);
const event = (message) => `data: ${json(message)}\n\n`;
const openStream = (response) => response.writeHead(200, { "content-type": "text/event-stream" });
const finish = (response, status, headers = {}) => response.writeHead(status, headers).end();

async function read(request) {
  let text = "";
  for await (const chunk of request.setEncoding("utf8")) text += chunk;
  return text;
}

async function control(request, response) {
  const command = JSON.parse(await read(request));
  Object.assign(flags, command.flags);
  if (command.notify) notifications.write(event(command.notify));
  if (command.push) oldStream.write(`event: message\n${event(command.push)}`);
  if (command.end === "old") oldStream.end();
  if (command.end === "notifications") notifications.end();
  finish(response, 200);
}

function oldTransport(request, response, body) {
  const message = JSON.parse(body);
  state.bodies.push(message);
  state.headers.push(request.headers);
  state.urls.push(request.url);
  if (message.error) {
    state.reply = message.error.code;
  } else if (message.id !== undefined && (message.method === "initialize" || !flags.silentCalls)) {
    const result =
      message.method === "initialize"
        ? { protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "old", version: "1" } }
        : { id: message.id, text: SECRET, endpointEcho: OLD_TOKEN };
    oldStream.write(`event: message\n${event({ jsonrpc: "2.0", id: message.id, result })}`);
  }
  finish(response, 202);
}

function getRequest(request, response) {
  state.gets++;
  if (request.url === "/sse") {
    openStream(response);
    oldStream = response;
    response.write(
      flags.silentEndpoint
        ? ": waiting\n\n"
        : `event: endpoint\ndata: ${flags.endpoint ?? `/messages?sessionId=${OLD_TOKEN}`}\n\n`,
    );
    return;
  }
  const cursor = request.headers["last-event-id"];
  if (cursor === undefined) {
    if (flags.notificationStream) {
      if (flags.notificationStatus) return finish(response, flags.notificationStatus);
      openStream(response);
      response.write(": ready\n\n");
      notifications = response;
      return;
    }
    return finish(response, 405);
  }
  state.headers.push(request.headers);
  const message = resumable.get(cursor);
  resumable.delete(cursor);
  if (flags.resumeStatus) return finish(response, flags.resumeStatus);
  if (message === undefined) return finish(response, 400);
  openStream(response);
  response.end(`data: ${message}\n\n`);
}

async function handle(request, response) {
  if (request.url === "/__control") return control(request, response);
  if (request.url === "/__state") return response.end(json(state));
  if (request.method === "DELETE") {
    state.deletes++;
    if (flags.holdDelete) return;
    return finish(response, 405);
  }
  if (request.method === "GET") return getRequest(request, response);
  const text = await read(request);
  if (request.url.startsWith("/messages")) return oldTransport(request, response, text);
  const body = JSON.parse(text);
  state.bodies.push(body);
  state.headers.push(request.headers);
  const { method, id, params } = body;
  if (body.error && (id === "optional-ask" || id === "server-request")) {
    state.reply = body.error.code;
    finish(response, 202);
    if (id === "server-request") {
      waiting.response.end(
        event({ jsonrpc: "2.0", id: waiting.id, result: { clientErrorCode: body.error.code } }),
      );
    }
    return;
  }
  if (flags.status) {
    const status = flags.status;
    if (status !== 404) delete flags.status;
    return finish(response, status, { "retry-after": "2" });
  }
  if (id === undefined) return finish(response, 202);
  let result;
  const headers = { "set-cookie": "session=response-canary; Path=/" };
  const serverInfo = { name: "http-peer", version: "1" };
  if (method === "initialize") {
    headers["mcp-session-id"] = "fixture-session";
    result = { protocolVersion: "2025-11-25", capabilities: {}, serverInfo };
  } else if (method === "server/discover") {
    result = { supportedVersions: ["2026-07-28"], capabilities: {}, serverInfo };
  } else if (method === "tools/list") {
    const tool = (name, annotation, type = "string") => ({
      name,
      inputSchema: { type: "object", properties: { region: { type, "x-mcp-header": annotation } } },
    });
    result = { tools: [tool("routed", "Region"), tool("bad-name", "a b"), tool("bad-type", "Obj", "object")] };
  } else {
    if (flags.holdCalls) return;
    if (params.name === "ask") {
      waiting = { response, id };
      openStream(response);
      response.write(event({ jsonrpc: "2.0", id: "server-request", method: "sampling/createMessage", params: {} }));
      return;
    }
    result = {
      resultType: params.name === "needs-input" ? "input_required" : "complete",
      content: [{ type: "text", text: SECRET }],
      cookieEcho: "response-canary",
      observedMeta: params._meta,
      label: "雪",
    };
  }
  const message = json({ jsonrpc: "2.0", id, result, "x-wire-extension": true });
  if (flags.resume && method === "tools/call") {
    const cursor = `resume-${id}-${SECRET}`;
    resumable.set(cursor, message);
    openStream(response);
    response.end(`id: ${cursor}\nretry: 1\ndata:\n\ndata: {"cut"`);
    return;
  }
  if (flags.sse && method !== "initialize" && method !== "server/discover") {
    response.writeHead(200, { ...headers, "content-type": "text/event-stream" });
    if (flags.cut) return response.end('id: ignored\ndata: {"jsonrpc":');
    const split = message.indexOf(",") + 1;
    const bytes = Buffer.from(
      `: heartbeat\r\nid: ignored\r\ndata: ${message.slice(0, split)}\r\ndata: ${message.slice(split)}\r\n\r\n`,
    );
    const half = Math.floor(bytes.length / 2);
    response.write(bytes.subarray(0, half), () => response.end(bytes.subarray(half)));
    return;
  }
  response.writeHead(200, { ...headers, "content-type": "application/json" });
  response.end(flags.malformed ? `{"Authorization":"${SECRET}",broken` : message);
}

const server = http.createServer((request, response) => {
  // Clients cancel streams on purpose in several tests.
  response.on("error", () => {});
  handle(request, response).catch(() => response.destroy());
});
server.listen(0, "127.0.0.1", () => process.stdout.write(`${server.address().port}\n`));
process.stdin.on("end", () => process.exit(0)).resume();
