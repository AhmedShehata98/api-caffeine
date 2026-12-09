import 'dart:convert';

import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_query_override.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Conservatively identifies requests containing secret-bearing inputs.
class PipelineInputSensitivity {
  const PipelineInputSensitivity();

  bool containsSecrets(
    PipelineStep step,
    HttpRequestDraft draft,
    PipelineValueResolver resolver,
  ) {
    for (final override in step.overrides) {
      if (override['operation'] != 'set') continue;
      final value = resolver.resolveTracked(override['value']).valueOrNull;
      if (value?.sensitive == true) return true;
      final target = override['target'];
      if (target is Map &&
          target['kind'] == 'body' &&
          draft.body.type != BodyType.json &&
          value?.value is String &&
          (value!.value as String).isNotEmpty) {
        return true;
      }
      if (target is Map &&
          target['kind'] == 'body' &&
          (_containsSensitiveFields(override['value']) ||
              _containsSensitiveFields(value?.value))) {
        return true;
      }
      if (target is Map &&
          target['kind'] == 'url' &&
          value?.value is String &&
          _hasSensitiveQuery(value!.value as String)) {
        return true;
      }
      if (target is Map &&
          target['kind'] == 'header' &&
          target['key'] is String &&
          _sensitiveHeaders.contains((target['key'] as String).toLowerCase())) {
        return true;
      }
      if (target is Map &&
          target['kind'] == 'query' &&
          target['key'] is String &&
          isSensitivePipelineQuery(target['key'] as String)) {
        return true;
      }
    }
    if (draft.auth is! NoAuth) return true;
    if (_hasSensitiveQuery(draft.url)) return true;
    final inputs = <String>[draft.url];
    for (final header in draft.headers.where((item) => item.enabled)) {
      if (_sensitiveHeaders.contains(header.key.toLowerCase())) return true;
      inputs.addAll([header.key, header.value]);
    }
    final overridesBody = step.overrides.any((item) {
      final target = item['target'];
      return target is Map && target['kind'] == 'body';
    });
    if (!overridesBody) {
      final body = draft.body;
      if (body.type == BodyType.raw && body.text.isNotEmpty) return true;
      if (body.type == BodyType.json &&
          _sensitiveJson(body.text, VariableResolver(resolver.environment))) {
        return true;
      }
      inputs.add(body.text);
      for (final field in body.fields.where((item) => item.enabled)) {
        final key = VariableResolver(resolver.environment).resolve(field.key);
        if (key.unresolved.isNotEmpty || isSensitivePipelineQuery(key.text)) {
          return true;
        }
        inputs.addAll([field.key, field.value]);
      }
    }
    return inputs.any(
      (text) =>
          VariableResolver.namesIn(text)
              .any(resolver.secretEnvironmentKeys.contains),
    );
  }

  bool _sensitiveJson(String text, VariableResolver resolver) {
    if (text.length > 65536) return true;
    final resolved = resolver.resolve(text);
    if (resolved.unresolved.isNotEmpty || resolved.text.length > 65536) {
      return true;
    }
    var depth = 0;
    var inString = false;
    var escaped = false;
    for (final char in resolved.text.codeUnits) {
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char == 92) {
          escaped = true;
        } else if (char == 34) {
          inString = false;
        }
      } else if (char == 34) {
        inString = true;
      } else if (char == 123 || char == 91) {
        if (++depth > 64) return true;
      } else if (char == 125 || char == 93) {
        depth--;
      }
    }
    try {
      return _containsSensitiveFields(jsonDecode(resolved.text));
    } on FormatException {
      return true;
    }
  }

  bool _containsSensitiveFields(Object? value) {
    final pending = <Object?>[value];
    var visited = 0;
    while (pending.isNotEmpty) {
      if (++visited > 10000) return true;
      final node = pending.removeLast();
      if (node is Map) {
        for (final entry in node.entries) {
          if (entry.key is String &&
              isSensitivePipelineQuery(entry.key as String)) {
            return true;
          }
          pending.add(entry.value);
        }
      } else if (node is List) {
        pending.addAll(node);
      }
    }
    return false;
  }

  bool _hasSensitiveQuery(String url) {
    try {
      final uri = Uri.tryParse(url);
      return uri != null &&
          uri.queryParametersAll.keys.any(isSensitivePipelineQuery);
    } on FormatException {
      return false;
    }
  }

  static const _sensitiveHeaders = {
    'authorization',
    'proxy-authorization',
    'cookie',
    'set-cookie',
    'x-api-key',
  };
}
