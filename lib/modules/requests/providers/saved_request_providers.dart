import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/preferences/last_selection_store.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/modules/requests/models/saved_request.dart';
import 'package:api_caffeine/modules/requests/providers/request_tabs_providers.dart';
import 'package:api_caffeine/modules/requests/repositories/request_row_mapper.dart';
import 'package:api_caffeine/modules/requests/repositories/saved_request_repository.dart';
import 'package:api_caffeine/modules/requests/repositories/saved_request_repository_impl.dart';
import 'package:api_caffeine/modules/requests/services/request_draft_recovery.dart';
import 'package:api_caffeine/modules/requests/services/saved_request_service.dart';

final savedRequestRepositoryProvider = Provider<SavedRequestRepository>(
  (ref) => SavedRequestRepositoryImpl(ref.watch(supabaseClientProvider)),
);

final requestDraftRecoveryProvider = Provider<RequestDraftRecovery>(
  (ref) => RequestDraftRecovery(ref.watch(lastSelectionStoreProvider)),
);

final savedRequestServiceProvider = Provider<SavedRequestService>(
  (ref) => SavedRequestService(ref.watch(savedRequestRepositoryProvider)),
);

/// All saved requests in the current project's collections.
/// Reloads when the set of collections changes. Errors carry a `Failure`.
final savedRequestsProvider =
    AsyncNotifierProvider<SavedRequestsNotifier, List<SavedRequest>>(
      SavedRequestsNotifier.new,
      retry: (_, _) => null,
    );

class SavedRequestsNotifier extends AsyncNotifier<List<SavedRequest>> {
  SavedRequestService get _service => ref.read(savedRequestServiceProvider);

  List<SavedRequest> get _current => state.value ?? const [];

  @override
  Future<List<SavedRequest>> build() async {
    ref.listen(projectChangesProvider, (_, next) {
      final change = next.value;
      if (change != null && change.table == 'requests') _apply(change);
    });

    // Keep open tabs in step with the stored requests (renames, deletes).
    listenSelf((_, next) {
      final requests = next.value;
      if (next.isLoading || requests == null) return;
      ref.read(requestTabsProvider.notifier).reconcile(requests);
    });

    // Only the ids matter: renaming a collection must not reload requests.
    final ids = await ref.watch(
      collectionsProvider.selectAsync((all) => all.map((c) => c.id).join(',')),
    );
    if (ids.isEmpty) return const [];

    final result = await ref
        .watch(savedRequestServiceProvider)
        .list(ids.split(','));
    return result.when(
      success: (requests) => requests,
      failure: (failure) => throw failure,
    );
  }

  /// Saves the tab: updates its request if it has one, otherwise creates it
  /// in [collectionId] under [name].
  Future<Result<SavedRequest>> saveTab(
    String tabId, {
    String? collectionId,
    String? name,

    /// Save over a teammate's newer version (after the conflict dialog).
    bool overwrite = false,
  }) async {
    final tab = ref
        .read(requestTabsProvider)
        .tabs
        .where((t) => t.id == tabId)
        .firstOrNull;
    if (tab == null) {
      return const Result.failure(ValidationFailure('This tab was closed.'));
    }

    final existingId = tab.savedRequestId;
    final Result<SavedRequest> result;
    if (existingId != null) {
      var expected = tab.savedVersion;
      if (overwrite) {
        final latest = await _latest(existingId, tab.collectionId);
        if (latest.failureOrNull case final failure?) {
          return Result.failure(failure);
        }
        expected = latest.valueOrNull!.version;
      }
      result = await _service.update(
        existingId,
        name: name ?? tab.name,
        draft: tab.draft,
        expectedVersion: expected,
      );
    } else if (collectionId == null) {
      return const Result.failure(
        ValidationFailure('Choose a collection to save in.'),
      );
    } else {
      result = await _service.create(
        collectionId: collectionId,
        name: name ?? tab.name,
        draft: tab.draft,
        existing: _current,
      );
    }

    if (result case Success(:final value)) {
      _upsert(value);
      ref.read(requestTabsProvider.notifier).markSaved(tabId, value);
    }
    return result;
  }

