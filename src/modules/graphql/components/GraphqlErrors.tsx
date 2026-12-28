import { textButtonClass } from "../../../components/buttons";
import type { GraphqlPathSegment, GraphqlReply } from "../../../lib/ipc/bindings/graphql";

const count = (n: number) => `${n} ${n === 1 ? "error" : "errors"}`;

/** Says beside the HTTP status that the operation did not fully work. */
export function GraphqlOutcomeChip({ reply }: { reply: GraphqlReply }) {
  if (reply.outcome !== "failed" && reply.outcome !== "partial") return null;
  const partial = reply.outcome === "partial";
  return (
    <span
      className={`inline-block max-w-full truncate rounded-tag tint-pill px-2 py-1 text-xs font-semibold ${
        partial ? "text-status-4xx" : "text-status-5xx"
      }`}
    >
      {partial ? `Partial data · ${count(reply.errorCount)}` : "GraphQL errors"}
    </span>
  );
}

const pathText = (path: GraphqlPathSegment[]) =>
  path.map((s, i) => (typeof s === "number" ? `[${s}]` : i === 0 ? s : `.${s}`)).join("");

interface Props {
  reply: GraphqlReply;
  onGoToQuery: (line: number, column: number) => void;
  onGoToResponse: (path: GraphqlPathSegment[]) => void;
}

export function GraphqlErrors({ reply, onGoToQuery, onGoToResponse }: Props) {
  return (
    <div>
      <ul className="flex flex-col gap-2">
        {reply.errors.map((error, index) => {
          const location = error.locations[0];
          return (
            <li key={index} className="rounded-card border border-outline-variant bg-surface-container p-3 text-sm">
              <p className="break-words select-text">{error.message}</p>
              {error.code ? <p className="pt-1 font-mono text-xs text-on-surface-variant">{error.code}</p> : null}
              {location || error.path.length > 0 ? (
                <div className="flex flex-wrap gap-1 pt-1">
                  {location ? (
                    <button type="button" className={textButtonClass} onClick={() => onGoToQuery(location.line, location.column)}>
                      Query line {location.line}, column {location.column}
                    </button>
                  ) : null}
                  {error.path.length > 0 ? (
                    <button type="button" className={textButtonClass} onClick={() => onGoToResponse(error.path)}>
                      Response: {pathText(error.path)}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {error.details ? (
                <details className="pt-1">
                  <summary className="cursor-pointer text-xs text-on-surface-variant">Details</summary>
                  <pre className="overflow-x-auto pt-1 font-mono text-xs select-text">{error.details}</pre>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
      {reply.errorCount > reply.errors.length ? (
        <p className="pt-2 text-xs text-on-surface-variant">
          Showing the first {reply.errors.length} of {count(reply.errorCount)}.
        </p>
      ) : null}
    </div>
  );
}
