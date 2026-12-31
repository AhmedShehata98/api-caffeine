/** A connection to the server on this computer is saved under this scheme. */
export const practiceScheme = "practice:";

export const isPractice = (url: string): boolean => url.trim().startsWith(practiceScheme);

interface PracticeMessage {
  name: string;
  text: string;
  onConnect: boolean;
}

export interface PracticeExample {
  /** What follows `practice:` in the address. */
  id: string;
  name: string;
  description: string;
  preview?: "answer" | "notices" | "values" | "chat";
  /** JSON messages a WebSocket example starts with. */
  messages?: readonly PracticeMessage[];
}

export const practiceExamples: Record<"sse" | "websocket" | "webrtc" | "llm", readonly PracticeExample[]> = {
  sse: [
    { id: "ai", name: "AI answer", description: "Reasoning and text, joined as they arrive", preview: "answer" },
    {
      id: "notifications",
      name: "Notifications",
      description: "Events with IDs, so you can drop and resume",
      preview: "notices",
    },
    { id: "values", name: "Live values", description: "Numbers as lines, twice a second", preview: "values" },
  ],
  websocket: [
    {
      id: "chat",
      name: "Chat",
      description: "WebSocket. A room that answers you",
      preview: "chat",
      messages: [{ name: "Say hello", text: '{"type":"message","text":"Hello!","id":"hello"}', onConnect: false }],
    },
    {
      id: "prices",
      name: "Live prices",
      description: "Prices after a subscribe message",
      preview: "values",
      messages: [
        { name: "Subscribe", text: '{"type":"subscribe"}', onConnect: true },
        { name: "Unsubscribe", text: '{"type":"unsubscribe"}', onConnect: false },
      ],
    },
  ],
  webrtc: [{ id: "echo", name: "Echo peer", description: "Data channels on this computer. Every message comes back" }],
  llm: [{ id: "llm", name: "Practice model", description: "No key needed. It answers on this computer, as a real API would" }],
};
