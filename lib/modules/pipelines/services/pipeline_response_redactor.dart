import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_diagnostic_json.dart';

class PipelineResponsePreview {
  const PipelineResponsePreview(
    this.text, {
    required this.truncated,
    this.containsSensitiveData = false,
  });
  final String text;
  final bool truncated;
  final bool containsSensitiveData;
}

/// Builds session-only previews from known secrets and marked response paths.
class PipelineResponseRedactor {
  const PipelineResponseRedactor();

  /// Returns bounded expectations after applying response secret rules.
  Map<String, String> redactExpectedValues({
    required String body,
    required bool validUtf8,
    required bool sensitive,
    required List<List<Object>> sensitivePaths,
    required Set<String> secretValues,
    required Map<String, List<String>> headers,
    required List<Map<String, dynamic>> assertions,
  }) {
    if (!validUtf8 ||
        sensitive ||
        body.length > 1024 * 1024 ||
        sensitivePaths.any((path) => path.firstOrNull == 'text')) {
      return {};
    }
    final Object? decoded;
    try {
      decoded = jsonDecode(body);
    } on FormatException {
      return {};
    }
    final secrets = <String>{
      ...secretValues.where((value) => value.isNotEmpty),
    };
    _collectHeaderSecrets(headers, sensitivePaths, secrets);
    final bodyPaths = [
      for (final path in sensitivePaths)
        if (path.firstOrNull == 'body') path.sublist(1),
    ];
    _collect(decoded, const [], bodyPaths, secrets);
    final counts = <String, int>{};
    for (final assertion in assertions) {
      if (assertion['id'] case final String id) {
        counts[id] = (counts[id] ?? 0) + 1;
      }
    }
    final result = <String, String>{};
    for (final assertion in assertions.take(100)) {
      final id = assertion['id'];
      final path = assertion['path'];
      if (id is! String ||
          counts[id] != 1 ||
          assertion['enabled'] == false ||
          assertion['source'] != 'body' ||
          assertion['operator'] != 'equals' ||
          !assertion.containsKey('expected') ||
          path is! String ||
          !path.startsWith(r'$')) {
        continue;
      }
      final value = assertion['expected'];
      if (!const PipelineDiagnosticJson().accepts(value)) continue;
      try {
        final reference = const PipelineExpressionParser().parse(
          '{{steps._.response.body${path.substring(1)}}}',
        );
        final marked =
            _marked(reference.path, bodyPaths) ||
            reference.path.whereType<String>().any(_sensitiveKey);
        final sanitized = marked
            ? '[redacted]'
            : _sanitize(value, reference.path, bodyPaths, secrets);
        final encoded = const PipelineDiagnosticJson().encode(sanitized);
        if (encoded != null) result[id] = encoded;
      } on FormatException {
        continue;
      }
    }
    return result;
  }

  PipelineResponsePreview redact({
    required String body,
    required bool validUtf8,
    required bool sensitive,
    required List<List<Object>> sensitivePaths,
    required Set<String> secretValues,
    required int maxBytes,
    Map<String, List<String>> headers = const {},
  }) {
    if (maxBytes < 0) throw ArgumentError.value(maxBytes, 'maxBytes');
    if (sensitive) {
      return _limit('[redacted]', maxBytes, containsSensitiveData: true);
    }
    if (!validUtf8) {
      return _limit('[invalid UTF-8]', maxBytes, containsSensitiveData: true);
    }
    if (sensitivePaths.any((path) => path.firstOrNull == 'text')) {
      return _limit('[redacted]', maxBytes, containsSensitiveData: true);
    }
    final secrets = <String>{
      ...secretValues.where((value) => value.isNotEmpty),
    };
    final detected = <String>{};
    _collectHeaderSecrets(headers, sensitivePaths, detected);
    Object? decoded;
    var json = false;
    try {
      decoded = jsonDecode(body);
      json = true;
    } on FormatException {
      // Raw text is still useful when the response is not JSON.
    }
    final bodyPaths = [
      for (final path in sensitivePaths)
        if (path.firstOrNull == 'body') path.sublist(1),
    ];
    if (!json && bodyPaths.isNotEmpty) {
      return _limit('[redacted]', maxBytes, containsSensitiveData: true);
    }
    if (json) _collect(decoded, const [], bodyPaths, detected);
    secrets.addAll(detected);
    final text = json
        ? jsonEncode(_sanitize(decoded, const [], bodyPaths, secrets))
        : _mask(body, secrets);
    final containsSensitiveData =
        sensitivePaths.isNotEmpty ||
        !json ||
        detected.isNotEmpty ||
        _containsKnownSecrets(body, headers, secretValues) ||
        (json && _jsonContainsKnownSecrets(decoded, secretValues));
    return _limit(text, maxBytes, containsSensitiveData: containsSensitiveData);
  }

  bool _jsonContainsKnownSecrets(Object? value, Set<String> secrets) {
    if (secrets.isEmpty) return false;
    if (value is Map) {
      return value.entries.any(
        (entry) =>
            _jsonContainsKnownSecrets(entry.key, secrets) ||
            _jsonContainsKnownSecrets(entry.value, secrets),
      );
    }
    if (value is List) {
      return value.any((item) => _jsonContainsKnownSecrets(item, secrets));
    }
    if (value == null) return false;
    final text = value.toString();
    return secrets.any(
      (secret) =>
          secret.isNotEmpty &&
          (text.contains(secret) ||
              text.contains(Uri.encodeComponent(secret)) ||
              text.contains(Uri.encodeQueryComponent(secret))),
    );
  }

