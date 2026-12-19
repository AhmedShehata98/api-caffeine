import 'dart:async';

import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:mocktail/mocktail.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/secrets/secret_store.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/settings/settings.dart';
import 'package:api_caffeine/modules/project/project.dart';

class MockAuthRepository extends Mock implements AuthRepository {}

class MockProjectRepository extends Mock implements ProjectRepository {}

class MockOrganizationRepository extends Mock
    implements OrganizationRepository {}

/// A guest session stored by an older version of the app.
const guestUser = AuthUser(id: 'guest-1', isAnonymous: true);

/// The account tests are signed in to by default.
const testUser = AuthUser(
  id: 'user-1',
  isAnonymous: false,
  email: 'dev@test.dev',
  fullName: 'Dev User',
);
const testProject = Project(
  id: 'ws-1',
  organizationId: 'org-1',
  name: 'My Workspace',
);

/// Mocked auth and project repositories so widget tests never touch Supabase.
MockAuthRepository stubAuth({AuthUser? user = testUser}) {
  final repository = MockAuthRepository();
  when(() => repository.currentUser).thenReturn(user);
  when(() => repository.restoreSession())
      .thenAnswer((_) async => Result.success(repository.currentUser));
  when(() => repository.userChanges).thenAnswer((_) => const Stream.empty());
  when(() => repository.callbackErrors).thenAnswer((_) => const Stream.empty());
  return repository;
}

MockProjectRepository stubProjects([Result<Project>? result]) {
  final repository = MockProjectRepository();
  when(
    () => repository.loadDefault(
      organizationId: any(named: 'organizationId'),
      projectId: any(named: 'projectId'),
    ),
  ).thenAnswer((_) async => result ?? const Result.success(testProject));
  when(() => repository.list(any()))
      .thenAnswer((_) async => const Result.success([testProject]));
  when(() => repository.roleOf(any()))
      .thenAnswer((_) async => const Result.success(ProjectRole.editor));
  return repository;
}

const testOrganization = Organization(
  id: 'org-1',
  name: 'Personal',
  type: OrganizationType.personal,
);

/// One personal organization owned by the test user.
MockOrganizationRepository stubOrganizations() {
  final repository = MockOrganizationRepository();
  when(() => repository.listMine()).thenAnswer(
    (_) async => const Result.success([
      OrganizationMembership(
        organization: testOrganization,
        role: OrganizationRole.owner,
      ),
    ]),
  );
  when(() => repository.members(any()))
      .thenAnswer((_) async => const Result.success([]));
  when(() => repository.previewInvitation(any()))
      .thenAnswer((_) async => const Result.failure(NetworkFailure('Offline')));
  return repository;
}

/// In-memory stand-in for the database, shared by the fake collection and
/// request repositories so deletes cascade and duplicates copy requests.
class FakeStore {
  FakeStore({
    List<Collection> collections = const [],
    List<SavedRequest> requests = const [],
    List<Environment> environments = const [],
  }) : collections = [...collections],
       requests = [...requests],
       environments = [...environments];

  final List<Collection> collections;
  final List<SavedRequest> requests;
  final List<Environment> environments;

  /// What [FakeSecretStore] keeps "on this device".
  final Map<String, String> secrets = {};

  /// When set, every [FakeSecretStore] call fails with it.
  Failure? secretFailure;

  /// When set, every repository call fails with it.
  Failure? failure;

  int _counter = 0;
  String nextId(String prefix) => '$prefix-${++_counter}';
}

class FakeCollectionRepository implements CollectionRepository {
  FakeCollectionRepository(this.store);

  final FakeStore store;

  Result<T>? _failed<T>() =>
      store.failure == null ? null : Result.failure(store.failure!);

  @override
  Future<Result<List<Collection>>> list(String projectId) async =>
      _failed() ?? Result.success([...store.collections]);

  @override
  Future<Result<Collection>> create({
    required String projectId,
    required String name,
    required int position,
  }) async {
    final failed = _failed<Collection>();
    if (failed != null) return failed;
    final created = Collection(
      id: store.nextId('col'),
      projectId: projectId,
      name: name,
      position: position,
    );
    store.collections.add(created);
    return Result.success(created);
  }

  @override
  Future<Result<Collection>> rename(
    String id,
    String name, {
    int? expectedVersion,
  }) async {
    final failed = _failed<Collection>();
    if (failed != null) return failed;
    final index = store.collections.indexWhere((c) => c.id == id);
    store.collections[index] = store.collections[index].copyWith(name: name);
    return Result.success(store.collections[index]);
  }

