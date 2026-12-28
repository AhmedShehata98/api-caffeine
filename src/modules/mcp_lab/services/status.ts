import type { Connection } from "../store/connections";

export function connectionLabel(connection: Connection | undefined): "Connected" | "Auth needed" | "Disconnected" | "Idle" {
  if (connection?.phase === "connected") return "Connected";
  if (connection?.phase !== "disconnected") return "Idle";
  return connection.failure?.code === "auth_required" ? "Auth needed" : "Disconnected";
}
