import { Tabs } from "radix-ui";
import { Suspense, useState } from "react";

import { LoadingView } from "../../../components/StateView";
import { tabClass, tabListClass } from "../../../components/tabs";
import { GraphqlEditor, useQueryJump } from "../../graphql/graphql";
import { AuthTab } from "./AuthTab";
import { BodyTab } from "./BodyTab";
import { draftEdits } from "../services/draftEdits";
import { KeyValueTable } from "./KeyValueTable";
import { RequestBar } from "./RequestBar";
import { ResponseSchemaTab } from "./ResponseSchemaTab";
import { useSchemaEditorRequest } from "../store/schemaEditor";
import { isGraphql, type HttpRequestDraft, type KeyValue, type SendState } from "../services/models";

const enabledCount = (rows: KeyValue[]) => rows.filter((r) => r.enabled && r.key.trim() !== "").length;

function CountTab({ value, label, count }: { value: string; label: string; count?: number }) {
  return (
    <Tabs.Trigger value={value} className={tabClass}>
      {label}
      {count ? (
        <span className="rounded-full bg-surface-highest px-1.5 font-mono text-xs text-on-surface-variant">{count}</span>
      ) : null}
    </Tabs.Trigger>
  );
}

/** The request bar and its Params / Headers / Auth / Body tabs. */
export function RequestEditor({ draft, sendState }: { draft: HttpRequestDraft; sendState: SendState }) {
  const graphql = isGraphql(draft);
  const [tab, setTab] = useState(graphql ? "query" : "params");
  // An error in a GraphQL response asks for the query.
  const jump = useQueryJump((s) => s.nonce);
  const [seenJump, setSeenJump] = useState(jump);
  if (jump !== seenJump) {
    setSeenJump(jump);
    if (graphql) setTab("query");
  }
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
        <Tabs.List aria-label="Request sections" className={tabListClass}>
          {graphql ? (
            <CountTab value="query" label="Query" />
          ) : (
            <CountTab value="params" label="Params" count={enabledCount(draft.params)} />
          )}
          <CountTab value="headers" label="Headers" count={enabledCount(draft.headers)} />
          <CountTab value="auth" label="Auth" />
          {graphql ? null : <CountTab value="body" label="Body" />}
          <CountTab value="test" label="Test" />
        </Tabs.List>
        {graphql ? (
          <Tabs.Content value="query" className="min-h-0 flex-1 focus-visible:-outline-offset-2">
            <Suspense fallback={<LoadingView label="Loading the editor…" />}>
              <GraphqlEditor
                query={draft.body.text}
                variables={draft.body.graphql?.variables ?? ""}
                operationName={draft.body.graphql?.operationName ?? ""}
                onChange={draftEdits.setGraphql}
              />
            </Suspense>
          </Tabs.Content>
        ) : null}
        <Tabs.Content value="params" className="min-h-0 flex-1 focus-visible:-outline-offset-2">
          <KeyValueTable label="Params" items={draft.params} onChange={draftEdits.setParams} />
        </Tabs.Content>
        <Tabs.Content value="headers" className="min-h-0 flex-1 focus-visible:-outline-offset-2">
          <KeyValueTable label="Headers" items={draft.headers} onChange={draftEdits.setHeaders} />
        </Tabs.Content>
        <Tabs.Content value="auth" className="min-h-0 flex-1 focus-visible:-outline-offset-2">
          <AuthTab auth={draft.auth} onChange={draftEdits.setAuth} />
        </Tabs.Content>
        <Tabs.Content value="body" className="min-h-0 flex-1 focus-visible:-outline-offset-2">
          <BodyTab body={draft.body} onChange={draftEdits.setBody} />
        </Tabs.Content>
        <Tabs.Content value="test" className="min-h-0 flex-1 focus-visible:-outline-offset-2">
          <ResponseSchemaTab draft={draft} />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
