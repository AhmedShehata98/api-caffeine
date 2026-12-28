/** Public interface of the graphql module. Other modules import only this file. */
import { lazy } from "react";

export { GraphqlErrors, GraphqlOutcomeChip } from "./components/GraphqlErrors";
export { useQueryJump, jumpToQuery } from "./store/queryJump";

/** The query and variables editor. Loaded on first use, with the GraphQL parser. */
export const GraphqlEditor = lazy(() => import("./components/QueryEditor").then((m) => ({ default: m.QueryEditor })));

/** Which operation to send, or why nothing can be sent. */
export const prepareOperation = async (query: string, operationName: string) =>
  (await import("./services/document")).prepareOperation(query, operationName);
