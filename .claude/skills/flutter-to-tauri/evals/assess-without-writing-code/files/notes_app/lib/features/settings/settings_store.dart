import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

class SettingsStore {
  SettingsStore(this._prefs);
  final SharedPreferences _prefs;
  static const _themeKey = 'settings.theme';
  static const _secure = FlutterSecureStorage();

  String? get theme => _prefs.getString(_themeKey);
  Future<void> setTheme(String value) => _prefs.setString(_themeKey, value);
  Future<String?> syncToken() => _secure.read(key: 'sync_token');
}
