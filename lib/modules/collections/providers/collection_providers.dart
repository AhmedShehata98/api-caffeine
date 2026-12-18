import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/collections/models/collection.dart';
import 'package:api_caffeine/modules/collections/repositories/collection_repository.dart';
import 'package:api_caffeine/modules/collections/repositories/collection_repository_impl.dart';
import 'package:api_caffeine/modules/collections/services/collection_service.dart';
import 'package:api_caffeine/modules/project/project.dart';

final collectionRepositoryProvider = Provider<CollectionRepository>(
  (ref) => CollectionRepositoryImpl(ref.watch(supabaseClientProvider)),
);

final collectionServiceProvider = Provider<CollectionService>(
  (ref) => CollectionService(ref.watch(collectionRepositoryProvider)),
);

/// Collections of the current project. Errors carry a `Failure`.
final collectionsProvider =
    AsyncNotifierProvider<CollectionsNotifier, List<Collection>>(
      CollectionsNotifier.new,
      retry: (_, _) => null,
    );

class CollectionsNotifier extends AsyncNotifier<List<Collection>> {
  CollectionService get _service => ref.read(collectionServiceProvider);

  List<Collection> get _current => state.value ?? const [];

  @override
  Future<List<Collection>> build() async {
    ref.listen(projectChangesProvider, (_, next) {
      final change = next.value;
      if (change != null && change.table == 'collections') _apply(change);
    });
    final project = await ref.watch(currentProjectProvider.future);
    final result = await ref
        .watch(collectionServiceProvider)
        .list(project.id);
    return result.when(
      success: (collections) => collections,
      failure: (failure) => throw failure,
    );
  }

  /// Applies a teammate's change. Deletes of ids we do not hold are ignored
  /// (the database sends them to everyone listening).
  void _apply(ProjectChange change) {
    final current = state.value;
    if (current == null) return;
    switch (change.type) {
      case ChangeType.delete:
        if (current.any((c) => c.id == change.id)) {
          state = AsyncData([
            for (final c in current)
              if (c.id != change.id) c,
          ]);
        }
      case ChangeType.insert || ChangeType.update:
        final incoming = Collection.fromJson(change.record);
        final known = current.any((c) => c.id == incoming.id);
        // Never replace a row with an older version (echo of our own write).
        if (known &&
            current.firstWhere((c) => c.id == incoming.id).version >
                incoming.version) {
          return;
        }
        state = AsyncData(
          known
              ? [for (final c in current) c.id == incoming.id ? incoming : c]
              : [...current, incoming]
            ..sort((a, b) => a.position.compareTo(b.position)),
        );
    }
  }

  Future<Result<Collection>> create(String name) async {
    final project = await ref.read(currentProjectProvider.future);
    final result = await _service.create(
      projectId: project.id,
      name: name,
      existing: _current,
    );
    if (result case Success(:final value)) {
      state = AsyncData([..._current, value]);
    }
    return result;
  }

  Future<Result<Collection>> rename(String id, String name) async {
    final version = _current.where((c) => c.id == id).firstOrNull?.version;
    final result = await _service.rename(id, name, expectedVersion: version);
    if (result case Success(:final value)) {
      state = AsyncData([for (final c in _current) c.id == id ? value : c]);
    }
    return result;
  }

  Future<Result<void>> delete(String id) async {
    final result = await _service.delete(id);
    if (result.isSuccess) {
      state = AsyncData([
        for (final c in _current)
          if (c.id != id) c,
      ]);
    }
    return result;
  }

  Future<Result<Collection>> duplicate(Collection source) async {
    final result = await _service.duplicate(source, _current);
    if (result case Success(:final value)) {
      state = AsyncData([..._current, value]);
    }
    return result;
  }
}