  /// Drops the edits of the tab and shows what is stored now.
  Future<Result<SavedRequest>> reloadTab(String tabId) async {
    final tab = ref
        .read(requestTabsProvider)
        .tabs
        .where((t) => t.id == tabId)
        .firstOrNull;
    final id = tab?.savedRequestId;
    if (tab == null || id == null) {
      return const Result.failure(ValidationFailure('This tab was closed.'));
    }
    final latest = await _latest(id, tab.collectionId);
    if (latest case Success(:final value)) {
      _upsert(value);
      ref.read(requestTabsProvider.notifier).resetToSaved(tabId, value);
    }
    return latest;
  }

  Future<Result<SavedRequest>> _latest(String id, String? collectionId) async {
    final result = await ref
        .read(savedRequestRepositoryProvider)
        .listByCollections([?collectionId], requestId: id);
    return switch (result) {
      Success(:final value) when value.isNotEmpty => Result.success(
        value.first,
      ),
      Success() => const Result.failure(
        StorageFailure('This request was deleted by someone else.'),
      ),
      Err(:final failure) => Result.failure(failure),
    };
  }

  /// Creates a collection named [collectionName], then saves the tab in it.
  Future<Result<SavedRequest>> saveTabInNewCollection(
    String tabId, {
    required String collectionName,
    required String name,
  }) async {
    final created = await ref
        .read(collectionsProvider.notifier)
        .create(collectionName);
    final collection = created.valueOrNull;
    if (collection == null) return Result.failure(created.failureOrNull!);
    return saveTab(tabId, collectionId: collection.id, name: name);
  }

  /// Creates [items] in [collectionId], in order, after the requests already
  /// there. Stops at the first failure; the ones created before it stay.
  Future<Result<List<SavedRequest>>> createMany(
    String collectionId,
    List<({String name, HttpRequestDraft draft})> items,
  ) async {
    final created = <SavedRequest>[];
    for (final item in items) {
      final result = await _service.create(
        collectionId: collectionId,
        name: item.name,
        draft: withParamsFromUrl(item.draft),
        existing: _current,
      );
      switch (result) {
        case Success(:final value):
          _upsert(value);
          created.add(value);
        case Err(:final failure):
          return Result.failure(failure);
      }
    }
    return Result.success(created);
  }

  Future<Result<SavedRequest>> rename(String id, String name) async {
    final result = await _service.rename(id, name);
    if (result case Success(:final value)) _upsert(value);
    return result;
  }

  Future<Result<SavedRequest>> duplicate(SavedRequest source) async {
    final result = await _service.duplicate(source, _current);
    if (result case Success(:final value)) _upsert(value);
    return result;
  }

  Future<Result<void>> delete(String id) async {
    final result = await _service.delete(id);
    if (result.isSuccess) {
      // Before the list changes: reconciling would detach the tab instead.
      ref.read(requestTabsProvider.notifier).closeDeletedRequest(id);
      state = AsyncData([
        for (final r in _current)
          if (r.id != id) r,
      ]);
    }
    return result;
  }

  /// Applies a teammate's change. Deletes of ids we do not hold are ignored,
  /// and so are requests of collections we do not hold.
  void _apply(ProjectChange change) {
    if (change.type == ChangeType.delete) {
      ref.read(requestTabsProvider.notifier).closeDeletedRequest(change.id);
    }
    final current = state.value;
    if (current == null) return;
    if (change.type == ChangeType.delete) {
      if (current.any((r) => r.id == change.id)) {
        state = AsyncData([
          for (final r in current)
            if (r.id != change.id) r,
        ]);
      }
      return;
    }
    final incoming = RequestRowMapper.fromRow(change.record);
    final collections = ref.read(collectionsProvider).value ?? const [];
    if (!collections.any((c) => c.id == incoming.collectionId)) return;
    final known = current.where((r) => r.id == incoming.id).firstOrNull;
    if (known != null && known.version > incoming.version) return;
    _upsert(incoming);
  }

  void _upsert(SavedRequest saved) {
    final exists = _current.any((r) => r.id == saved.id);
    state = AsyncData(
      exists
          ? [for (final r in _current) r.id == saved.id ? saved : r]
          : [..._current, saved],
    );
  }
}
