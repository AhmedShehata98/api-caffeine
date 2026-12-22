import { Tabs } from "radix-ui";
import { useState } from "react";

import { AuthTab } from "./AuthTab";
import { BodyTab } from "./BodyTab";
import { draftEdits } from "./draftEdits";
import { KeyValueTable } from "./KeyValueTable";
import { RequestBar } from "./RequestBar";
import { ResponseSchemaTab } from "./ResponseSchemaTab";
import { useSchemaEditorRequest } from "./schemaEditor";
import type { HttpRequestDraft, KeyValue, SendState } from "./models";

const enabledCount = (rows: KeyValue[]) => rows.filter((r) => r.enabled && r.key.trim() !== "").length;

const trigger =
  "flex h-10 items-center gap-1.5 border-b-2 border-transparent px-4 text-sm whitespace-nowrap text-on-surface-variant hover:bg-surface-high data-[state=active]:border-primary data-[state=active]:text-on-surface";

function CountTab({ value, label, count }: { value: string; label: string; count?: number }) {
  return (
    <Tabs.Trigger value={value} className={trigger}>
      {label}
      {count ? (
        <span className="rounded-full bg-surface-highest px-1.5 font-mono text-xs text-on-surface-variant">{count}</span>
      ) : null}
    </Tabs.Trigger>
  );
}

/** The request bar and its Params / Headers / Auth / Body tabs. */
export function RequestEditor({ draft, sendState }: { draft: HttpRequestDraft; sendState: SendState }) {
  const [tab, setTab] = useState("params");
  // "Edit schema" in the response asks for the Test tab.
  const nonce = useSchemaEditorRequest((s) => s.nonce);
  const [seenNonce, setSeenNonce] = useState(nonce);
  if (nonce !== seenNonce) {
    setSeenNonce(nonce);
    setTab("test");
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <RequestBar draft={draft} sendState={sendState} />
      <Tabs.Root value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List aria-label="Request sections" className="flex shrink-0 overflow-x-auto border-b border-outline-variant">
          <CountTab value="params" label="Params" count={enabledCount(draft.params)} />
          <CountTab value="headers" label="Headers" count={enabledCount(draft.headers)} />
          <CountTab value="auth" label="Auth" />
          <CountTab value="body" label="Body" />
          <CountTab value="test" label="Test" />
        </Tabs.List>
        <Tabs.Content value="params" className="min-h-0 flex-1 outline-none">
          <KeyValueTable label="Params" items={draft.params} onChange={draftEdits.setParams} />
        </Tabs.Content>
        <Tabs.Content value="headers" className="min-h-0 flex-1 outline-none">
          <KeyValueTable label="Headers" items={draft.headers} onChange={draftEdits.setHeaders} />
        </Tabs.Content>
        <Tabs.Content value="auth" className="min-h-0 flex-1 outline-none">
          <AuthTab auth={draft.auth} onChange={draftEdits.setAuth} />
        </Tabs.Content>
        <Tabs.Content value="body" className="min-h-0 flex-1 outline-none">
          <BodyTab body={draft.body} onChange={draftEdits.setBody} />
        </Tabs.Content>
        <Tabs.Content value="test" className="min-h-0 flex-1 outline-none">
          <ResponseSchemaTab draft={draft} />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
