import { llmProviders, type LlmProvider, type LlmProviderId } from "../../constants/llmProviders";
import { shapePolygon } from "../../services/shapes";

const groups = [
  { id: "cloud", title: "Cloud" },
  { id: "local", title: "On this computer" },
  { id: "other", title: "Any other server" },
] as const;

const marks = ["cookie", "clover", "sun", "flower"] as const;

/** The provider's initial in one of the section's shapes; no logos. */
function Mark({ provider }: { provider: LlmProvider }) {
  const shape = marks[llmProviders.indexOf(provider) % marks.length] ?? "cookie";
  return (
    <span
      aria-hidden
      className="flex size-11 shrink-0 items-center justify-center bg-secondary-container font-headline text-xl text-on-secondary-container transition-[rotate] group-hover:rotate-45 motion-reduce:transition-none"
      style={{ clipPath: shapePolygon(shape) }}
    >
      <span className="transition-[rotate] group-hover:-rotate-45 motion-reduce:transition-none">
        {provider.name.charAt(0)}
      </span>
    </span>
  );
}

/** One click opens a new chat with that provider. */
export function ProviderPicker({ disabled, onPick }: { disabled: boolean; onPick: (provider: LlmProviderId) => void }) {
  return (
    <div className="mt-3 flex flex-col gap-4">
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`providers-${group.id}`} className="flex flex-col gap-2">
          <h2 id={`providers-${group.id}`} className="text-title-m font-semibold">
            {group.title}
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-2">
            {llmProviders
              .filter((p) => p.group === group.id)
              .map((provider) => (
                <li key={provider.id} className="flex">
                  <button
                    type="button"
                    disabled={disabled}
                    className="group state-layer flex min-h-18 w-full items-center gap-3 rounded-2xl bg-stream-raise px-3 text-left transition-[border-radius] hover:rounded-[2.25rem] disabled:text-on-surface/38"
                    onClick={() => onPick(provider.id)}
                  >
                    <Mark provider={provider} />
                    <span className="min-w-0 truncate text-title-s font-semibold">{provider.name}</span>
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
