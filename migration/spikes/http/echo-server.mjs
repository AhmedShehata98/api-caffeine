// Echo server for the HTTP fidelity spike. Reports exactly what the client sent.
// Also acts as an HTTP proxy: an absolute-form request line is echoed with proxied: true.
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

const port = Number(process.argv[2] ?? 4010);

const server = createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, `http://localhost:${port}`);
    const path = url.pathname;
    const proxied = /^https?:\/\//.test(req.url);
    const send = (status, headers, payload) => {
      res.writeHead(status, headers);
      res.end(payload);
    };
    const json = (obj, status = 200) =>
      send(status, { "content-type": "application/json" }, JSON.stringify(obj));

    if (path === "/echo") {
      return json({
        method: req.method,
        url: req.url,
        proxied,
        httpVersion: req.httpVersion,
        rawHeaders: req.rawHeaders,
        bodyBase64: body.toString("base64"),
        bodyLength: body.length,
      });
    }
    let m;
    if ((m = path.match(/^\/redirect\/(\d{3})$/))) {
      return send(Number(m[1]), { location: url.searchParams.get("to") ?? "/echo", "content-length": "0" });
    }
    if ((m = path.match(/^\/loop\/(\d+)$/))) {
      const n = Number(m[1]);
      return send(302, { location: n <= 1 ? "/echo" : `/loop/${n - 1}`, "content-length": "0" });
    }
    if ((m = path.match(/^\/status\/(\d{3})$/))) {
      return send(Number(m[1]), { "content-type": "text/plain" }, `status ${m[1]}`);
    }
    if (path === "/slow-headers") {
      await new Promise((r) => setTimeout(r, Number(url.searchParams.get("ms") ?? 3000)));
      return json({ ok: true });
    }
    if (path === "/slow-body") {
      // Headers now, first chunk now, then a stall longer than the client timeout.
      res.writeHead(200, { "content-type": "text/plain" });
      res.write("first;");
      await new Promise((r) => setTimeout(r, Number(url.searchParams.get("ms") ?? 3000)));
      return res.end("second");
    }
    if (path === "/dribble") {
      // Total time longer than the timeout, but a chunk always arrives inside it.
      res.writeHead(200, { "content-type": "text/plain" });
      for (let i = 0; i < 6; i++) {
        res.write(`chunk${i};`);
        await new Promise((r) => setTimeout(r, 400));
      }
      return res.end("done");
    }
    if (path === "/gzip") {
      return send(200, { "content-type": "text/plain", "content-encoding": "gzip" }, gzipSync("héllo gzip ✓"));
    }
    if (path === "/bad-utf8") {
      return send(200, { "content-type": "text/plain" }, Buffer.from([0x68, 0x69, 0xff, 0xfe, 0x21]));
    }
    if (path === "/head-check") {
      return send(200, { "content-type": "text/plain", "x-method": req.method }, req.method === "HEAD" ? undefined : "body");
    }
    if (path === "/big") {
      return send(200, { "content-type": "application/octet-stream" }, Buffer.alloc(Number(url.searchParams.get("bytes") ?? 1_000_000), 0x61));
    }
    if (path === "/set-cookie") {
      return send(200, { "set-cookie": ["a=1; Path=/", "b=2; Path=/"], "content-type": "text/plain" }, "cookies");
    }
    if (path === "/dup-headers") {
      return send(200, { "x-dup": ["one", "two"], "content-type": "text/plain" }, "dups");
    }
    send(404, { "content-type": "text/plain" }, "not found");
  });
});
server.listen(port, "127.0.0.1", () => console.log(`echo on ${port}`));
// Also reachable as localhost over IPv6, for the cross-host redirect scenario. Loopback only.
createServer(server.listeners("request")[0]).listen(port, "::1").on("error", () => {});
