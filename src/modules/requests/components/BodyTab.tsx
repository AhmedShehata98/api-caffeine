import { ToggleGroup } from "radix-ui";

import { CodeView } from "../../../components/CodeView";
import { KeyValueTable } from "./KeyValueTable";
import type { BodyType, RequestBody } from "../services/models";

const types: { value: BodyType; label: string }[] = [
  { value: "none", label: "none" },
  { value: "json", label: "JSON" },
  { value: "formData", label: "form-data" },
  { value: "urlEncoded", label: "x-www-form-urlencoded" },
  { value: "raw", label: "raw" },
];

/** JSON and raw share one text, so it survives switching between them. */
interface Props {
  body: RequestBody;
  onChange: (body: RequestBody) => void;
  noneText?: string;
}

export function BodyTab({ body, onChange, noneText = "This request has no body." }: Props) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ToggleGroup.Root
        type="single"
        aria-label="Body type"
        value={body.type}
        onValueChange={(value) => {
          const type = types.find((t) => t.value === value)?.value;
          if (type) onChange({ ...body, type });
        }}
        className="scrollbar-none flex shrink-0 gap-2 overflow-x-auto p-2"
      >
        {types.map((t) => (
          <ToggleGroup.Item
            key={t.value}
            value={t.value}
            className="state-layer h-8 shrink-0 rounded-tag border border-input-border px-3 text-label-l whitespace-nowrap data-[state=on]:border-transparent data-[state=on]:bg-primary-container data-[state=on]:text-on-primary-container pointer-coarse:h-12"
          >
            {t.label}
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>
      <div className="min-h-0 flex-1">
        {body.type === "none" ? (
          <div className="flex h-full items-center justify-center text-sm text-on-surface-variant">{noneText}</div>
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
