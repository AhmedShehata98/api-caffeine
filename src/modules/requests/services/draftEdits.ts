import { useRequestTabs } from "../store/tabs";
import { paramsFromUrl, urlWithParams } from "./urlParamsSync";
import { emptyGraphqlBody, type HttpMethod, HttpRequestDraft, KeyValue, RequestAuth, RequestBody } from "./models";

const edit = (change: (draft: HttpRequestDraft) => HttpRequestDraft) => useRequestTabs.getState().editActive(change);

/** Port of `RequestDraftNotifier`: every edit goes to the open tab. */
export const draftEdits = {
  setMethod: (method: HttpMethod) => edit((d) => ({ ...d, method })),
  /** The URL is the source of truth for enabled params: they are read from it. */
  setUrl: (url: string) => edit((d) => ({ ...d, url, params: paramsFromUrl(url, d.params) })),
  /** Editing the table rewrites the query string of the URL. */
  setParams: (params: KeyValue[]) => edit((d) => ({ ...d, params, url: urlWithParams(d.url, params) })),
  setHeaders: (headers: KeyValue[]) => edit((d) => ({ ...d, headers })),
  setAuth: (auth: RequestAuth) => edit((d) => ({ ...d, auth })),
  setBody: (body: RequestBody) => edit((d) => ({ ...d, body })),
  setGraphql: (change: { query?: string; variables?: string; operationName?: string }) =>
    edit((d) => {
      const { query = d.body.text, ...rest } = change;
      return { ...d, body: { ...d.body, text: query, graphql: { ...(d.body.graphql ?? emptyGraphqlBody()), ...rest } } };
    }),
  setResponseSchemaEnabled: (enabled: boolean) => edit((d) => ({ ...d, responseSchemaEnabled: enabled })),
  setResponseSchemaSource: (source: string) => edit((d) => ({ ...d, responseSchemaSource: source })),
};
