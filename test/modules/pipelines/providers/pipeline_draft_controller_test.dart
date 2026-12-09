import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_draft_controller.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_draft_registry.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository.dart';

class _Repository implements PipelineRepository {
  Object? saveError;
  final calls =
      <
        ({
          Pipeline pipeline,
          String name,
          Map<String, dynamic> definition,
          Completer<Result<Pipeline>> completer,
        })
      >[];

  @override
  Future<Result<Pipeline>> save({
    required Pipeline pipeline,
    required String name,
    required Map<String, dynamic> definition,
  }) {
    if (saveError case final error?) throw error;
    final completer = Completer<Result<Pipeline>>();
    calls.add((
      pipeline: pipeline,
      name: name,
      definition: definition,
      completer: completer,
    ));
    return completer.future;
  }

  @override
  Future<Result<Pipeline>> create({
    required String workspaceId,
    required String name,
    Map<String, dynamic>? definition,
  }) => throw UnimplementedError();
  @override
  Future<Result<void>> delete({
    required String workspaceId,
    required String id,
  }) => throw UnimplementedError();
  @override
  Future<Result<List<Pipeline>>> list(
    String workspaceId, {
    String? pipelineId,
  }) => throw UnimplementedError();
}

Pipeline _pipeline(
  int revision,
  String name,
  Map<String, dynamic> definition,
) => Pipeline(
  id: 'p',
  workspaceId: 'w',
  name: name,
  formatVersion: 1,
  revision: revision,
  definition: definition,
);

void main() {
  test('serializes saves and retains edits made during a save', () async {
    final repository = _Repository();
    final controller = PipelineDraftController(
      repository,
      _pipeline(1, 'Original', {'steps': []}),
    );
    addTearDown(controller.dispose);
    controller.edit(name: 'First', definition: {'steps': []});
    final pending = controller.flush();
    await Future<void>.delayed(Duration.zero);
    controller.edit(name: 'Second', definition: {'steps': []});
    repository.calls.first.completer.complete(
      Result.success(_pipeline(2, 'First', {'steps': []})),
    );
    await Future<void>.delayed(Duration.zero);
    expect(repository.calls, hasLength(2));
    expect(repository.calls.last.pipeline.revision, 2);
    expect(repository.calls.last.name, 'Second');
    repository.calls.last.completer.complete(
      Result.success(_pipeline(3, 'Second', {'steps': []})),
    );
    expect((await pending).isSuccess, isTrue);
    expect(controller.dirty, isFalse);
    expect(controller.committed.revision, 3);
  });

  test('save failures keep the draft for retry', () async {
    final repository = _Repository();
    final controller = PipelineDraftController(
      repository,
      _pipeline(1, 'Original', {'steps': []}),
    );
    addTearDown(controller.dispose);
    controller.edit(name: 'Changed', definition: {'steps': []});
    final first = controller.flush();
    await Future<void>.delayed(Duration.zero);
    repository.calls.first.completer.complete(
      const Result.failure(StorageFailure('Conflict')),
    );
    expect((await first).isSuccess, isFalse);
    expect(controller.dirty, isTrue);
    expect(controller.name, 'Changed');
    expect(controller.failure, isA<StorageFailure>());
    final retry = controller.flush();
    await Future<void>.delayed(Duration.zero);
    repository.calls.last.completer.complete(
      Result.success(_pipeline(2, 'Changed', {'steps': []})),
    );
    expect((await retry).isSuccess, isTrue);
    expect(controller.dirty, isFalse);
  });

  test('unexpected save exceptions leave a retryable draft', () async {
    final repository = _Repository()..saveError = StateError('private detail');
    final controller = PipelineDraftController(
      repository,
      _pipeline(1, 'Original', {'steps': []}),
    );
    addTearDown(controller.dispose);
    controller.edit(name: 'Changed', definition: {'steps': []});
    final failed = await controller.flush();
    expect(failed.isSuccess, isFalse);
    expect(controller.saving, isFalse);
    expect(controller.dirty, isTrue);
    expect(controller.failure!.message, 'Could not save pipeline.');
    repository.saveError = null;
    final retry = controller.flush();
    await Future<void>.delayed(Duration.zero);
    repository.calls.single.completer.complete(
      Result.success(_pipeline(2, 'Changed', {'steps': []})),
    );
    expect((await retry).isSuccess, isTrue);
  });

  test(
    'disposal before the flush microtask prevents a repository write',
    () async {
      final repository = _Repository();
      final controller = PipelineDraftController(
        repository,
        _pipeline(1, 'Original', {'steps': []}),
      );
      controller.edit(name: 'Changed', definition: {'steps': []});
      final pending = controller.flush();
      controller.dispose();
      expect((await pending).isSuccess, isFalse);
      expect(repository.calls, isEmpty);
    },
  );

  test('does not start queued saves after disposal', () async {
    final repository = _Repository();
    final controller = PipelineDraftController(
      repository,
      _pipeline(1, 'Original', {'steps': []}),
    );
    controller.edit(name: 'First', definition: {'steps': []});
    final pending = controller.flush();
    await Future<void>.delayed(Duration.zero);
    controller.edit(name: 'Second', definition: {'steps': []});
    controller.dispose();
    repository.calls.single.completer.complete(
      Result.success(_pipeline(2, 'First', {'steps': []})),
    );
    expect((await pending).isSuccess, isFalse);
    expect(repository.calls, hasLength(1));
    expect((await controller.flush()).isSuccess, isFalse);
  });

  test('registry keeps dirty drafts across selections and refreshes clean revisions', () {
    final repository = _Repository();
    final registry = PipelineDraftRegistry(repository, () {});
    addTearDown(registry.dispose);
    final draft = registry.forPipeline(_pipeline(1, 'Original', {'steps': []}));
    draft.edit(name: 'Local', definition: {'steps': []});
    final changedRemote = _pipeline(2, 'Remote', {'steps': []});
    expect(registry.forPipeline(changedRemote), same(draft));
    expect(draft.visible.name, 'Local');
    draft.discard();
    expect(draft.visible.name, 'Original');
    final refreshed = registry.forPipeline(changedRemote);
    expect(refreshed, isNot(same(draft)));
    expect(refreshed.visible.name, 'Remote');
  });
}