  @override
  Future<Result<void>> delete(String id) async {
    final failed = _failed<void>();
    if (failed != null) return failed;
    store.collections.removeWhere((c) => c.id == id);
    store.requests.removeWhere((r) => r.collectionId == id);
    return const Result.success(null);
  }

  @override
  Future<Result<Collection>> duplicate(String id, String newName) async {
    final failed = _failed<Collection>();
    if (failed != null) return failed;
    final source = store.collections.firstWhere((c) => c.id == id);
    final copy = source.copyWith(
      id: store.nextId('col'),
      name: newName,
      position: store.collections.length,
    );
    store.collections.add(copy);
    for (final r in [...store.requests.where((r) => r.collectionId == id)]) {
      store.requests.add(
        r.copyWith(id: store.nextId('req'), collectionId: copy.id),
      );
    }
    return Result.success(copy);
  }
}

class FakeSavedRequestRepository implements SavedRequestRepository {
  FakeSavedRequestRepository(this.store);

  final FakeStore store;

  Result<T>? _failed<T>() =>
      store.failure == null ? null : Result.failure(store.failure!);

  @override
  Future<Result<List<SavedRequest>>> listByCollections(
    List<String> collectionIds, {
    String? requestId,
  }) async =>
      _failed() ??
      Result.success([
        for (final r in store.requests)
          if (collectionIds.contains(r.collectionId) &&
              (requestId == null || r.id == requestId))
            r,
      ]);

  @override
  Future<Result<SavedRequest>> create({
    required String collectionId,
    required String name,
    required int position,
    required HttpRequestDraft draft,
  }) async {
    final failed = _failed<SavedRequest>();
    if (failed != null) return failed;
    final created = SavedRequest(
      id: store.nextId('req'),
      collectionId: collectionId,
      name: name,
      position: position,
      draft: draft,
    );
    store.requests.add(created);
    return Result.success(created);
  }

  @override
  Future<Result<SavedRequest>> update(
    String id, {
    required String name,
    required HttpRequestDraft draft,
    int? expectedVersion,
  }) async {
    final failed = _failed<SavedRequest>();
    if (failed != null) return failed;
    final index = store.requests.indexWhere((r) => r.id == id);
    store.requests[index] = store.requests[index].copyWith(
      name: name,
      draft: draft,
    );
    return Result.success(store.requests[index]);
  }

  @override
  Future<Result<SavedRequest>> rename(String id, String name) async {
    final failed = _failed<SavedRequest>();
    if (failed != null) return failed;
    final index = store.requests.indexWhere((r) => r.id == id);
    store.requests[index] = store.requests[index].copyWith(name: name);
    return Result.success(store.requests[index]);
  }

  @override
  Future<Result<void>> delete(String id) async {
    final failed = _failed<void>();
    if (failed != null) return failed;
    store.requests.removeWhere((r) => r.id == id);
    return const Result.success(null);
  }
}

class FakeEnvironmentRepository implements EnvironmentRepository {
  FakeEnvironmentRepository(this.store);

  final FakeStore store;

  Result<T>? _failed<T>() =>
      store.failure == null ? null : Result.failure(store.failure!);

  @override
  Future<Result<List<Environment>>> list(String projectId) async =>
      _failed() ?? Result.success([...store.environments]);

  @override
  Future<Result<Environment>> create({
    required String projectId,
    required String name,
  }) async {
    final failed = _failed<Environment>();
    if (failed != null) return failed;
    final created = Environment(
      id: store.nextId('env'),
      projectId: projectId,
      name: name,
    );
    store.environments.add(created);
    return Result.success(created);
  }

  Future<Result<Environment>> _update(
    String id,
    Environment Function(Environment) change,
  ) async {
    final failed = _failed<Environment>();
    if (failed != null) return failed;
    final index = store.environments.indexWhere((e) => e.id == id);
    store.environments[index] = change(store.environments[index]);
    return Result.success(store.environments[index]);
  }

  @override
  Future<Result<Environment>> rename(
    String id,
    String name, {
    int? expectedVersion,
  }) => _update(id, (e) => e.copyWith(name: name));

  @override
  Future<Result<Environment>> setProduction(
    String id,
    bool isProduction, {
    int? expectedVersion,
  }) => _update(id, (e) => e.copyWith(isProduction: isProduction));

  @override
  Future<Result<Environment>> saveVariables(
    String id,
    List<EnvironmentVariable> variables,
  ) => _update(
    id,
    // Round-trip through JSON like the real column, so device-only fields
    // are dropped exactly as they would be in Supabase.
    (e) => e.copyWith(
      variables: [
        for (final v in variables) EnvironmentVariable.fromJson(v.toJson()),
      ],
    ),
  );

