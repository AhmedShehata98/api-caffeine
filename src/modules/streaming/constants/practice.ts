/** A connection to the server on this computer is saved under this scheme. */
export const practiceScheme = "practice:";

export const isPractice = (url: string): boolean => url.trim().startsWith(practiceScheme);

export const practiceExamples = [
  { id: "ai", name: "AI answer", description: "Reasoning, then an answer in small chunks." },
  { id: "notifications", name: "Notifications", description: "An order or payment event every 1.5 s." },
  { id: "values", name: "Live values", description: "Two numbers that change twice a second." },
] as const;

export type PracticeExample = (typeof practiceExamples)[number];

export const practicePreviews = { ai: "answer", notifications: "notices", values: "values" } as const;
