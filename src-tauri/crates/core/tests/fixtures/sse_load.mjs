// Speed test server for NFR-1 to NFR-3: node sse_load.mjs [port], then connect to
// http://127.0.0.1:4999/?rate=1000&seconds=60&size=10240 from the app.
import http from "node:http";

const port = Number(process.argv[2] ?? 4999);

http
  .createServer((request, response) => {
    const query = new URL(request.url, "http://127.0.0.1").searchParams;
    const rate = Number(query.get("rate") ?? 1000);
    const total = rate * Number(query.get("seconds") ?? 60);
    const pad = "x".repeat(Number(query.get("size") ?? 10240));
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    const started = Date.now();
    let sent = 0;
    // Follows the clock, so a slow timer does not lower the rate.
    const timer = setInterval(() => {
      const due = Math.min(total, Math.floor(((Date.now() - started) * rate) / 1000));
      let chunk = "";
      for (; sent < due; sent += 1) chunk += `data: {"n":${sent + 1},"pad":"${pad}"}\n\n`;
      if (chunk) response.write(chunk);
      if (sent >= total) response.end();
    }, 10);
    response.on("close", () => clearInterval(timer));
  })
  .listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}/`));
