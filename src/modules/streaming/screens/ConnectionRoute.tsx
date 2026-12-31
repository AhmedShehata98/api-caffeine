import { useParams } from "@tanstack/react-router";
import { useState } from "react";

import { useStreamConnections } from "../hooks/useStreamConnections";
import { useStreamDrafts } from "../store/drafts";
import { ConnectionScreen } from "./ConnectionScreen";
import { LlmScreen } from "./LlmScreen";

/** A chat has its own screen; the other protocols share one. */
export function ConnectionRoute() {
  const { connectionId, protocol } = useParams({ strict: false });
  const opened = useStreamDrafts((s) => (connectionId ? s.open[connectionId]?.protocol : undefined));
  const listed = useStreamConnections().data?.find((c) => c.id === connectionId)?.protocol;
  const known = opened ?? listed ?? protocol;
  // The router drops the params before the screen has left, so the last kind is held.
  const [chat, setChat] = useState(known === "llm");
  if (connectionId !== undefined && chat !== (known === "llm")) setChat(known === "llm");
  return chat ? <LlmScreen /> : <ConnectionScreen />;
}
