import { CodeView } from "../../../components/CodeView";
import { Switch } from "../../../components/Switch";
import { draftEdits } from "../services/draftEdits";
import type { HttpRequestDraft } from "../services/models";

/** The "Test" tab: switch the schema test on and write the schema. Port of `ResponseSchemaTab`. */
export function ResponseSchemaTab({ draft }: { draft: HttpRequestDraft }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-2 pt-1">
        <Switch
          label="Test schema"
          description="Validate the response against JSON Schema"
          checked={draft.responseSchemaEnabled}
          onCheckedChange={draftEdits.setResponseSchemaEnabled}
        />
      </div>
      <div className="min-h-0 flex-1 px-2 pb-2">
        <CodeView
          label="Response JSON schema"
          value={draft.responseSchemaSource}
          language="json"
          placeholder="Enter JSON Schema"
          onChange={draftEdits.setResponseSchemaSource}
        />
      </div>
    </div>
  );
}
