import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/realtime/debouncer.dart';
import 'package:api_caffeine/core/secrets/secret_store.dart';
import 'package:api_caffeine/modules/environments/models/environment.dart';
import 'package:api_caffeine/modules/environments/models/environment_variable.dart';
import 'package:api_caffeine/modules/environments/repositories/environment_repository.dart';
import 'package:api_caffeine/modules/environments/repositories/environment_repository_impl.dart';
import 'package:api_caffeine/modules/environments/services/environment_service.dart';
import 'package:api_caffeine/modules/environments/services/variable_resolver.dart';
import 'package:api_caffeine/modules/project/project.dart';

final environmentRepositoryProvider = Provider<EnvironmentRepository>(
  (ref) => EnvironmentRepositoryImpl(ref.watch(supabaseClientProvider)),
);

final environmentServiceProvider = Provider<EnvironmentService>(
  (ref) => EnvironmentService(
    ref.watch(environmentRepositoryProvider),
    ref.watch(secretStoreProvider),
  ),
);

/// Environments of the current project. Errors carry a `Failure`.
final environmentsProvider =
    AsyncNotifierProvider<EnvironmentsNotifier, List<Environment>>(
      EnvironmentsNotifier.new,
      retry: (_, _) => null,
    );

class EnvironmentsNotifier extends AsyncNotifier<List<Environment>> {
  EnvironmentService get _service => ref.read(environmentServiceProvider);

  List<Environment> get _current => state.value ?? const [];

  @override
  Future<List<Environment>> build() async {
    final refresh = Debouncer();
    ref.onDispose(refresh.cancel);
    ref.listen(projectChangesProvider, (_, next) {
      final change = next.value;
      if (change == null) return;
      if (change.table != 'environments' && change.table != 'env_vars') return;
      // Deletes of environments we do not hold are not ours to refresh for.
      if (change.type == ChangeType.delete &&
          change.table == 'environments' &&
          !_current.any((e) => e.id == change.id)) {
        return;
      }
      refresh.run(_refresh);
    });
    final project = await ref.watch(currentProjectProvider.future);
    final result = await ref.watch(environmentServiceProvider).list(project.id);
    return result.when(
      success: (environments) => environments,
      failure: (failure) => throw failure,
    );
  }

  /// Reloads silently (no loading state) after a teammate's change.
  Future<void> _refresh() async {
    if (!ref.mounted || state.value == null) return;
    final project = await ref.read(currentProjectProvider.future);
    final result = await _service.list(project.id);
    if (!ref.mounted) return;
    if (result case Success(:final value)) state = AsyncData(value);
  }

  Future<Result<Environment>> create(String name) async {
    final project = await ref.read(currentProjectProvider.future);
    final result = await _service.create(projectId: project.id, name: name);
    if (result case Success(:final value)) {
      state = AsyncData([..._current, value]);
    }
    return result;
  }

  int? _versionOf(String id) =>
      _current.where((e) => e.id == id).firstOrNull?.version;

  Future<Result<Environment>> rename(String id, String name) =>
      _replace(_service.rename(id, name, expectedVersion: _versionOf(id)));

  Future<Result<Environment>> setProduction(String id, bool isProduction) =>
      _replace(
        _service.setProduction(
          id,
          isProduction,
          expectedVersion: _versionOf(id),
        ),
      );

  Future<Result<Environment>> saveVariables(
    String id,
    List<EnvironmentVariable> variables,
  ) => _replace(_service.saveVariables(id, variables));

  Future<Result<void>> delete(String id) async {
    final result = await _service.delete(id);
    if (result.isSuccess) {
      state = AsyncData([
        for (final e in _current)
          if (e.id != id) e,
      ]);
    }
    return result;
  }

  Future<Result<Environment>> _replace(
    Future<Result<Environment>> pending,
  ) async {
    final result = await pending;
    if (result case Success(:final value)) {
      state = AsyncData([
        for (final e in _current) e.id == value.id ? value : e,
      ]);
    }
    return result;
  }
}

/// Id of the environment picked in the top bar; null means "No environment".
final activeEnvironmentIdProvider =
    NotifierProvider<ActiveEnvironmentIdNotifier, String?>(
      ActiveEnvironmentIdNotifier.new,
    );

class ActiveEnvironmentIdNotifier extends Notifier<String?> {
  @override
  String? build() => null;

  void select(String? id) => state = id;
}

/// The selected environment, or null when none is selected (or it was deleted).
final activeEnvironmentProvider = Provider<Environment?>((ref) {
  final id = ref.watch(activeEnvironmentIdProvider);
  final environments = ref.watch(environmentsProvider).value ?? const [];
  return environments.where((e) => e.id == id).firstOrNull;
});

/// Resolver over the active environment's enabled variables.
final variableResolverProvider = Provider<VariableResolver>((ref) {
  final environment = ref.watch(activeEnvironmentProvider);
  return environment == null
      ? VariableResolver.empty
      : VariableResolver(environment.values);
});

/// The active environment's `baseUrl` variable, resolved; null if unset.
final activeBaseUrlProvider = Provider<String?>((ref) {
  final resolver = ref.watch(variableResolverProvider);
  if (!resolver.values.containsKey('baseUrl')) return null;
  final url = resolver.apply('{{baseUrl}}');
  return url.isEmpty ? null : url;
});
