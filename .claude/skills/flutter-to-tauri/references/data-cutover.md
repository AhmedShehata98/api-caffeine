# User data and cutover

Contents: where Flutter keeps data · carrying it over · identity · updates · checklist

## Where Flutter keeps data

`inventory.py` prints the folders for the project. Verify against the plugin versions in
`pubspec.lock` (their source is in the pub cache) and against a real installed profile.

| Data | Windows | macOS | Linux |
|---|---|---|---|
| App support folder | `%APPDATA%\<CompanyName>\<ProductName>` from `windows/runner/Runner.rc` | `~/Library/Application Support/<bundle id>` | `$XDG_DATA_HOME/<APPLICATION_ID>` (default `~/.local/share`); older builds used the executable name |
| `shared_preferences` | `shared_preferences.json` in that folder | `UserDefaults` of the bundle id | `shared_preferences.json` in that folder |
| `flutter_secure_storage` | `flutter_secure_storage.dat` in that folder: a JSON map encrypted with DPAPI for the current user | Keychain, service `flutter_secure_storage_service` unless configured | libsecret, attribute `account` = `<APPLICATION_ID>.secureStorage` |

Tauri's `app_data_dir()` is `%APPDATA%\<identifier>`, `~/Library/Application Support/<identifier>`
or `$XDG_DATA_HOME/<identifier>`. On Windows that differs from the Flutter path, so data seems to
vanish even when the identifier is unchanged.

Details that bite:

- The legacy `SharedPreferences` API prefixes every key with `flutter.`. The newer
  `SharedPreferencesAsync` doesn't by default. Expect both in an old app.
- `supabase_flutter` keeps the login session, tokens included, in `shared_preferences` under
  `sb-<project ref>-auth-token`, so that file is sensitive. Don't print it or attach it to a report.
- Older `flutter_secure_storage` Windows versions wrote `*.secure` files, with an AES key in
  Credential Manager. The newer plugin still reads those as a fallback, so long-time users may have
  values only there.
- That plugin deletes its `.dat` file when it can't decrypt it. Work on a copy while testing.
- The Flutter macOS template enables the App Sandbox. A sandboxed app's data is under
  `~/Library/Containers/<bundle id>/Data/Library/...`, and another app may trigger a permission
  prompt reading it. Check `macos/Runner/*.entitlements`.
- Keychain access depends on the signing identity and access group. A differently signed app prompts
  or is refused. Check whether the app sets `usesDataProtectionKeychain`.
- A build whose `CompanyName` is still `com.example` stores data there. Read from that old path;
  "correcting" the name in Flutter now would strand the data.

## Choosing how to carry data over

1. **Direct import** (default): on first run, Rust reads the old files. Works for JSON, SQLite and
   DPAPI (`CryptUnprotectData` as the same Windows user, no extra entropy).
2. **Final Flutter release that exports:** for Hive, Isar, or Keychain items you can't read. Users
   must run it first, so ship it well ahead. Never export secrets as plain text; write them to a
   store both apps can open.
3. **Ask again:** fine for a login, or a secret that's cheap to re-enter. Tell users beforehand.

For server sessions, prefer signing in again. With rotating refresh tokens, two apps sharing one
session invalidate each other, which looks like random sign-outs.

The importer must:

- run before anything writes defaults, and record success in a versioned marker written **after**
  the import;
- only read the old data, never move, delete or rewrite it, because that's the rollback;
- be safe to repeat after a crash halfway;
- treat missing, corrupt and locked files as normal: import the rest, tell the user what was
  skipped, and never log values;
- not overwrite values already set in the new app.

Test with a copy of a real, old, messy profile as well as a fresh install. Never point a
half-finished importer at the user's only copy.

## Identity

| Item | Keep the same when | Consequence |
|---|---|---|
| Bundle identifier | The new app replaces the old one | macOS treats it as the same app. Windows and Linux installers go by their own ids |
| Windows installer | - | Tauri's NSIS/MSI won't remove an app installed by Inno, MSIX or a zip. Add an uninstall step or tell users, or they get two entries |
| URL scheme | Links or OAuth redirects exist | The last app registered wins. With both installed, links may open the wrong one; use a beta scheme meanwhile |
| Version | - | Must be higher than the last Flutter release; updaters and stores reject lower ones |
| Signing certificate | Possible | Helps keep SmartScreen reputation and Keychain access |

Side-by-side beta: use a separate identifier, name and scheme, and import a **copy** of the data.

## Updates

Tauri's updater accepts only bundles signed with its own key, and that can't be turned off. An
existing Flutter updater won't understand Tauri artifacts, so the bridge is either a last Flutter
release that downloads the new installer, or a manual download. Back up the private key before the
first public release: without it installed apps can't update again. The user creates and stores it.

## Checklist

- [ ] `parity.py --gate cutover` passes
- [ ] Packaged release build run on every target OS, on a machine without dev tools
- [ ] Upgrade tested: old app with real data, then the new app; settings, secrets and login as planned
- [ ] Import tested twice, with a corrupt file, and with no old data
- [ ] Deep links tested with the app closed and open
- [ ] Update tested from the first Tauri build to a second one
- [ ] No dev URLs, debug tools or secrets in the bundle; CSP set; capabilities reviewed
- [ ] Baseline numbers measured again, same machine, both release builds
- [ ] Staged rollout (internal, beta, everyone) with a stop rule
- [ ] Rollback written down: old installer still hosted, old data untouched, and what happens to data
      created in the new app
- [ ] CI builds, signs and publishes the new app; docs and repo rules updated
- [ ] Flutter code removed only after a stable release and the user's approval, in its own commit
