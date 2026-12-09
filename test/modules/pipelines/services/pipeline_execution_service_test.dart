import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_execution_service.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_workspace_access.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_worker.dart';

class _Pipelines extends Mock implements PipelineRepository {}

class _Collections extends Mock implements CollectionRepository {}

class _Requests extends Mock implements SavedRequestRepository {}

class _Environments extends Mock implements EnvironmentService {}

class _Transport implements HttpRequestRepository {
  int calls = 0;
  @override
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal signal, {
    int? maxResponseBytes,
  }) async {
    calls++;
    return const Result.success(
      HttpResponseResult(
        statusCode: 200,
        headers: {},
        body: '{}',
        duration: Duration.zero,
        sizeBytes: 2,
      ),
    );
  }
}

void main() {
  final definition = PipelineDefinition([
    PipelineStep(id: 'step', name: 'Request', requestId: 'request'),
  ]);
  final pipeline = Pipeline(
    id: 'p',
    workspaceId: 'w',
    name: 'P',
    formatVersion: 1,
    revision: 2,
    definition: definition.toJson(),
  );
  late _Pipelines pipelines;
  late _Collections collections;
  late _Requests requests;
  late _Environments environments;
  late _Transport transport;
  late PipelineExecutionService service;
  setUp(() {
    pipelines = _Pipelines();
    collections = _Collections();
    requests = _Requests();
    environments = _Environments();
    transport = _Transport();
    when(() => pipelines.list('w', pipelineId: 'p'))
        .thenAnswer((_) async => Result.success([pipeline]));
    when(() => collections.list('w')).thenAnswer(
      (_) async => const Result.success([
        Collection(id: 'c', workspaceId: 'w', name: 'C'),
      ]),
    );
    const saved = [
      SavedRequest(
        id: 'request',
        collectionId: 'c',
        name: 'R',
        draft: HttpRequestDraft(url: 'https://api.test'),
      ),
    ];
    when(() => requests.listByCollections(['c']))
        .thenAnswer((_) async => const Result.success(saved));
    when(() => requests.listByCollections(['c'], requestId: 'request'))
        .thenAnswer((_) async => const Result.success(saved));
    service = PipelineExecutionService(
      PipelineWorkspaceAccess(pipelines, collections, requests),
      environments,
      PipelineRunner(HeadlessRequestService(transport, ResponseSchemaWorker())),
    );
  });

  test(
    'runs committed workspace requests with per-step access recheck',
    () async {
      final result = await service.run(
        pipeline: pipeline,
        environmentId: null,
        productionConfirmed: false,
        defaultTimeout: const Duration(seconds: 5),
        cancellation: CancelSignal(),
      );
      expect(result.valueOrNull!.status, PipelineRunStatus.passed);
      expect(transport.calls, 1);
      verify(() => pipelines.list('w', pipelineId: 'p')).called(2);
      verify(() => requests.listByCollections(['c'])).called(1);
      verify(() => requests.listByCollections(['c'], requestId: 'request'))
          .called(1);
    },
  );

  test('uses the stored definition instead of caller-supplied edits', () async {
    const forged = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 2,
      definition: {'steps': []},
    );
    final result = await service.run(
      pipeline: forged,
      environmentId: null,
      productionConfirmed: false,
      defaultTimeout: const Duration(seconds: 5),
      cancellation: CancelSignal(),
    );
    expect(result.valueOrNull!.status, PipelineRunStatus.passed);
    expect(transport.calls, 1);
  });

  test('blocks stale definitions and missing requests', () async {
    final stale = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 1,
      definition: definition.toJson(),
    );
    final result = await service.run(
      pipeline: stale,
      environmentId: null,
      productionConfirmed: false,
      defaultTimeout: const Duration(seconds: 5),
      cancellation: CancelSignal(),
    );
    expect(result.failureOrNull, isNotNull);
    expect(transport.calls, 0);
    when(() => requests.listByCollections(['c']))
        .thenAnswer((_) async => const Result.success([]));
    final missing = await service.run(
      pipeline: pipeline,
      environmentId: null,
      productionConfirmed: false,
      defaultTimeout: const Duration(seconds: 5),
      cancellation: CancelSignal(),
    );
    expect(missing.failureOrNull, isNotNull);
    expect(transport.calls, 0);
  });

  test('stops before dispatch when request access is revoked', () async {
    when(() => requests.listByCollections(['c'], requestId: 'request'))
        .thenAnswer((_) async => const Result.success([]));
    final result = await service.run(
      pipeline: pipeline,
      environmentId: null,
      productionConfirmed: false,
      defaultTimeout: const Duration(seconds: 5),
      cancellation: CancelSignal(),
    );
    expect(result.valueOrNull!.status, PipelineRunStatus.failed);
    expect(
      result.valueOrNull!.steps.single.failure,
      PipelineFailureKind.unauthorized,
    );
    expect(transport.calls, 0);
  });

  test(
    'propagates device-secret sensitivity through environment aliases',
    () async {
      when(() => environments.list('w')).thenAnswer(
        (_) async => const Result.success([
          Environment(
            id: 'dev',
            workspaceId: 'w',
            name: 'Development',
            variables: [
              EnvironmentVariable(key: 'TOKEN', value: 'secret', secret: true),
              EnvironmentVariable(key: 'ALIAS', value: '{{TOKEN}}'),
            ],
          ),
        ]),
      );
      when(() => requests.listByCollections(['c'])).thenAnswer(
        (_) async => const Result.success([
          SavedRequest(
            id: 'request',
            collectionId: 'c',
            name: 'R',
            draft: HttpRequestDraft(
              url: 'https://api.test',
              headers: [KeyValue(key: 'X-Custom', value: '{{ALIAS}}')],
            ),
          ),
        ]),
      );
      final result = await service.run(
        pipeline: pipeline,
        environmentId: 'dev',
        productionConfirmed: false,
        defaultTimeout: const Duration(seconds: 5),
        cancellation: CancelSignal(),
      );
      expect(result.valueOrNull!.status, PipelineRunStatus.passed);
      expect(result.valueOrNull!.steps.single.sensitiveInputs, isTrue);
    },
  );

  test(
    'requires confirmation for freshly loaded production environment',
    () async {
      when(() => environments.list('w')).thenAnswer(
        (_) async => const Result.success([
          Environment(
            id: 'prod',
            workspaceId: 'w',
            name: 'Production',
            isProduction: true,
          ),
        ]),
      );
      final denied = await service.run(
        pipeline: pipeline,
        environmentId: 'prod',
        productionConfirmed: false,
        defaultTimeout: const Duration(seconds: 5),
        cancellation: CancelSignal(),
      );
      expect(denied.failureOrNull, isNotNull);
      expect(transport.calls, 0);
      final allowed = await service.run(
        pipeline: pipeline,
        environmentId: 'prod',
        productionConfirmed: true,
        defaultTimeout: const Duration(seconds: 5),
        cancellation: CancelSignal(),
      );
      expect(allowed.valueOrNull!.status, PipelineRunStatus.passed);
      expect(transport.calls, 1);
    },
  );
}
