import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Small per-device string values: the last organization and project, and
/// local drafts kept after losing access to a project.
/// The app persists them in `shared_preferences` (see `app/di/`); tests and
/// anything that is not wired get an in-memory store.
abstract interface class LastSelectionStore {
  String? read(String key);

  Future<void> write(String key, String? value);
}

class InMemoryLastSelectionStore implements LastSelectionStore {
  final Map<String, String> _values = {};

  @override
  String? read(String key) => _values[key];

  @override
  Future<void> write(String key, String? value) async {
    if (value == null) {
      _values.remove(key);
    } else {
      _values[key] = value;
    }
  }
}

class PreferencesLastSelectionStore implements LastSelectionStore {
  PreferencesLastSelectionStore(this._prefs);

  final SharedPreferences _prefs;

  @override
  String? read(String key) => _prefs.getString(key);

  @override
  Future<void> write(String key, String? value) async {
    if (value == null) {
      await _prefs.remove(key);
    } else {
      await _prefs.setString(key, value);
    }
  }
}

final lastSelectionStoreProvider = Provider<LastSelectionStore>(
  (ref) => InMemoryLastSelectionStore(),
);
