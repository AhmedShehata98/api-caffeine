import 'dart:async';
import 'dart:convert';
import 'dart:isolate';
import 'dart:math';

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertion_summary.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_input_sensitivity.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_secret_keys.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_preparer.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

enum PipelineRunStatus { passed, failed, cancelled }

enum PipelineSkipReason { earlierFailure, cancelled }

enum PipelineStepStatus {
  pending,
  running,
  passed,
  failed,
  skipped,
  disabled,
  cancelled,
}

enum PipelineFailureKind {
  binding,
  unauthorized,
  timeout,
  transport,
  httpStatus,
  assertion,
  schema,
  resourceLimit,
  internal,
}

class PipelineSchemaSummary {
  const PipelineSchemaSummary({required this.status, required this.incomplete});
  final SchemaTestStatus status;
  final bool incomplete;
}

class PipelineStepResult {
  const PipelineStepResult(
    this.stepId,
    this.status, {
    this.failure,
    this.skipReason,
    this.duration,
    this.httpStatus,
    this.sensitiveInputs = false,
    this.responsePreview,
    this.assertions = const [],
    this.assertionsTruncated = false,
    this.request,
    this.schema,
  });
  final String stepId;
  final PipelineStepStatus status;
  final PipelineFailureKind? failure;
  final PipelineSkipReason? skipReason;
  final Duration? duration;
  final int? httpStatus;
  final bool sensitiveInputs;
  final PipelineResponsePreview? responsePreview;
  final List<PipelineAssertionSummary> assertions;
  final bool assertionsTruncated;
  final PipelineRequestDiagnostics? request;
  final PipelineSchemaSummary? schema;
}

class PipelineRunResult {
  PipelineRunResult(this.status, List<PipelineStepResult> steps)
    : steps = List.unmodifiable(steps);
  final PipelineRunStatus status;
  final List<PipelineStepResult> steps;
}

/// Runs one immutable definition sequentially and returns status-only results.
class PipelineRunner {
  PipelineRunner(this.requests);

  static const responseBudget = 32 * 1024 * 1024;
  final HeadlessRequestService requests;
  static final _active = <String>{};

