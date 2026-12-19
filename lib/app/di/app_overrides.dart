import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:api_caffeine/core/network/network_settings.dart';
import 'package:api_caffeine/core/preferences/last_selection_store.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/pipelines/pipelines.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/settings/settings.dart';

/// App-level wiring between modules and `core`. Modules cannot import each
/// other's internals, so the connections that need two of them live here.
List<Override> moduleWiring() => [
  // The HTTP client follows the user's settings.
  networkSettingsProvider.overrideWith((ref) {
    final settings = ref.watch(settingsProvider);
    return NetworkSettings(
      timeout: Duration(seconds: settings.timeoutSeconds),
      followRedirects: settings.followRedirects,
      proxyUrl: settings.proxyUrl,
    );
  }),
  // The layout toggle (top bar) is a device setting stored by `settings`.
  requestPanesStackedProvider.overrideWith(
    (ref) => ref.watch(settingsProvider.select((s) => s.stackedLayout)),
  ),
  // An accepted invitation opens the project it granted.
  selectProjectProvider.overrideWith(
    (ref) =>
        (projectId) =>
            ref.read(selectedProjectIdProvider.notifier).select(projectId),
  ),
  // Leaving a project closes its request tabs: ask when edits would be lost.
  confirmProjectSwitchProvider.overrideWithValue(confirmDiscardUnsavedTabs),
  confirmAccountChangeProvider.overrideWithValue(confirmLeavingPipelines),
  // Signing in to another account discards the guest's work: `auth` asks
  // whether there is any.
  guestHasDataProvider.overrideWith((ref) async {
    final lists = await Future.wait<List<Object>>([
      ref.watch(collectionsProvider.future),
      ref.watch(environmentsProvider.future),
      ref.watch(pipelinesProvider.future),
    ]);
    return lists.any((list) => list.isNotEmpty);
  }),
];

/// [moduleWiring] plus the device preferences loaded in `main()`.
List<Override> appOverrides(SharedPreferences preferences) => [
  sharedPreferencesProvider.overrideWithValue(preferences),
  lastSelectionStoreProvider.overrideWithValue(
    PreferencesLastSelectionStore(preferences),
  ),
  ...moduleWiring(),
];