  @override
  Future<Result<void>> delete(String id) async {
    final failed = _failed<void>();
    if (failed != null) return failed;
    store.environments.removeWhere((e) => e.id == id);
    return const Result.success(null);
  }
}

/// In-memory [SecretStore] over [FakeStore.secrets].
class FakeSecretStore implements SecretStore {
  FakeSecretStore(this.store);

  final FakeStore store;

  Result<T>? _failed<T>() =>
      store.secretFailure == null ? null : Result.failure(store.secretFailure!);

  @override
  Future<Result<String?>> read(String key) async =>
      _failed() ?? Result.success(store.secrets[key]);

  @override
  Future<Result<void>> write(String key, String value) async {
    final failed = _failed<void>();
    if (failed != null) return failed;
    store.secrets[key] = value;
    return const Result.success(null);
  }

  @override
  Future<Result<void>> delete(String key) async {
    final failed = _failed<void>();
    if (failed != null) return failed;
    store.secrets.remove(key);
    return const Result.success(null);
  }
}

/// In-memory auth backend: GitHub, email and password, and stored guests.
/// The emailed code is always [validCode].
///
/// With [holdBrowser] the GitHub calls wait, like the real browser round trip,
/// until [finishBrowser] or `cancelPendingGitHub` is called.
class FakeAuthRepository implements AuthRepository {
  FakeAuthRepository({this._user = testUser});

  /// Nobody is signed in: the app shows the sign-in screen.
  FakeAuthRepository.signedOut() : _user = null;

  static const validCode = '123456';

  AuthUser? _user;
  final _changes = StreamController<AuthUser?>.broadcast();

  /// When true the GitHub account already has an API Caffeine account, so linking
  /// fails and signing in switches to that account.
  bool githubAccountExists = false;

  /// Make GitHub calls wait for [finishBrowser].
  bool holdBrowser = false;

  Failure? nextFailure;
  final calls = <String>[];
  Completer<void>? _browser;
  Completer<Failure?>? _cancelled;

  /// Failures for single steps, by call name (for example `updatePassword`).
  /// Each is used once.
  final failures = <String, Failure>{};

  /// The account a sign-up or reset is about to open.
  AuthUser? _pendingUser;

  static const githubUser = AuthUser(
    id: 'acct-github',
    isAnonymous: false,
    email: 'rex@test.dev',
    fullName: 'rex',
  );

  void _emit(AuthUser? user) {
    _user = user;
    _changes.add(user);
  }

  /// Simulates the browser returning to the app.
  void finishBrowser() => _browser?.complete();

  Result<T>? _fail<T>() {
    final failure = nextFailure;
    nextFailure = null;
    return failure == null ? null : Result.failure(failure);
  }

  /// Waits for the "browser" when held; returns a failure if cancelled.
  Future<Failure?> _browse() async {
    if (!holdBrowser) return null;
    _browser = Completer<void>();
    _cancelled = Completer<Failure?>();
    final outcome = await Future.any<Failure?>([
      _browser!.future.then((_) => null),
      _cancelled!.future,
    ]);
    _browser = null;
    _cancelled = null;
    return outcome;
  }

  @override
  AuthUser? get currentUser => _user;

  @override
  Future<Result<AuthUser?>> restoreSession() async => Result.success(_user);

  @override
  Stream<AuthUser?> get userChanges => _changes.stream;

  @override
  Stream<Failure> get callbackErrors => const Stream.empty();

  Failure? _step(String call) {
    calls.add(call);
    final failure = failures.remove(call) ?? nextFailure;
    nextFailure = null;
    return failure;
  }

  @override
  Future<Result<void>> signUp({
    required String fullName,
    required String email,
    required String password,
  }) async {
    final failed = _step('signUp');
    if (failed != null) return Result.failure(failed);
    _pendingUser = AuthUser(
      id: 'acct-new',
      isAnonymous: false,
      email: email,
      fullName: fullName,
    );
    return const Result.success(null);
  }

  @override
  Future<Result<void>> upgradeGuest({
    required String fullName,
    required String email,
  }) async {
    final failed = _step('upgradeGuest');
    if (failed != null) return Result.failure(failed);
    _pendingUser = AuthUser(
      id: _user!.id,
      isAnonymous: false,
      email: email,
      fullName: fullName,
    );
    return const Result.success(null);
  }

  @override
  Future<Result<void>> sendPasswordReset(String email) async {
    final failed = _step('sendPasswordReset');
    if (failed != null) return Result.failure(failed);
    _pendingUser = testUser;
    return const Result.success(null);
  }

