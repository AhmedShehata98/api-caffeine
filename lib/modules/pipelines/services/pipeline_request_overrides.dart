import 'dart:convert';

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Applies pipeline-local changes to an already prepared request.
class PipelineRequestOverrides {
  const PipelineRequestOverrides();

  Result<PreparedRequest> apply({
    required PreparedRequest request,
    required BodyType bodyType,
    required List<Map<String, dynamic>> overrides,
    required PipelineValueResolver resolver,
  }) {
    var url = request.url;
    var body = request.body;
    var multipart = request.multipartFields;
    var bodyChanged = false;
    var contentTypeOverridden = false;
    final headers = Map<String, String>.from(request.headers);
    try {
      final ordered = [
        ...overrides.where(
          (item) =>
              (item['target'] is Map &&
              (item['target'] as Map)['kind'] == 'url'),
        ),
        ...overrides.where(
          (item) =>
              !(item['target'] is Map &&
                  (item['target'] as Map)['kind'] == 'url'),
        ),
      ];
      for (final override in ordered) {
        final target = override['target'];
        final operation = override['operation'];
        if (target is! Map || (operation != 'set' && operation != 'remove')) {
          throw const FormatException();
        }
        Object? value;
        if (operation == 'set') {
          if (!override.containsKey('value')) throw const FormatException();
          final resolved = resolver.resolve(override['value']);
          if (resolved case Err(:final failure)) return Result.failure(failure);
          value = (resolved as Success<Object?>).value;
        }
        final key = target['key'];
        switch (target['kind']) {
          case 'url':
            if (operation != 'set' || value is! String) {
              throw const FormatException();
            }
            final parsed = Uri.tryParse(value.trim());
            if (parsed == null ||
                !{'http', 'https'}.contains(parsed.scheme) ||
                parsed.host.isEmpty) {
              throw const FormatException();
            }
            url = parsed;
          case 'header':
            if (key is! String ||
                !RegExp(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]+$").hasMatch(key)) {
              throw const FormatException();
            }
            headers.removeWhere(
              (name, _) => name.toLowerCase() == key.toLowerCase(),
            );
            if (key.toLowerCase() == 'content-type') {
              contentTypeOverridden = true;
            }
            if (operation == 'set') {
              if (value is! String ||
                  value.contains('\r') ||
                  value.contains('\n')) {
                throw const FormatException();
              }
              headers[key] = value;
            }
          case 'query':
            if (key is! String || key.isEmpty) throw const FormatException();
            final values = operation == 'remove'
                ? <String>[]
                : _queryValues(value);
            url = _setQuery(url, key, values);
          case 'body':
            bodyChanged = true;
            if (operation == 'remove') {
              body = null;
              multipart = null;
            } else if (bodyType == BodyType.json) {
              body = jsonEncode(value);
              multipart = null;
            } else if ((bodyType == BodyType.raw ||
                    bodyType == BodyType.none) &&
                value is String) {
              body = value;
              multipart = null;
            } else {
              throw const FormatException();
            }
          default:
            throw const FormatException();
        }
      }
      if (bodyChanged &&
          body != null &&
          !contentTypeOverridden &&
          !headers.keys.any((key) => key.toLowerCase() == 'content-type')) {
        headers['Content-Type'] = bodyType == BodyType.json
            ? 'application/json'
            : 'text/plain';
      }
      return Result.success(
        request.copyWith(
          url: url,
          headers: headers,
          body: body,
          multipartFields: multipart,
        ),
      );
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Invalid request override.'),
      );
    } on JsonUnsupportedObjectError {
      return const Result.failure(
        ValidationFailure('Invalid JSON body override.'),
      );
    }
  }

  List<String> _queryValues(Object? value) {
    if (value is String) return [value];
    if (value is List && value.every((item) => item is String)) {
      return value.cast<String>();
    }
    throw const FormatException();
  }

  Uri _setQuery(Uri url, String key, List<String> values) {
    final entries = url.hasQuery && url.query.isNotEmpty
        ? url.query.split('&')
        : <String>[];
    final replacements = [
      for (final value in values)
        '${Uri.encodeQueryComponent(key)}=${Uri.encodeQueryComponent(value)}',
    ];
    final result = <String>[];
    var inserted = false;
    for (final entry in entries) {
      final equal = entry.indexOf('=');
      final name = Uri.decodeQueryComponent(
        equal < 0 ? entry : entry.substring(0, equal),
      );
      if (name == key) {
        if (!inserted) result.addAll(replacements);
        inserted = true;
      } else {
        result.add(entry);
      }
    }
    if (!inserted) result.addAll(replacements);
    if (result.isNotEmpty) return url.replace(query: result.join('&'));
    final text = url.toString();
    final question = text.indexOf('?');
    if (question < 0) return url;
    final hash = text.indexOf('#', question);
    return Uri.parse(
      text.substring(0, question) + (hash < 0 ? '' : text.substring(hash)),
    );
  }
}
