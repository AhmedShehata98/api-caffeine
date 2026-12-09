import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_worker.dart';

class _Transport implements HttpRequestRepository {
  final requests = <PreparedRequest>[];
  bool failFirst = false;
  bool failTransport = false;
  bool waitForCancellation = false;
  String firstBody = '{"token":"secret"}';
  @override
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal signal, {
    int? maxResponseBytes,
  }) async {
    requests.add(request);
    if (failTransport) return const Result.failure(NetworkFailure('Offline'));
    if (waitForCancellation) {
      await signal.whenCancelled;
      return const Result.failure(NetworkFailure('Request cancelled.'));
    }
    final body = requests.length == 1 ? firstBody : '{"ok":true}';
    return Result.success(
      HttpResponseResult(
        statusCode: failFirst ? 500 : 200,
        headers: const {},
        body: body,
        duration: Duration.zero,
        sizeBytes: body.length,
      ),
    );
  }
}

class _FixedSchemaWorker extends ResponseSchemaWorker {
  _FixedSchemaWorker(this.outcome);
  final SchemaTestResult? outcome;

  @override
  Future<SchemaTestResult?> validate(
    HttpRequestDraft draft,
    HttpResponseResult response,
    CancelSignal signal,
  ) async => outcome;
}

void main() {
  final definition = PipelineDefinition([
    PipelineStep(
      id: 'login',
      name: 'Login',
      requestId: 'r1',
      sensitivePaths: [
        ['body', 'token'],
      ],
    ),
    PipelineStep(
      id: 'next',
      name: 'Next',
      requestId: 'r2',
      overrides: [
        {
          'target': {'kind': 'header', 'key': 'X-Session'},
          'operation': 'set',
          'value': {
            'kind': 'template',
            'text': 'Bearer {{steps.login.response.body.token}}',
          },
        },
      ],
    ),
    PipelineStep(id: 'off', name: 'Off', requestId: 'r3', enabled: false),
  ]);
  Pipeline pipeline() => Pipeline(
    id: 'p',
    workspaceId: 'w',
    name: 'Flow',
    formatVersion: 1,
    revision: 1,
    definition: definition.toJson(),
  );
  const drafts = {
    'r1': HttpRequestDraft(url: 'https://api.test/login'),
    'r2': HttpRequestDraft(url: 'https://api.test/next'),
  };
  Future<Result<void>> allow(String _) async => const Result.success(null);

  test(
    'publishes schema status without schema source or issue details',
    () async {
      final single = Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'One', requestId: 'r1'),
        ]).toJson(),
      );
      for (final entry in <(String, SchemaTestStatus, PipelineStepStatus)>[
        (
          '{"type":"object"}',
          SchemaTestStatus.passed,
          PipelineStepStatus.passed,
        ),
        (
          '{"type":"object","required":["private-field"]}',
          SchemaTestStatus.failed,
          PipelineStepStatus.failed,
        ),
        ('{', SchemaTestStatus.invalidSchema, PipelineStepStatus.failed),
      ]) {
        final runner = PipelineRunner(
          HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
        );
        final result = (await runner.run(
          pipeline: single,
          requestDrafts: {
            'r1': HttpRequestDraft(
              url: 'https://api.test',
              responseSchemaEnabled: true,
              responseSchemaSource: entry.$1,
            ),
          },
          environment: {},
          defaultTimeout: const Duration(seconds: 3),
          cancellation: CancelSignal(),
          authorize: allow,
        )).valueOrNull!;
        expect(result.steps.single.schema?.status, entry.$2);
        expect(result.steps.single.status, entry.$3);
        expect(result.steps.single.schema?.incomplete, isFalse);
        if (entry.$3 == PipelineStepStatus.failed) {
          expect(result.steps.single.failure, PipelineFailureKind.schema);
        }
      }
    },
  );

  test('retains schema outcome when another assertion fails', () async {
    final single = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'Flow',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(
          id: 'one',
          name: 'One',
          requestId: 'r1',
          assertions: const [
            {
              'id': 'status',
              'source': 'status',
              'operator': 'equals',
              'expected': 201,
            },
          ],
        ),
      ]).toJson(),
    );
    final runner = PipelineRunner(
      HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
    );
    final result = (await runner.run(
      pipeline: single,
      requestDrafts: {
        'r1': const HttpRequestDraft(
          url: 'https://api.test',
          responseSchemaEnabled: true,
          responseSchemaSource: '{"type":"object"}',
        ),
      },
      environment: {},
      defaultTimeout: const Duration(seconds: 3),
      cancellation: CancelSignal(),
      authorize: allow,
    )).valueOrNull!;
    expect(result.steps.single.failure, PipelineFailureKind.assertion);
    expect(result.steps.single.schema?.status, SchemaTestStatus.passed);
  });

  test(
    'distinguishes skipped, partial and unavailable schema checks',
    () async {
      final single = Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'one', name: 'One', requestId: 'r1'),
        ]).toJson(),
      );
      for (final entry
          in <(SchemaTestResult?, SchemaTestStatus, bool, PipelineStepStatus)>[
            (
              const SchemaTestResult(
                status: SchemaTestStatus.skipped,
                schemaSource: 'private',
              ),
              SchemaTestStatus.skipped,
              false,
              PipelineStepStatus.passed,
            ),
            (
              const SchemaTestResult(
                status: SchemaTestStatus.failed,
                schemaSource: 'private',
                incomplete: true,
              ),
              SchemaTestStatus.failed,
              true,
              PipelineStepStatus.failed,
            ),
            (
              null,
              SchemaTestStatus.incomplete,
              false,
              PipelineStepStatus.failed,
            ),
          ]) {
        final runner = PipelineRunner(
          HeadlessRequestService(_Transport(), _FixedSchemaWorker(entry.$1)),
        );
        final result = (await runner.run(
          pipeline: single,
          requestDrafts: {
            'r1': const HttpRequestDraft(
              url: 'https://api.test',
              responseSchemaEnabled: true,
              responseSchemaSource: '{}',
            ),
          },
          environment: {},
          defaultTimeout: const Duration(seconds: 3),
          cancellation: CancelSignal(),
          authorize: allow,
        )).valueOrNull!;
        expect(result.steps.single.schema?.status, entry.$2);
        expect(result.steps.single.schema?.incomplete, entry.$3);
        expect(result.steps.single.status, entry.$4);
      }
    },
  );

  test('retains safe request metadata when transport fails', () async {
    final runner = PipelineRunner(
      HeadlessRequestService(
        _Transport()..failTransport = true,
        ResponseSchemaWorker(),
      ),
    );
    final run = (await runner.run(
      pipeline: pipeline(),
      requestDrafts: drafts,
      environment: {},
      defaultTimeout: const Duration(seconds: 1),
      cancellation: CancelSignal(),
      authorize: allow,
    )).valueOrNull!;
    expect(run.steps.first.failure, PipelineFailureKind.transport);
    expect(run.steps.first.schema, isNull);
    expect(run.steps.first.request!.method, 'GET');
    expect(
      run.steps.first.request!.destination,
      'https://api.test/[path hidden]',
    );
  });

  test('does not publish a marked response status', () async {
    final marked = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'Flow',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(
          id: 'one',
          name: 'One',
          requestId: 'r1',
          sensitivePaths: const [
            ['status'],
            ['body', 'custom'],
          ],
        ),
      ]).toJson(),
    );
    final transport = _Transport()
      ..firstBody = '{"custom":"private","copy":"private"}';
    final runner = PipelineRunner(
      HeadlessRequestService(transport, ResponseSchemaWorker()),
    );
    final result = (await runner.run(
      pipeline: marked,
      requestDrafts: drafts,
      environment: {},
      defaultTimeout: const Duration(seconds: 1),
      cancellation: CancelSignal(),
      authorize: allow,
    )).valueOrNull!;
    expect(result.steps.single.status, PipelineStepStatus.passed);
    expect(result.steps.single.httpStatus, isNull);
    expect(result.steps.single.assertions.single.actual, isNull);
    expect(
      result.steps.single.responsePreview!.text,
      isNot(contains('private')),
    );
  });

  test('publishes assertion outcomes without raw JSON values', () async {
    final checked = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'Flow',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(
          id: 'one',
          name: 'One',
          requestId: 'r1',
          assertions: const [
            {
              'id': 'a',
              'source': 'body',
              'path': r'$.token',
              'operator': 'equals',
              'expected': 'other',
            },
          ],
        ),
      ]).toJson(),
    );
    final runner = PipelineRunner(
      HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
    );
    final run = (await runner.run(
      pipeline: checked,
      requestDrafts: drafts,
      environment: {},
      defaultTimeout: const Duration(seconds: 1),
      cancellation: CancelSignal(),
      authorize: allow,
    )).valueOrNull!;
    expect(run.steps.single.assertions, hasLength(2));
    expect(run.steps.single.assertions.first.actual, '200');
    expect(run.steps.single.assertions.last.isStatus, isFalse);
    expect(run.steps.single.assertions.last.expected, '"[redacted]"');
    expect(run.steps.single.assertions.last.actual, '"[redacted]"');
  });

  test(
    'publishes safe expected and actual scalars for a failed JSON assertion',
    () async {
      final single = Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(
            id: 'one',
            name: 'One',
            requestId: 'r1',
            assertions: const [
              {
                'id': 'a',
                'source': 'body',
                'path': r'$.count',
                'operator': 'equals',
                'expected': 42,
              },
            ],
          ),
        ]).toJson(),
      );
      final runner = PipelineRunner(
        HeadlessRequestService(
          _Transport()..firstBody = '{"count":7,"token":"secret"}',
          ResponseSchemaWorker(),
        ),
      );
      final run = (await runner.run(
        pipeline: single,
        requestDrafts: drafts,
        environment: {},
        defaultTimeout: const Duration(seconds: 3),
        cancellation: CancelSignal(),
        authorize: allow,
      )).valueOrNull!;
      expect(run.steps.single.failure, PipelineFailureKind.assertion);
      expect(run.steps.single.assertions.last.expected, '42');
      expect(run.steps.single.assertions.last.actual, '7');
    },
  );

  test(
    'publishes bounded complex assertion values with secrets redacted',
    () async {
      final single = Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(
            id: 'one',
            name: 'One',
            requestId: 'r1',
            assertions: const [
              {
                'id': 'a',
                'source': 'body',
                'path': r'$.data',
                'operator': 'equals',
                'expected': {'count': 2, 'password': 'private'},
              },
              {
                'id': 'b',
                'source': 'body',
                'path': r'$.safe',
                'operator': 'equals',
                'expected': [2],
              },
            ],
          ),
        ]).toJson(),
      );
      final runner = PipelineRunner(
        HeadlessRequestService(
          _Transport()
            ..firstBody =
                '{"data":{"count":1,"password":"actual-secret"},"safe":[1]}',
          ResponseSchemaWorker(),
        ),
      );
      final run = (await runner.run(
        pipeline: single,
        requestDrafts: drafts,
        environment: {},
        defaultTimeout: const Duration(seconds: 3),
        cancellation: CancelSignal(),
        authorize: allow,
      )).valueOrNull!;
      final assertion = run.steps.single.assertions[1];
      expect(assertion.expected, '{"count":2,"password":"[redacted]"}');
      expect(assertion.actual, '"[redacted]"');
      expect(assertion.expected, isNot(contains('private')));
      expect(assertion.actual, isNot(contains('actual-secret')));
      expect(run.steps.single.assertions.last.expected, '[2]');
      expect(run.steps.single.assertions.last.actual, '[1]');
    },
  );

  test(
    'runs in order, maps response data, and preserves disabled state',
    () async {
      final transport = _Transport();
      final runner = PipelineRunner(
        HeadlessRequestService(transport, ResponseSchemaWorker()),
      );
      final result = (await runner.run(
        pipeline: pipeline(),
        requestDrafts: drafts,
        environment: {},
        defaultTimeout: const Duration(seconds: 1),
        cancellation: CancelSignal(),
        authorize: allow,
      )).valueOrNull!;
      expect(result.status, PipelineRunStatus.passed);
      expect(result.steps.map((step) => step.status), [
        PipelineStepStatus.passed,
        PipelineStepStatus.passed,
        PipelineStepStatus.disabled,
      ]);
      expect(transport.requests.last.headers['X-Session'], 'Bearer secret');
      expect(result.steps.first.sensitiveInputs, isFalse);
      expect(result.steps[1].sensitiveInputs, isTrue);
    },
  );

  test('stops on first failure and skips the remaining enabled step', () async {
    final transport = _Transport()..failFirst = true;
    final runner = PipelineRunner(
      HeadlessRequestService(transport, ResponseSchemaWorker()),
    );
    final result = (await runner.run(
      pipeline: pipeline(),
      requestDrafts: drafts,
      environment: {},
      defaultTimeout: const Duration(seconds: 1),
      cancellation: CancelSignal(),
      authorize: allow,
    )).valueOrNull!;
    expect(result.status, PipelineRunStatus.failed);
    expect(result.steps.map((step) => step.status), [
      PipelineStepStatus.failed,
      PipelineStepStatus.skipped,
      PipelineStepStatus.disabled,
    ]);
    expect(transport.requests, hasLength(1));
    expect(result.steps.first.httpStatus, 500);
    expect(result.steps[1].skipReason, PipelineSkipReason.earlierFailure);
  });

  test(
    'cancellation stops active request and skips subsequent steps',
    () async {
      final transport = _Transport()..waitForCancellation = true;
      final runner = PipelineRunner(
        HeadlessRequestService(transport, ResponseSchemaWorker()),
      );
      final signal = CancelSignal();
      final started = Completer<void>();
      final pending = runner.run(
        pipeline: pipeline(),
        requestDrafts: drafts,
        environment: {},
        defaultTimeout: const Duration(seconds: 5),
        cancellation: signal,
        authorize: allow,
        onStep: (step) {
          if (step.status == PipelineStepStatus.running &&
              !started.isCompleted) {
            started.complete();
          }
        },
      );
      await started.future;
      signal.cancel();
      final result = (await pending).valueOrNull!;
      expect(result.status, PipelineRunStatus.cancelled);
      expect(transport.requests.length, lessThanOrEqualTo(1));
      expect(result.steps[1].status, PipelineStepStatus.skipped);
      expect(result.steps[1].skipReason, PipelineSkipReason.cancelled);
    },
  );

  test(
    'timeout stops the active request without starting later steps',
    () async {
      final transport = _Transport()..waitForCancellation = true;
      final runner = PipelineRunner(
        HeadlessRequestService(transport, ResponseSchemaWorker()),
      );
      final result = (await runner.run(
        pipeline: pipeline(),
        requestDrafts: drafts,
        environment: {},
        defaultTimeout: const Duration(seconds: 1),
        cancellation: CancelSignal(),
        authorize: allow,
      )).valueOrNull!;
      expect(result.status, PipelineRunStatus.failed);
      expect(result.steps.first.failure, PipelineFailureKind.timeout);
      expect(result.steps[1].status, PipelineStepStatus.skipped);
      expect(transport.requests, hasLength(1));
    },
  );

  test('prevents concurrent runs of the same pipeline', () async {
    final transport = _Transport()..waitForCancellation = true;
    final runner = PipelineRunner(
      HeadlessRequestService(transport, ResponseSchemaWorker()),
    );
    final signal = CancelSignal();
    final started = Completer<void>();
    final first = runner.run(
      pipeline: pipeline(),
      requestDrafts: drafts,
      environment: {},
      defaultTimeout: const Duration(seconds: 5),
      cancellation: signal,
      authorize: allow,
      onStep: (step) {
        if (step.status == PipelineStepStatus.running && !started.isCompleted) {
          started.complete();
        }
      },
    );
    await started.future;
    final second = await runner.run(
      pipeline: pipeline(),
      requestDrafts: drafts,
      environment: {},
      defaultTimeout: const Duration(seconds: 5),
      cancellation: CancelSignal(),
      authorize: allow,
    );
    expect(second.failureOrNull, isA<ValidationFailure>());
    signal.cancel();
    await first;
  });

  test('cancellation does not wait for an authorization check', () async {
    final runner = PipelineRunner(
      HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
    );
    final signal = CancelSignal();
    final started = Completer<void>();
    final pending = runner.run(
      pipeline: pipeline(),
      requestDrafts: drafts,
      environment: {},
      defaultTimeout: const Duration(seconds: 5),
      cancellation: signal,
      authorize: (_) {
        started.complete();
        return Completer<Result<void>>().future;
      },
    );
    await started.future;
    signal.cancel();
    final result = (await pending.timeout(const Duration(seconds: 1)))
        .valueOrNull!;
    expect(result.status, PipelineRunStatus.cancelled);
  });
}