  @override
  Future<Result<void>> resendEmailCode({
    required String email,
    required EmailCodePurpose purpose,
  }) async {
    final failed = _step('resend ${purpose.name}');
    if (failed != null) return Result.failure(failed);
    _pendingUser ??= testUser;
    return const Result.success(null);
  }

  @override
  Future<Result<AuthUser>> verifyEmailCode({
    required String email,
    required String code,
    required EmailCodePurpose purpose,
  }) async {
    final failed = _step('verify ${purpose.name}');
    if (failed != null) return Result.failure(failed);
    final user = _pendingUser;
    if (code != validCode || user == null) {
      return const Result.failure(
        AuthFailure('That code is wrong or has expired.'),
      );
    }
    _pendingUser = null; // a code works once
    _emit(user);
    return Result.success(user);
  }

  @override
  Future<Result<AuthUser>> signInWithPassword({
    required String email,
    required String password,
  }) async {
    final failed = _step('password');
    if (failed != null) return Result.failure(failed);
    final user = testUser.copyWith(email: email);
    _emit(user);
    return Result.success(user);
  }

  @override
  Future<Result<AuthUser>> updatePassword(String password) async {
    final failed = _step('updatePassword');
    if (failed != null) return Result.failure(failed);
    _emit(_user);
    return Result.success(_user!);
  }

  @override
  Future<Result<AuthUser>> uploadAvatar(AvatarImage image) async {
    final failed = _step('uploadAvatar');
    if (failed != null) return Result.failure(failed);
    final user = _user!.copyWith(avatarUrl: 'https://avatars.test/new.png');
    _emit(user);
    return Result.success(user);
  }

  @override
  Future<Result<AuthUser>> linkGitHub() async {
    calls.add('link');
    final cancelled = await _browse();
    if (cancelled != null) return Result.failure(cancelled);
    final failed = _fail<AuthUser>();
    if (failed != null) return failed;
    if (githubAccountExists) {
      return const Result.failure(GitHubAccountExistsFailure());
    }
    final upgraded = AuthUser(
      id: _user!.id,
      isAnonymous: false,
      email: githubUser.email,
      fullName: githubUser.fullName,
    );
    _emit(upgraded);
    return Result.success(upgraded);
  }

  @override
  Future<Result<AuthUser>> signInWithGitHub() async {
    calls.add('signIn');
    final cancelled = await _browse();
    if (cancelled != null) return Result.failure(cancelled);
    final failed = _fail<AuthUser>();
    if (failed != null) return failed;
    _emit(githubUser);
    return const Result.success(githubUser);
  }

  @override
  void cancelPendingGitHub() {
    calls.add('cancel');
    final pending = _cancelled;
    if (pending != null && !pending.isCompleted) {
      pending.complete(const AuthFailure('GitHub sign-in was cancelled.'));
    }
  }

  @override
  Future<Result<void>> signOut() async {
    calls.add('signOut');
    final failed = _fail<void>();
    if (failed != null) return failed;
    _emit(null);
    return const Result.success(null);
  }
}

/// Keeps settings in memory so tests never touch the device's preferences.
class FakeSettingsRepository implements SettingsRepository {
  FakeSettingsRepository([this.settings = const AppSettings()]);

  AppSettings settings;

  /// When set, saving fails with it.
  Failure? saveFailure;

  @override
  AppSettings load() => settings;

  @override
  Future<Result<void>> save(AppSettings settings) async {
    if (saveFailure != null) return Result.failure(saveFailure!);
    this.settings = settings;
    return const Result.success(null);
  }
}

List<Override> fakeBackend({
  AuthRepository? auth,
  ProjectRepository? projects,
  FakeStore? store,
  SettingsRepository? settings,
}) {
  final data = store ?? FakeStore();
  return [
    // No live channel in unit tests (the real one needs a Supabase client).
    projectRealtimeProvider.overrideWith((ref) async => null),
    organizationRepositoryProvider.overrideWithValue(stubOrganizations()),
    authRepositoryProvider.overrideWithValue(auth ?? stubAuth()),
    projectRepositoryProvider.overrideWithValue(projects ?? stubProjects()),
    collectionRepositoryProvider.overrideWithValue(
      FakeCollectionRepository(data),
    ),
    savedRequestRepositoryProvider.overrideWithValue(
      FakeSavedRequestRepository(data),
    ),
    environmentRepositoryProvider.overrideWithValue(
      FakeEnvironmentRepository(data),
    ),
    secretStoreProvider.overrideWithValue(FakeSecretStore(data)),
    settingsRepositoryProvider.overrideWithValue(
      settings ?? FakeSettingsRepository(),
    ),
  ];
}
