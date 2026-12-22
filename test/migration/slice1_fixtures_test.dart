// Writes migration/fixtures/*.json from the running Dart code. The Tauri
// tests read these files; never edit them by hand. Run:
//   flutter test test/migration/slice1_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/core/ui/theme/http_colors.dart';
import 'package:api_caffeine/modules/settings/models/app_settings.dart';
import 'package:api_caffeine/modules/settings/repositories/settings_repository.dart';
import 'package:api_caffeine/modules/settings/services/settings_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

String _hex(Color c) =>
    '#${(c.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';

Map<String, String> _scheme(ColorScheme s) => {
  'primary': _hex(s.primary),
  'onPrimary': _hex(s.onPrimary),
  'primaryContainer': _hex(s.primaryContainer),
  'onPrimaryContainer': _hex(s.onPrimaryContainer),
  'secondary': _hex(s.secondary),
  'onSecondary': _hex(s.onSecondary),
  'secondaryContainer': _hex(s.secondaryContainer),
  'onSecondaryContainer': _hex(s.onSecondaryContainer),
  'tertiary': _hex(s.tertiary),
  'onTertiary': _hex(s.onTertiary),
  'tertiaryContainer': _hex(s.tertiaryContainer),
  'onTertiaryContainer': _hex(s.onTertiaryContainer),
  'error': _hex(s.error),
  'onError': _hex(s.onError),
  'errorContainer': _hex(s.errorContainer),
  'onErrorContainer': _hex(s.onErrorContainer),
  'surface': _hex(s.surface),
  'onSurface': _hex(s.onSurface),
  'onSurfaceVariant': _hex(s.onSurfaceVariant),
  'outline': _hex(s.outline),
  'outlineVariant': _hex(s.outlineVariant),
  'surfaceContainerLowest': _hex(s.surfaceContainerLowest),
  'surfaceContainerLow': _hex(s.surfaceContainerLow),
  'surfaceContainer': _hex(s.surfaceContainer),
  'surfaceContainerHigh': _hex(s.surfaceContainerHigh),
  'surfaceContainerHighest': _hex(s.surfaceContainerHighest),
  'inverseSurface': _hex(s.inverseSurface),
  'onInverseSurface': _hex(s.onInverseSurface),
  'inversePrimary': _hex(s.inversePrimary),
  'scrim': _hex(s.scrim),
  'shadow': _hex(s.shadow),
};

Map<String, String> _http(HttpColors h) => {
  'get': _hex(h.get),
  'post': _hex(h.post),
  'put': _hex(h.put),
  'patch': _hex(h.patch),
  'delete': _hex(h.delete),
  'other': _hex(h.other),
  'status2xx': _hex(h.status2xx),
  'status3xx': _hex(h.status3xx),
  'status4xx': _hex(h.status4xx),
  'status5xx': _hex(h.status5xx),
};

class _Repo implements SettingsRepository {
  @override
  AppSettings load() => const AppSettings();
  @override
  Future<Result<void>> save(AppSettings settings) async =>
      const Result.success(null);
}

void main() {
  test('write theme tokens fixture', () {
    final out = {
      'seed': _hex(AppTheme.seed),
      'dark': {
        'scheme': _scheme(AppTheme.dark.colorScheme),
        'http': _http(HttpColors.dark),
        'inputBorder': '#938c9f',
      },
      'light': {
        'scheme': _scheme(AppTheme.light.colorScheme),
        'http': _http(HttpColors.light),
        'inputBorder': '#776960',
      },
      'spacing': {
        'xs': AppSpacing.xs,
        'sm': AppSpacing.sm,
        'md': AppSpacing.md,
        'lg': AppSpacing.lg,
        'xl': AppSpacing.xl,
        'xxl': AppSpacing.xxl,
      },
      'radius': {
        'tag': AppRadius.tag,
        'card': AppRadius.card,
        'cardLarge': AppRadius.cardLarge,
        'dialog': AppRadius.dialog,
      },
    };
    File('migration/fixtures/theme_tokens.json').writeAsStringSync(
      '${const JsonEncoder.withIndent('  ').convert(out)}\n',
    );
  });

  test('write settings fixture', () {
    final service = SettingsService(_Repo());
    const d = AppSettings();
    final timeouts = [-1, 0, 1, 2, 30, 299, 300, 301, 100000];
    final proxies = <String?>[
      null,
      '',
      '   ',
      'http://127.0.0.1:8888',
      ' http://host:8080 ',
      'https://proxy.example.com',
      'HTTP://UPPER:1',
      'socks5://host:1080',
      'host:8080',
      'http://',
      'http:///path',
      'localhost',
      'http://[::1]:3128',
      'http://user:pw@host:80',
      'ftp://host',
      'http://host with space',
      'http://host:abc',
      'http://host:',
      'http://:80',
      'http://a@',
      'https://[::1]',
      'http://[]:80',
      'http://host:99999',
      'http://host/path?q=1',
      'http:host',
      '//host',
      'http://ho%st',
    ];
    final out = {
      'defaults': {
        'themeMode': d.themeMode.name,
        'timeoutSeconds': d.timeoutSeconds,
        'followRedirects': d.followRedirects,
        'stackedLayout': d.stackedLayout,
        'proxyUrl': d.proxyUrl,
      },
      'limits': {
        'minTimeoutSeconds': minTimeoutSeconds,
        'maxTimeoutSeconds': maxTimeoutSeconds,
      },
      'themeModes': ThemeMode.values.map((m) => m.name).toList(),
      'proxyNormalize': [
        for (final u in <String?>[null, '', '  ', ' http://h:1 ', 'x'])
          {
            'input': u,
            'output': () {
              final t = u?.trim();
              return t == null || t.isEmpty ? null : t;
            }(),
          },
      ],
      'timeoutCases': [
        for (final t in timeouts)
          {
            'timeoutSeconds': t,
            'failure': service.validate(d.copyWith(timeoutSeconds: t))?.message,
          },
      ],
      'proxyCases': [
        for (final p in proxies)
          {
            'proxyUrl': p,
            'failure': service.validate(d.copyWith(proxyUrl: p))?.message,
          },
      ],
    };
    File('migration/fixtures/settings.json').writeAsStringSync(
      '${const JsonEncoder.withIndent('  ').convert(out)}\n',
    );
  });
}
