// A real Socket.IO server for stream_socketio.rs. Prints its port, and stops when stdin ends.
import http from "node:http";
import { Server } from "socket.io";

const web = http.createServer();
const io = new Server(web, {
  pingInterval: 300,
  pingTimeout: 300,
  maxHttpBufferSize: 1e6,
  connectionStateRecovery: { maxDisconnectionDuration: 60_000 },
});
// A namespace whose clients are never remembered.
const forgetful = io.of("/forgetful");
forgetful.adapter.restoreSession = () => null;

const support = io.of("/support");
support.use((socket, next) =>
  socket.handshake.auth.token === "let-me-in" ? next() : next(new Error("bad token")),
);
for (const namespace of [io.of("/"), support, forgetful]) {
  namespace.on("connection", (socket) => {
    socket.on("message", (...args) => {
      const ack = typeof args.at(-1) === "function" ? args.pop() : null;
      ack?.("got", ...args);
    });
    // Never answered.
    socket.on("silence", () => {});
    socket.on("who", () => socket.emit("you", socket.handshake.auth, socket.handshake.headers["x-trace"] ?? null));
    socket.on("transport", () => socket.emit("transport", socket.conn.transport.name));
    socket.on("ask", () => socket.emit("question", { q: 1 }, () => {}));
    socket.on("bytes", () => socket.emit("file", Buffer.from([0, 255, 7])));
    socket.on("upload", (body) => socket.emit("uploaded", { size: body.length, body }));
    socket.on("kick", () => socket.disconnect());
    socket.on("cut", () => socket.conn.close(true));
    // Sent to the room once the client is gone, so that it is missed.
    socket.on("later", (body) => setTimeout(() => namespace.to(socket.id).emit("later", body), 300));
    socket.emit("welcome", { room: namespace.name }, "nobody listed this");
  });
}

web.listen(0, "127.0.0.1", () => console.log(web.address().port));
process.stdin.on("end", () => process.exit(0)).resume();