  bool _containsKnownSecrets(
    String body,
    Map<String, List<String>> headers,
    Set<String> secrets,
  ) {
    for (final secret in secrets) {
      if (secret.isEmpty) continue;
      final variants = {
        secret,
        Uri.encodeComponent(secret),
        Uri.encodeQueryComponent(secret),
      };
      if (variants.any(body.contains)) return true;
      for (final entry in headers.entries) {
        if (variants.any(entry.key.contains) ||
            entry.value.any((value) => variants.any(value.contains))) {
          return true;
        }
      }
    }
    return false;
  }

  void _collectHeaderSecrets(
    Map<String, List<String>> headers,
    List<List<Object>> paths,
    Set<String> secrets,
  ) {
    final marked = [
      for (final path in paths)
        if (path.firstOrNull == 'headers')
          [
            for (var index = 0; index < path.length; index++)
              if (index == 1 && path[index] is String)
                (path[index] as String).toLowerCase()
              else
                path[index],
          ],
    ];
    for (final entry in headers.entries) {
      for (var index = 0; index < entry.value.length; index++) {
        if (_sensitiveKey(entry.key) ||
            _marked(['headers', entry.key.toLowerCase(), index], marked)) {
          _collectValues(entry.value[index], secrets);
        }
      }
    }
  }

  PipelineResponsePreview _limit(
    String text,
    int maxBytes, {
    bool containsSensitiveData = false,
  }) {
    final bytes = utf8.encode(text);
    if (bytes.length <= maxBytes) {
      return PipelineResponsePreview(
        text,
        truncated: false,
        containsSensitiveData: containsSensitiveData,
      );
    }
    var end = maxBytes;
    while (end > 0) {
      try {
        return PipelineResponsePreview(
          utf8.decode(bytes.sublist(0, end)),
          truncated: true,
          containsSensitiveData: containsSensitiveData,
        );
      } on FormatException {
        end--;
      }
    }
    return PipelineResponsePreview(
      '',
      truncated: true,
      containsSensitiveData: containsSensitiveData,
    );
  }

  void _collect(
    Object? value,
    List<Object> path,
    List<List<Object>> marked,
    Set<String> secrets,
  ) {
    if (_marked(path, marked)) {
      _collectValues(value, secrets);
      return;
    }
    if (value is Map) {
      for (final entry in value.entries) {
        if (entry.key is! String) continue;
        final key = entry.key as String;
        if (_sensitiveKey(key)) _collectValues(entry.value, secrets);
        _collect(entry.value, [...path, key], marked, secrets);
      }
    } else if (value is List) {
      for (var index = 0; index < value.length; index++) {
        _collect(value[index], [...path, index], marked, secrets);
      }
    }
  }

  void _collectValues(Object? value, Set<String> secrets) {
    if (value is Map) {
      for (final item in value.values) {
        _collectValues(item, secrets);
      }
    } else if (value is List) {
      for (final item in value) {
        _collectValues(item, secrets);
      }
    } else if (value != null && value.toString().isNotEmpty) {
      secrets.add(value.toString());
    }
  }

  Object? _sanitize(
    Object? value,
    List<Object> path,
    List<List<Object>> marked,
    Set<String> secrets,
  ) {
    if (_marked(path, marked)) return '[redacted]';
    if (value is Map) {
      return {
        for (final entry in value.entries)
          if (entry.key is String)
            _mask(
              entry.key as String,
              secrets,
            ): _sensitiveKey(entry.key as String)
                ? '[redacted]'
                : _sanitize(
                    entry.value,
                    [...path, entry.key as String],
                    marked,
                    secrets,
                  ),
      };
    }
    if (value is List) {
      return [
        for (var index = 0; index < value.length; index++)
          _sanitize(value[index], [...path, index], marked, secrets),
      ];
    }
    if (value is String) return _mask(value, secrets);
    if (value != null && secrets.contains(value.toString())) {
      return '[redacted]';
    }
    return value;
  }

  bool _marked(List<Object> path, List<List<Object>> marked) =>
      marked.any((candidate) {
        if (candidate.length > path.length) return false;
        for (var index = 0; index < candidate.length; index++) {
          if (candidate[index] != path[index]) return false;
        }
        return true;
      });

  bool _sensitiveKey(String key) => const {
    'authorization',
    'proxyauthorization',
    'cookie',
    'setcookie',
    'password',
    'secret',
    'clientsecret',
    'token',
    'accesstoken',
    'refreshtoken',
    'idtoken',
    'apikey',
    'xapikey',
  }.contains(key.toLowerCase().replaceAll(RegExp(r'[-_\s]'), ''));

  String _mask(String text, Set<String> secrets) {
    final values = secrets.toList()
      ..sort((a, b) => b.length.compareTo(a.length));
    for (final secret in values) {
      text = text.replaceAll(secret, '[redacted]');
      text = text.replaceAll(Uri.encodeComponent(secret), '[redacted]');
      text = text.replaceAll(Uri.encodeQueryComponent(secret), '[redacted]');
    }
    return text;
  }
}
