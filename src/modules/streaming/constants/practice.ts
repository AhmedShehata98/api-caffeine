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

export const practiceExamples: Record<"sse" | "websocket" | "webrtc", readonly PracticeExample[]> = {
  sse: [
    { id: "ai", name: "AI answer", description: "Reasoning, then an answer in small chunks.", preview: "answer" },
    {
      id: "notifications",
      name: "Notifications",
      description: "An order or payment event every 1.5 s.",
      preview: "notices",
    },
    { id: "values", name: "Live values", description: "Two numbers that change twice a second.", preview: "values" },
  ],
  websocket: [
    {
      id: "chat",
      name: "Chat",
      description: "A room that answers what you say.",
      preview: "chat",
      messages: [{ name: "Say hello", text: '{"type":"message","text":"Hello!","id":"hello"}', onConnect: false }],
    },
    {
      id: "prices",
      name: "Live prices",
      description: "Two prices, after a subscribe message.",
      preview: "values",
      messages: [
        { name: "Subscribe", text: '{"type":"subscribe"}', onConnect: true },
        { name: "Unsubscribe", text: '{"type":"unsubscribe"}', onConnect: false },
      ],
    },
  ],
  webrtc: [],
};
