import { useQuery } from "@tanstack/react-query";

import { environmentValues, useActiveEnvironmentId, useEnvironments } from "../../environments/environments";
import type { SavedRequest } from "../../requests/requests";
import { previewStepRequest, type Diagnostics } from "../../../lib/ipc/pipelines";
import { failureMessage, unwrap } from "../../../lib/query";
import { Dialog, textButtonClass } from "../../../components/dialog/Dialog";
import { ErrorView, LoadingView } from "../../../components/StateView";
import type { Pipeline } from "../services/models";

const formats = {
  json: "JSON",
  form: "URL-encoded form",
  multipart: "Multipart form",
  text: "Plain text",
  other: "Other or unspecified",
} as const;

/** Only the protected, bounded description Rust produced. */
export function RequestDiagnostics({ request }: { request: Diagnostics }) {
  const body = request.bodyPreview;
  return (
    <div className="space-y-1">
      <p>Request (sensitive values hidden)</p>
      <p className="font-mono text-xs break-all select-text">
        {request.method} {request.destination}
      </p>
      <p>
        {request.headerCount} headers · {request.hasBody ? "Body present" : "No body"}
      </p>
      {request.headerNames.length > 0 ? (
        <p className="line-clamp-2">Header names: {request.headerNames.join(", ")}</p>
      ) : null}
      {request.queryNames.length > 0 ? (
        <p className="line-clamp-2">Query names: {request.queryNames.join(", ")}</p>
      ) : null}
      {request.repeatedQueryTotal === null ? null : (
        <p>{request.repeatedQueryTotal} query parameters including repeated names</p>
      )}
      {request.bodyFormat === null ? null : <p>Body format: {formats[request.bodyFormat]}</p>}
      {body !== null ? (
        <>
          <p>Request JSON preview (redacted where detected)</p>
          <pre tabIndex={0} aria-label="Request JSON preview" className="max-h-52 overflow-auto font-mono text-xs select-text">{body}</pre>
        </>
      ) : request.bodyHidden ? (
        <p>Body preview hidden because the request is sensitive.</p>
      ) : request.bodyOverPreviewLimit ? (
        <p>Body exceeds the preview limits.</p>
      ) : request.invalidJson ? (
        <p>Body preview unavailable because the JSON is invalid.</p>
      ) : request.hasBody ? (
        <p>Body preview unavailable.</p>
      ) : null}
    </div>
  );
}

interface Props {
  pipeline: Pipeline;
  stepId: string;
  request: SavedRequest;
  onClose: () => void;
}

/** What the step would send now. Nothing is sent. Port of `PipelineRequestPreviewDialog`. */
export function PreviewDialog({ pipeline, stepId, request, onClose }: Props) {
  const environmentId = useActiveEnvironmentId();
  const environments = useEnvironments();
  const environment = environments.data?.find((e) => e.id === environmentId && e.projectId === pipeline.projectId);
  const loading = environmentId !== null && environments.isPending;
  const missing = environmentId !== null && !loading && !environments.error && !environment;
  const values = environment ? Object.fromEntries(environmentValues(environment)) : {};
  const secretKeys = (environment?.variables ?? [])
    .filter((v) => v.enabled && v.secret && !v.missingOnDevice && v.key.trim() !== "")
    .map((v) => v.key.trim());
  // Holds resolved text in Rust only; the answer describes the request without values.
  const preview = useQuery<Diagnostics | null>({
    queryKey: ["step-preview", pipeline.definition, stepId, request.draft, values, secretKeys],
    queryFn: () =>
      unwrap(
        previewStepRequest({
          formatVersion: pipeline.formatVersion,
          definition: pipeline.definition,
          stepId,
          draft: request.draft,
          environment: values,
          secretKeys,
        }),
      ),
    enabled: !loading && !missing && !(environmentId !== null && environments.error),
    gcTime: 0,
  });
  const error = (environmentId === null ? null : environments.error) ?? preview.error;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Preview request"
      width={508}
      actions={
        <button type="button" className={textButtonClass} onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="text-sm">
        {error ? (
          <ErrorView message={failureMessage(error)} onRetry={() => void environments.refetch()} />
        ) : missing ? (
          <p>Selected environment is missing or inaccessible.</p>
        ) : preview.data ? (
          <RequestDiagnostics request={preview.data} />
        ) : preview.data === null ? (
          <p>
            Preview unavailable. Check the request and environment; earlier step values are available only during
            execution.
          </p>
        ) : (
          <LoadingView label="Loading preview…" />
        )}
      </div>
    </Dialog>
  );
}
