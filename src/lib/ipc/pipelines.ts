import { Channel, invoke } from "@tauri-apps/api/core";

import type { AssertionInput, Diagnostics, EditableBinding, OverrideInput, ResponseField, Issue, RunEvent, RunInput, RunResult, StepDetails, StepEdit, StepResult } from "./bindings/pipeline";
import type { HttpRequestDraft } from "./bindings/request";
import { fail, ok, toFailure, type Result } from "./result";

export type { AssertionInput, AssertionView, BodyView, Diagnostics, EditableBinding, OverrideInput, OverrideView, ResponseField, Issue, RunInput, RunResult, StepDetails, StepEdit, StepResult } from "./bindings/pipeline";

export interface RunOptions {
  /** Whether the user may still send this request. Asked before every step. */
  authorize: (requestId: string) => Promise<boolean>;
  onStep?: ((result: StepResult) => void) | undefined;
  signal: AbortSignal;
}

const cancelled = () => fail({ kind: "network", message: "Pipeline cancelled." });

/** A copy of a stored definition under `newIds`, one per step, with references between steps rewritten. */
export async function duplicateDefinition(
  formatVersion: number,
  definition: unknown,
  newIds: string[],
): Promise<Result<unknown>> {
  try {
    return ok(await invoke<unknown>("duplicate_pipeline_definition", { formatVersion, definition, newIds }));
  } catch (error) {
    return fail(toFailure(error));
  }
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<Result<T>> {
  try {
    return ok(await invoke<T>(command, args));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** A copy of a definition with one step changed. The stored one is not touched. */
export const editDefinition = (formatVersion: number, definition: unknown, edit: StepEdit) =>
  call<unknown>("edit_pipeline_definition", { formatVersion, definition, edit });

export const stepDependents = (formatVersion: number, definition: unknown, stepId: string) =>
  call<string[]>("pipeline_dependents", { formatVersion, definition, stepId });

export const describeSteps = (formatVersion: number, definition: unknown, drafts: Record<string, HttpRequestDraft>) =>
  call<Record<string, StepDetails>>("describe_pipeline_steps", { formatVersion, definition, drafts });

export const savedDestinations = (urls: string[]) => call<string[]>("saved_destinations", { urls });

export const checkPipeline = (
  formatVersion: number,
  definition: unknown,
  drafts: Record<string, HttpRequestDraft>,
  environment: Record<string, string>,
  missingSecrets: string[],
) => call<Issue[]>("check_pipeline", { formatVersion, definition, drafts, environment, missingSecrets });

export const buildOverride = (input: OverrideInput) => call<unknown>("build_override", { input });

export const buildAssertion = (input: AssertionInput) => call<unknown>("build_assertion", { input });

export const editableBindings = (text: string, json: boolean) =>
  call<EditableBinding[]>("editable_bindings", { text, json });

export const sampleResponseFields = (text: string) => call<ResponseField[]>("sample_response_fields", { text });

export const validExpressions = (expressions: string[]) => call<boolean[]>("valid_expressions", { expressions });

export const previewStepRequest = (input: {
  formatVersion: number;
  definition: unknown;
  stepId: string;
  draft: HttpRequestDraft;
  environment: Record<string, string>;
  secretKeys: string[];
}) => call<Diagnostics | null>("preview_step_request", input);

/** Runs a pipeline in Rust. One run per pipeline at a time. */
export async function runPipeline(input: RunInput, options: RunOptions): Promise<Result<RunResult>> {
  const { authorize, onStep, signal } = options;
  if (signal.aborted) return cancelled();
  const runId = input.pipelineId;
  const stop = () => void invoke("cancel_pipeline", { runId }).catch(() => undefined);
  const answer = async (requestId: string, callId: number) => {
    const allowed = await authorize(requestId).catch(() => false);
    await invoke("answer_pipeline_authorization", { runId, callId, allowed }).catch(() => undefined);
  };

  const onEvent = new Channel<RunEvent>();
  // A Tauri channel is not an EventTarget: `onmessage` is its only hook.
  // oxlint-disable-next-line unicorn/prefer-add-event-listener
  onEvent.onmessage = (event) => {
    // Cancel may have reached Rust before the run started there, so say it again.
    if (signal.aborted) stop();
    if (event.type === "step") onStep?.(event.result);
    else void answer(event.requestId, event.callId);
  };
  signal.addEventListener("abort", stop);
  try {
    return ok(await invoke<RunResult>("run_pipeline", { runId, input, onEvent }));
  } catch (error) {
    return fail(toFailure(error));
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