  Future<Result<PipelineRunResult>> run({
    required Pipeline pipeline,
    required Map<String, HttpRequestDraft> requestDrafts,
    required Map<String, String> environment,
    Set<String> secretEnvironmentKeys = const {},
    required Duration defaultTimeout,
    required CancelSignal cancellation,
    required Future<Result<void>> Function(String requestId) authorize,
    void Function(PipelineStepResult result)? onStep,
  }) async {
    if (defaultTimeout < const Duration(seconds: 1) ||
        defaultTimeout > const Duration(seconds: 300)) {
      return const Result.failure(
        ValidationFailure('Timeout must be between 1 and 300 seconds.'),
      );
    }
    if (!_active.add(pipeline.id)) {
      return const Result.failure(
        ValidationFailure('A run is already active for this pipeline.'),
      );
    }
    try {
      final snapshot = Pipeline(
        id: pipeline.id,
        workspaceId: pipeline.workspaceId,
        name: pipeline.name,
        formatVersion: pipeline.formatVersion,
        revision: pipeline.revision,
        definition:
            jsonDecode(jsonEncode(pipeline.definition)) as Map<String, dynamic>,
      );
      final definition = PipelineDefinition.fromPipeline(snapshot);
      final drafts = <String, HttpRequestDraft>{
        for (final entry in requestDrafts.entries)
          entry.key: entry.value.copyWith(
            params: List.of(entry.value.params),
            headers: List.of(entry.value.headers),
            body: entry.value.body.copyWith(
              fields: List.of(entry.value.body.fields),
            ),
          ),
      };
      final values = Map<String, String>.unmodifiable(environment);
      final issues = const PipelinePreflight().validate(
        definition,
        availableRequestIds: drafts.keys.toSet(),
        environmentKeys: values.keys.toSet(),
        requestDrafts: drafts,
        environmentValues: values,
      );
      if (issues.isNotEmpty) {
        return const Result.failure(
          ValidationFailure('Pipeline has preflight issues.'),
        );
      }
      final resolver = VariableResolver(values);
      final expanded = <String, String>{};
      for (final key in values.keys) {
        final resolved = resolver.resolve('{{$key}}');
        if (resolved.unresolved.isEmpty) expanded[key] = resolved.text;
      }
      final secretKeys = pipelineSecretKeys(values, secretEnvironmentKeys);
      return Result.success(
        await _execute(
          definition,
          drafts,
          expanded,
          secretKeys,
          {for (final key in secretKeys) ?expanded[key]},
          defaultTimeout,
          cancellation,
          authorize,
          onStep,
        ),
      );
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Pipeline definition is invalid.'),
      );
    } on JsonUnsupportedObjectError {
      return const Result.failure(
        ValidationFailure('Pipeline definition is invalid.'),
      );
    } finally {
      _active.remove(pipeline.id);
    }
  }

  Future<PipelineRunResult> _execute(
    PipelineDefinition definition,
    Map<String, HttpRequestDraft> drafts,
    Map<String, String> environment,
    Set<String> secretEnvironmentKeys,
    Set<String> secretValues,
    Duration defaultTimeout,
    CancelSignal cancellation,
    Future<Result<void>> Function(String) authorize,
    void Function(PipelineStepResult)? onStep,
  ) async {
    final results = <PipelineStepResult>[];
    final outputs = <String, Map<String, Object?>>{};
    final sensitiveOutputs = <String, List<List<Object>>>{};
    final retainedSizes = <String, int>{};
    final lastUse = <String, int>{};
    for (var index = 0; index < definition.steps.length; index++) {
      final step = definition.steps[index];
      if (!step.enabled) continue;
      for (final reference in const PipelineBindingExtractor().extract(
        step.overrides,
      )) {
        if (reference.stepId case final id?) lastUse[id] = index;
      }
    }
    var retainedBytes = 0;
    var previewBytes = 0;
    var stopped = false;
    var cancelled = false;
    for (var index = 0; index < definition.steps.length; index++) {
      final step = definition.steps[index];
      PipelineStepResult result;
      if (!step.enabled) {
        result = PipelineStepResult(step.id, PipelineStepStatus.disabled);
      } else if (stopped || cancellation.isCancelled) {
        cancelled = cancelled || cancellation.isCancelled;
        result = PipelineStepResult(
          step.id,
          PipelineStepStatus.skipped,
          skipReason: cancelled
              ? PipelineSkipReason.cancelled
              : PipelineSkipReason.earlierFailure,
        );
      } else {
        onStep?.call(PipelineStepResult(step.id, PipelineStepStatus.running));
        final stopwatch = Stopwatch()..start();
        final stepTimeout = step.timeoutMs == null
            ? defaultTimeout
            : Duration(milliseconds: step.timeoutMs!);
        var accessTimedOut = false;
        final accessCancelled = Completer<Result<void>?>();
        final stopAccessListener = cancellation.listen(
          () => accessCancelled.complete(null),
        );
        final Result<void>? access;
        try {
          access =
              await Future.any<Result<void>?>([
                authorize(step.requestId),
                accessCancelled.future,
              ]).timeout(
                stepTimeout,
                onTimeout: () {
                  accessTimedOut = true;
                  return null;
                },
              );
        } finally {
          stopAccessListener();
        }
        if (cancellation.isCancelled) {
          result = PipelineStepResult(
            step.id,
            PipelineStepStatus.cancelled,
            duration: stopwatch.elapsed,
          );
          cancelled = true;
        } else if (accessTimedOut || stopwatch.elapsed >= stepTimeout) {
          result = PipelineStepResult(
            step.id,
            PipelineStepStatus.failed,
            failure: PipelineFailureKind.timeout,
            duration: stopwatch.elapsed,
          );
        } else if (access == null || !access.isSuccess) {
          result = PipelineStepResult(
            step.id,
            PipelineStepStatus.failed,
            failure: PipelineFailureKind.unauthorized,
            duration: stopwatch.elapsed,
          );
        } else {
          final valueResolver = PipelineValueResolver(
            environment: environment,
            responses: outputs,
            secretEnvironmentKeys: secretEnvironmentKeys,
            sensitiveResponsePaths: sensitiveOutputs,
          );
          final sensitiveInputs = const PipelineInputSensitivity()
              .containsSecrets(step, drafts[step.requestId]!, valueResolver);
          var sensitiveOutput =
              sensitiveInputs || step.sensitivePaths.isNotEmpty;
          final outcome = await _runStep(
            step,
            drafts[step.requestId]!,
            valueResolver,
            max(1, responseBudget - retainedBytes),
            stepTimeout - stopwatch.elapsed,
            cancellation,
            (sensitive: sensitiveInputs, secrets: secretValues),
          );
          final statusSensitive = step.sensitivePaths.any(
            (path) => path.firstOrNull == 'status',
          );
          final assertions = const PipelineAssertionSummaries().build(
            step: step,
            results: outcome.assertions,
            sensitiveInputs: sensitiveInputs,
            secretValues: secretValues,
          );
          final assertionsTruncated =
              outcome.assertions.length > PipelineAssertionSummaries.limit;
          result = PipelineStepResult(
            step.id,
            outcome.status,
            failure: outcome.failure,
            duration: stopwatch.elapsed,
            httpStatus: statusSensitive ? null : outcome.response?.statusCode,
            sensitiveInputs: sensitiveInputs,
            assertions: assertions,
            assertionsTruncated: assertionsTruncated,
            request: outcome.request,
            schema: outcome.schema,
          );
          if (outcome.response case final response?) {
            final preview = await _readPreview(
              response,
              step.sensitivePaths,
              secretValues,
              sensitiveInputs,
              step,
              outcome.assertions,
              min(1024 * 1024, responseBudget - previewBytes),
              stepTimeout - stopwatch.elapsed,
              cancellation,
            );
            if (cancellation.isCancelled) {
              result = PipelineStepResult(
                step.id,
                PipelineStepStatus.cancelled,
                duration: stopwatch.elapsed,
              );
            } else if (preview.failure != null) {
              result = PipelineStepResult(
                step.id,
                PipelineStepStatus.failed,
                failure: preview.failure,
                duration: stopwatch.elapsed,
                schema: outcome.schema,
              );
            } else if (preview.value case final value?) {
              sensitiveOutput =
                  sensitiveOutput || value.preview.containsSensitiveData;
              previewBytes += utf8.encode(value.preview.text).length;
              result = PipelineStepResult(
                step.id,
                outcome.status,
                failure: outcome.failure,
                duration: stopwatch.elapsed,
                httpStatus: statusSensitive ? null : response.statusCode,
                sensitiveInputs: sensitiveInputs,
                responsePreview: value.preview,
                assertions: value.assertions,
                assertionsTruncated: assertionsTruncated,
                request: outcome.request,
                schema: outcome.schema,
              );
            }
          }
          final expired = retainedSizes.keys
              .where((id) => lastUse[id] == index)
              .toList();
          for (final id in expired) {
            retainedBytes -= retainedSizes.remove(id)!;
            outputs.remove(id);
            sensitiveOutputs.remove(id);
          }
          if (outcome.response != null &&
              result.status == PipelineStepStatus.passed &&
              lastUse.containsKey(step.id)) {
            final response = outcome.response!;
            retainedBytes += response.sizeBytes;
            if (retainedBytes > responseBudget) {
              result = PipelineStepResult(
                step.id,
                PipelineStepStatus.failed,
                failure: PipelineFailureKind.resourceLimit,
                duration: stopwatch.elapsed,
              );
            } else {
              final remainingTime = stepTimeout - stopwatch.elapsed;
              final output = await _readOutput(
                response,
                remainingTime,
                cancellation,
              );
              if (cancellation.isCancelled) {
                result = PipelineStepResult(
                  step.id,
                  PipelineStepStatus.cancelled,
                  duration: stopwatch.elapsed,
                );
              } else if (output.failure != null) {
                result = PipelineStepResult(
                  step.id,
                  PipelineStepStatus.failed,
                  failure: output.failure,
                  duration: stopwatch.elapsed,
                );
              } else if (output.value != null) {
                outputs[step.id] = output.value!;
                sensitiveOutputs[step.id] = sensitiveOutput
                    ? [const []]
                    : step.sensitivePaths;
                retainedSizes[step.id] = response.sizeBytes;
              }
            }
          }
          cancelled = result.status == PipelineStepStatus.cancelled;
        }
        stopped = result.status != PipelineStepStatus.passed;
      }
      results.add(result);
      onStep?.call(result);
    }
    return PipelineRunResult(
      cancelled
          ? PipelineRunStatus.cancelled
          : stopped
          ? PipelineRunStatus.failed
          : PipelineRunStatus.passed,
      results,
    );
  }

  Future<
    ({
      ({
        PipelineResponsePreview preview,
        List<PipelineAssertionSummary> assertions,
      })?
      value,
      PipelineFailureKind? failure,
    })
  >
  _readPreview(
    HttpResponseResult response,
    List<List<Object>> sensitivePaths,
    Set<String> secretValues,
    bool sensitive,
    PipelineStep step,
    List<PipelineAssertionResult> assertionResults,
    int maxBytes,
    Duration remaining,
    CancelSignal cancellation,
  ) async {
    if (remaining <= Duration.zero) {
      return (value: null, failure: PipelineFailureKind.timeout);
    }
    final signal = CancelSignal();
    var timedOut = false;
    final timer = Timer(remaining, () {
      timedOut = true;
      signal.cancel();
    });
    final stopListener = cancellation.listen(signal.cancel);
    try {
      final preview = await _renderPreview(
        response,
        sensitivePaths,
        secretValues,
        sensitive,
        step,
        assertionResults,
        maxBytes,
        signal,
      );
      return (
        value: preview,
        failure: timedOut ? PipelineFailureKind.timeout : null,
      );
    } on StateError {
      return (value: null, failure: PipelineFailureKind.internal);
    } on IsolateSpawnException {
      return (value: null, failure: PipelineFailureKind.internal);
    } finally {
      stopListener();
      timer.cancel();
    }
  }

  Future<({Map<String, Object?>? value, PipelineFailureKind? failure})>
  _readOutput(
    HttpResponseResult response,
    Duration remaining,
    CancelSignal cancellation,
  ) async {
    if (remaining <= Duration.zero) {
      return (value: null, failure: PipelineFailureKind.timeout);
    }
    final signal = CancelSignal();
    var timedOut = false;
    final timer = Timer(remaining, () {
      timedOut = true;
      signal.cancel();
    });
    final stopCancellationListener = cancellation.listen(signal.cancel);
    try {
      final value = await _output(response, signal);
      return (
        value: value,
        failure: timedOut ? PipelineFailureKind.timeout : null,
      );
    } on StateError {
      return (value: null, failure: PipelineFailureKind.internal);
    } on IsolateSpawnException {
      return (value: null, failure: PipelineFailureKind.internal);
    } finally {
      stopCancellationListener();
      timer.cancel();
    }
  }

  Future<
    ({
      PipelineStepStatus status,
      PipelineFailureKind? failure,
      HttpResponseResult? response,
      List<PipelineAssertionResult> assertions,
      PipelineRequestDiagnostics? request,
      PipelineSchemaSummary? schema,
    })
  >
  _runStep(
    PipelineStep step,
    HttpRequestDraft draft,
    PipelineValueResolver resolver,
    int remaining,
    Duration timeout,
    CancelSignal cancellation,
    ({bool sensitive, Set<String> secrets}) protection,
  ) async {
    PipelineRequestDiagnostics? requestDiagnostics;
    PipelineSchemaSummary? schemaSummary;
    if (timeout <= Duration.zero) {
      return (
        status: PipelineStepStatus.failed,
        failure: PipelineFailureKind.timeout,
        response: null,
        assertions: const <PipelineAssertionResult>[],
        request: requestDiagnostics,
        schema: schemaSummary,
      );
    }
    final signal = CancelSignal();
    var timedOut = false;
    final timer = Timer(timeout, () {
      timedOut = true;
      signal.cancel();
    });
    final stopCancellationListener = cancellation.listen(signal.cancel);
    try {
      final prepared = PipelineRequestPreparer(requests)
          .prepare(draft: draft, overrides: step.overrides, resolver: resolver);
      if (cancellation.isCancelled) {
        return (
          status: PipelineStepStatus.cancelled,
          failure: null,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      if (!prepared.isSuccess) {
        return (
          status: PipelineStepStatus.failed,
          failure: PipelineFailureKind.binding,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      requestDiagnostics = const PipelineRequestDiagnosticsBuilder().build(
        request: prepared.valueOrNull!,
        sensitiveInputs: protection.sensitive,
        secretValues: protection.secrets,
      );
      final sent = await requests.send(
        prepared.valueOrNull!,
        signal,
        maxResponseBytes: min(responseBudget, remaining),
      );
      if (cancellation.isCancelled) {
        return (
          status: PipelineStepStatus.cancelled,
          failure: null,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      if (timedOut) {
        return (
          status: PipelineStepStatus.failed,
          failure: PipelineFailureKind.timeout,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      final response = sent.valueOrNull;
      if (response == null) {
        return (
          status: PipelineStepStatus.failed,
          failure: sent.failureOrNull is ResourceLimitFailure
              ? PipelineFailureKind.resourceLimit
              : PipelineFailureKind.transport,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      final List<PipelineAssertionResult>? assertions;
      try {
        assertions = await _evaluateAssertions(
          step.assertions,
          response,
          signal,
        );
      } on StateError {
        return (
          status: PipelineStepStatus.failed,
          failure: PipelineFailureKind.internal,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      } on IsolateSpawnException {
        return (
          status: PipelineStepStatus.failed,
          failure: PipelineFailureKind.internal,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      if (cancellation.isCancelled) {
        return (
          status: PipelineStepStatus.cancelled,
          failure: null,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      if (timedOut) {
        return (
          status: PipelineStepStatus.failed,
          failure: PipelineFailureKind.timeout,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      if (assertions == null) {
        return (
          status: PipelineStepStatus.failed,
          failure: PipelineFailureKind.internal,
          response: null,
          assertions: const <PipelineAssertionResult>[],
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      PipelineFailureKind? testFailure;
      for (final assertion in assertions) {
        if (assertion.status != PipelineAssertionStatus.passed) {
          testFailure ??= assertion.id == null
              ? PipelineFailureKind.httpStatus
              : PipelineFailureKind.assertion;
        }
      }
      if (draft.responseSchemaEnabled) {
        final schema = await requests.validateSchema(draft, response, signal);
        if (cancellation.isCancelled) {
          return (
            status: PipelineStepStatus.cancelled,
            failure: null,
            response: null,
            assertions: const <PipelineAssertionResult>[],
            request: requestDiagnostics,
            schema: schemaSummary,
          );
        }
        if (timedOut) {
          return (
            status: PipelineStepStatus.failed,
            failure: PipelineFailureKind.timeout,
            response: null,
            assertions: const <PipelineAssertionResult>[],
            request: requestDiagnostics,
            schema: schemaSummary,
          );
        }
        final schemaStatus = schema?.status == SchemaTestStatus.checking
            ? SchemaTestStatus.incomplete
            : schema?.status ?? SchemaTestStatus.incomplete;
        schemaSummary = PipelineSchemaSummary(
          status: schemaStatus,
          incomplete: schema?.incomplete ?? false,
        );
        if (schema == null ||
            (schema.status != SchemaTestStatus.passed &&
                schema.status != SchemaTestStatus.skipped)) {
          testFailure ??= PipelineFailureKind.schema;
        }
      }
      if (testFailure != null) {
        return (
          status: PipelineStepStatus.failed,
          failure: testFailure,
          response: response,
          assertions: assertions,
          request: requestDiagnostics,
          schema: schemaSummary,
        );
      }
      return (
        status: PipelineStepStatus.passed,
        failure: null,
        response: response,
        assertions: assertions,
        request: requestDiagnostics,
        schema: schemaSummary,
      );
    } finally {
      stopCancellationListener();
      timer.cancel();
    }
  }

  Future<Map<String, Object?>?> _output(
    HttpResponseResult response,
    CancelSignal signal,
  ) async {
    (bool, Object?)? decoded;
    if (response.validUtf8) {
      decoded = await _decodeBody(response.body, signal);
      if (decoded == null) return null;
    }
    return {
      'status': response.statusCode,
      'headers': response.headers,
      'text': response.body,
      if (decoded?.$1 == true) 'body': decoded!.$2,
    };
  }

  static Future<List<PipelineAssertionResult>?> _evaluateAssertions(
    List<Map<String, dynamic>> assertions,
    HttpResponseResult response,
    CancelSignal signal,
  ) async {
    if (signal.isCancelled) return null;
    final port = ReceivePort();
    final errors = ReceivePort();
    Isolate? isolate;
    try {
      isolate = await Isolate.spawn(_assertionWorker, (
        port.sendPort,
        assertions,
        response.statusCode,
        response.body,
        response.validUtf8,
      ), onError: errors.sendPort);
      return await Future.any<List<PipelineAssertionResult>?>([
        port.first.then(
          (value) => (value as List).cast<PipelineAssertionResult>(),
        ),
        errors.first.then((_) => throw StateError('Assertion worker failed.')),
        signal.whenCancelled.then((_) => null),
      ]);
    } finally {
      isolate?.kill(priority: Isolate.immediate);
      port.close();
      errors.close();
    }
  }

  static Future<
    ({
      PipelineResponsePreview preview,
      List<PipelineAssertionSummary> assertions,
    })?
  >
  _renderPreview(
    HttpResponseResult response,
    List<List<Object>> sensitivePaths,
    Set<String> secretValues,
    bool sensitive,
    PipelineStep step,
    List<PipelineAssertionResult> assertionResults,
    int maxBytes,
    CancelSignal signal,
  ) async {
    if (signal.isCancelled) return null;
    final port = ReceivePort();
    final errors = ReceivePort();
    Isolate? isolate;
    try {
      isolate = await Isolate.spawn(_previewWorker, (
        port.sendPort,
        response.body,
        response.validUtf8,
        sensitive,
        sensitivePaths,
        secretValues,
        response.headers,
        maxBytes,
        step,
        assertionResults,
      ), onError: errors.sendPort);
      return await Future.any<
        ({
          PipelineResponsePreview preview,
          List<PipelineAssertionSummary> assertions,
        })?
      >([
        port.first.then(
          (value) =>
              value
                  as ({
                    PipelineResponsePreview preview,
                    List<PipelineAssertionSummary> assertions,
                  }),
        ),
        errors.first.then((_) => throw StateError('Preview worker failed.')),
        signal.whenCancelled.then((_) => null),
      ]);
    } finally {
      isolate?.kill(priority: Isolate.immediate);
      port.close();
      errors.close();
    }
  }

  static void _previewWorker(
    (
      SendPort,
      String,
      bool,
      bool,
      List<List<Object>>,
      Set<String>,
      Map<String, List<String>>,
      int,
      PipelineStep,
      List<PipelineAssertionResult>,
    )
    input,
  ) {
    final (
      port,
      body,
      validUtf8,
      sensitive,
      sensitivePaths,
      secrets,
      headers,
      maxBytes,
      step,
      assertionResults,
    ) = input;
    final preview = const PipelineResponseRedactor().redact(
      body: body,
      validUtf8: validUtf8,
      sensitive: sensitive,
      sensitivePaths: sensitivePaths,
      secretValues: secrets,
      headers: headers,
      maxBytes: maxBytes,
    );
    final assertions = const PipelineAssertionSummaries().build(
      step: step,
      results: assertionResults,
      sensitiveInputs: sensitive,
      secretValues: secrets,
      preview: preview,
      safeExpected: preview.truncated
          ? const {}
          : const PipelineResponseRedactor().redactExpectedValues(
              body: body,
              validUtf8: validUtf8,
              sensitive: sensitive,
              sensitivePaths: sensitivePaths,
              secretValues: secrets,
              headers: headers,
              assertions: step.assertions,
            ),
    );
    port.send((preview: preview, assertions: assertions));
  }

  static void _assertionWorker(
    (SendPort, List<Map<String, dynamic>>, int, String, bool) input,
  ) {
    final (port, assertions, status, body, validUtf8) = input;
    port.send(
      const PipelineAssertions().evaluate(
        assertions: assertions,
        statusCode: status,
        body: body,
        validUtf8: validUtf8,
      ),
    );
  }

  static Future<(bool, Object?)?> _decodeBody(
    String body,
    CancelSignal signal,
  ) async {
    if (signal.isCancelled) return null;
    final port = ReceivePort();
    final errors = ReceivePort();
    Isolate? isolate;
    try {
      isolate = await Isolate.spawn(_decodeWorker, (
        port.sendPort,
        body,
      ), onError: errors.sendPort);
      return await Future.any<(bool, Object?)?>([
        port.first.then((value) => value as (bool, Object?)),
        errors.first.then((_) => throw StateError('Response worker failed.')),
        signal.whenCancelled.then((_) => null),
      ]);
    } finally {
      isolate?.kill(priority: Isolate.immediate);
      port.close();
      errors.close();
    }
  }

  static void _decodeWorker((SendPort, String) input) {
    final (port, body) = input;
    try {
      port.send((true, jsonDecode(body)));
    } on FormatException {
      port.send((false, null));
    }
  }
}
