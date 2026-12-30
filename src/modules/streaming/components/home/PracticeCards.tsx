import { practiceExamples, type PracticeExample } from "../../constants/practice";
import type { StreamProtocol } from "../../services/models";
import { Art, type ArtKind } from "../Art";

const drawingOf: Record<string, ArtKind> = {
  ai: "answer",
  notifications: "orders",
  values: "prices",
  chat: "chat",
  prices: "prices",
};

/** Examples that work at once. One click opens and connects. */
export function PracticeCards({
  protocol,
  onStart,
}: {
  protocol: StreamProtocol;
  onStart: (example: PracticeExample) => void;
}) {
  return (
    <section aria-labelledby="practice-heading" className="mt-3 flex flex-col gap-3">
      <h2 id="practice-heading" className="text-title-m font-semibold">
        Try it with the practice server
      </h2>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(12.5rem,1fr))] gap-2">
        {practiceExamples[protocol].map((example) => (
          <li key={example.id} className="flex">
            <button
              type="button"
              className="state-layer flex w-full flex-col gap-0.5 rounded-3xl bg-stream-raise px-5 pt-3 pb-4 text-left transition-[border-radius] hover:rounded-[2.25rem]"
              onClick={() => onStart(example)}
            >
              <Art kind={drawingOf[example.id] ?? "answer"} className="max-h-36" />
              <span className="truncate text-title-m font-semibold">{example.name}</span>
              <span className="text-sm text-on-surface-variant">{example.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
