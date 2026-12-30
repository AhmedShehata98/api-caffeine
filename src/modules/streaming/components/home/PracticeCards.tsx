import { practiceExamples, type PracticeExample } from "../../constants/practice";
import type { StreamProtocol } from "../../services/models";

/** Examples that work at once. One click opens and connects. */
export function PracticeCards({
  protocol,
  onStart,
}: {
  protocol: StreamProtocol;
  onStart: (example: PracticeExample) => void;
}) {
  return (
    <section aria-labelledby="practice-heading" className="flex flex-col gap-2">
      <h2 id="practice-heading" className="text-sm font-medium">
        Practice on this computer
      </h2>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {practiceExamples[protocol].map((example) => (
          <li key={example.id} className="flex">
            <button
              type="button"
              className="state-layer flex w-full flex-col gap-1 rounded-card bg-surface-container p-3 text-left"
              onClick={() => onStart(example)}
            >
              <span className="truncate text-sm font-medium">{example.name}</span>
              <span className="text-xs text-on-surface-variant">{example.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
