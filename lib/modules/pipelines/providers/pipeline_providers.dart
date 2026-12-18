import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/realtime/debouncer.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_draft_controller.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_draft_registry.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_run_controller.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository_impl.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_duplicator.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_creation.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_project_access.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_execution_service.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/modules/auth/auth.dart';

final pipelineRepositoryProvider = Provider<PipelineRepository>(
  (ref) => PipelineRepositoryImpl(ref.watch(supabaseClientProvider)),
);

final pipelineRunnerProvider = Provider<PipelineRunner>(
  (ref) => PipelineRunner(ref.watch(headlessRequestServiceProvider)),
);

final pipelineProjectAccessProvider = Provider<PipelineProjectAccess>(
  (ref) => PipelineProjectAccess(
    ref.watch(pipelineRepositoryProvider),
    ref.watch(collectionRepositoryProvider),
    ref.watch(savedRequestRepositoryProvider),
  ),
);

final pipelineExecutionServiceProvider = Provider<PipelineExecutionService>(
  (ref) => PipelineExecutionService(
    ref.watch(pipelineProjectAccessProvider),
    ref.watch(environmentServiceProvider),
    ref.watch(pipelineRunnerProvider),
  ),
);

final pipelineRunControllerProvider = Provider<PipelineRunController>((ref) {
  final controller = PipelineRunController(
    ref.watch(pipelineExecutionServiceProvider),
  );
  ref.listen(currentProjectProvider, (previous, next) {
    final project = next.value;
    if (project != null &&
        controller.projectId != null &&
        project.id != controller.projectId) {
      controller.clear();
    }
  });
  ref.listen(sessionProvider, (previous, next) {
    if (previous?.value?.id != null && previous?.value?.id != next.value?.id) {
      controller.clear();
    }
  });
  ref.onDispose(controller.dispose);
  return controller;
});

final pipelineDraftProvider = Provider.autoDispose
    .family<PipelineDraftController, Pipeline>((ref, pipeline) {
      final controller = PipelineDraftController(
        ref.watch(pipelineRepositoryProvider),
        pipeline,
      );
      ref.onDispose(controller.dispose);
      return controller;
    });

final pipelineDraftRegistryProvider = Provider<PipelineDraftRegistry>((ref) {
  final registry = PipelineDraftRegistry(
    ref.watch(pipelineRepositoryProvider),
    () => ref.invalidate(pipelinesProvider),
  );
  var ownerId = ref.read(sessionProvider).value?.id;
  ref.listen(sessionProvider, (previous, next) {
    if (next.isLoading || next.hasError) return;
    final nextId = next.value?.id;
    if (ownerId != null && ownerId != nextId) registry.clear();
    ownerId = nextId;
  });
  ref.onDispose(registry.dispose);
  return registry;
});

final pipelinesProvider =
    AsyncNotifierProvider<PipelinesNotifier, List<Pipeline>>(
      PipelinesNotifier.new,
      retry: (_, _) => null,
    );

class PipelinesNotifier extends AsyncNotifier<List<Pipeline>> {
  @override
  Future<List<Pipeline>> build() async {
    final refresh = Debouncer();
    ref.onDispose(refresh.cancel);
    ref.listen(projectChangesProvider, (_, next) {
      final change = next.value;
      if (change == null || change.table != 'pipelines') return;
      // Deletes of ids we do not hold are not ours to refresh for.
      if (change.type == ChangeType.delete &&
          !(state.value ?? const []).any((p) => p.id == change.id)) {
        return;
      }
      refresh.run(_refresh);
    });
    final project = await ref.watch(currentProjectProvider.future);
    final result = await ref
        .watch(pipelineRepositoryProvider)
        .list(project.id);
    return result.when(
      success: (value) => value,
      failure: (failure) => throw failure,
    );
  }

  /// Reloads silently (no loading state) after a teammate's change.
  Future<void> _refresh() async {
    if (!ref.mounted || state.value == null) return;
    final project = await ref.read(currentProjectProvider.future);
    final result = await ref.read(pipelineRepositoryProvider).list(project.id);
    if (!ref.mounted) return;
    if (result case Success(:final value)) state = AsyncData(value);
  }

  Future<Result<Pipeline>> create(String name) async {
    final project = await ref.read(currentProjectProvider.future);
    final result = await ref
        .read(pipelineRepositoryProvider)
        .create(projectId: project.id, name: name);
    if (result is Success<Pipeline> && ref.mounted) {
      ref.invalidateSelf();
    }
    return result;
  }

  Future<Result<Pipeline>> createFromCollection({
    required String name,
    required String projectId,
    required String collectionId,
    required List<String> requestIds,
  }) async {
    final valid = validateName(name, label: 'Pipeline name');
    if (valid.failure case final failure?) return Result.failure(failure);
    if (requestIds.isEmpty) {
      return const Result.failure(
        ValidationFailure('Select at least one request.'),
      );
    }
    if (requestIds.toSet().length != requestIds.length) {
      return const Result.failure(
        ValidationFailure(
          'Duplicate requests are not supported during collection creation.',
        ),
      );
    }
    try {
      final current = await ref.read(currentProjectProvider.future);
      if (!ref.mounted || current.id != projectId) {
        return const Result.failure(
          StorageFailure('Project changed. Close this dialog and try again.'),
        );
      }
      final available = await ref
          .read(pipelineProjectAccessProvider)
          .collectionRequests(projectId, collectionId);
      if (available case Err(:final failure)) return Result.failure(failure);
      if (!ref.mounted) {
        return const Result.failure(StorageFailure('Screen closed.'));
      }
      final definition = PipelineCreation().fromRequests(
        requestIds,
        available.valueOrNull!,
      );
      if (definition case Err(:final failure)) return Result.failure(failure);
      final refreshedProject = await ref.read(
        currentProjectProvider.future,
      );
      if (!ref.mounted || refreshedProject.id != projectId) {
        return const Result.failure(
          StorageFailure('Project changed. Close this dialog and try again.'),
        );
      }
      final saved = await ref
          .read(pipelineRepositoryProvider)
          .create(
            projectId: projectId,
            name: valid.name!,
            definition: definition.valueOrNull!,
          );
      if (saved is Success<Pipeline> && ref.mounted) ref.invalidateSelf();
      return saved;
    } on Failure catch (failure) {
      return Result.failure(failure);
    }
  }

  Future<Result<Pipeline>> save({
    required Pipeline pipeline,
    required String name,
    required Map<String, dynamic> definition,
  }) async {
    final result = await ref
        .read(pipelineRepositoryProvider)
        .save(pipeline: pipeline, name: name, definition: definition);
    if (result is Success<Pipeline> && ref.mounted) {
      ref.invalidateSelf();
    }
    return result;
  }

  Future<Result<Pipeline>> duplicate(Pipeline pipeline) async {
    final Map<String, dynamic> definition;
    try {
      definition = PipelineDuplicator().duplicate(pipeline);
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Pipeline definition cannot be duplicated.'),
      );
    }
    final existing = state.value ?? const <Pipeline>[];
    final result = await ref
        .read(pipelineRepositoryProvider)
        .create(
          projectId: pipeline.projectId,
          name: nextCopyName(pipeline.name, existing.map((item) => item.name)),
          definition: definition,
        );
    if (result is Success<Pipeline> && ref.mounted) ref.invalidateSelf();
    return result;
  }

  Future<Result<void>> delete(Pipeline pipeline) async {
    final result = await ref
        .read(pipelineRepositoryProvider)
        .delete(projectId: pipeline.projectId, id: pipeline.id);
    if (result.isSuccess && ref.mounted) ref.invalidateSelf();
    return result;
  }
}
