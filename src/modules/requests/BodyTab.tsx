import { CodeView } from "../../lib/ui/CodeView";
import { KeyValueTable } from "./KeyValueTable";
import type { BodyType, RequestBody } from "./models";

const types: { value: BodyType; label: string }[] = [
  { value: "none", label: "none" },
  { value: "json", label: "JSON" },
  { value: "formData", label: "form-data" },
  { value: "urlEncoded", label: "x-www-form-urlencoded" },
  { value: "raw", label: "raw" },
];

/** JSON and raw share one text, so it survives switching between them. */
export function BodyTab({ body, onChange }: { body: RequestBody; onChange: (body: RequestBody) => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="radiogroup" aria-label="Body type" className="flex gap-2 overflow-x-auto p-2">
        {types.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={body.type === t.value}
            onClick={() => onChange({ ...body, type: t.value })}
            className={`h-8 shrink-0 rounded-tag border px-3 text-sm whitespace-nowrap ${
              body.type === t.value
                ? "border-transparent bg-primary-container text-on-primary-container"
                : "border-outline text-on-surface hover:bg-surface-high"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {body.type === "none" ? (
          <div className="flex h-full items-center justify-center text-sm">This request has no body.</div>
        ) : null}
        {body.type === "json" || body.type === "raw" ? (
          <div className="h-full px-2 pb-2">
            <CodeView
              label={body.type === "json" ? "JSON body" : "Raw body"}
              value={body.text}
              language={body.type === "json" ? "json" : null}
              placeholder={body.type === "json" ? "{ }" : "Raw text"}
              onChange={(text) => onChange({ ...body, text })}
            />
          </div>
        ) : null}
        {body.type === "formData" || body.type === "urlEncoded" ? (
          <KeyValueTable label="Body fields" items={body.fields} onChange={(fields) => onChange({ ...body, fields })} />
        ) : null}
      </div>
    </div>
  );
}
