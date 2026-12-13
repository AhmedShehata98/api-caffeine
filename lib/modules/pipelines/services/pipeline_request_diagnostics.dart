import 'dart:convert';

import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_diagnostic_json.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';

enum PipelineBodyFormat {
  json('JSON'),
  form('URL-encoded form'),
  multipart('Multipart form'),
  text('Plain text'),
  other('Other or unspecified');

  const PipelineBodyFormat(this.label);
  final String label;
}

/// Session-only, bounded request diagnostics.
class PipelineRequestDiagnostics {
  const PipelineRequestDiagnostics({
    required this.method,
    required this.destination,
    required this.headerCount,
    required this.hasBody,
    this.headerNames = const [],
    this.queryNames = const [],
    this.bodyPreview,
    this.bodyFormat,
    this.invalidJson = false,
    this.repeatedQueryTotal,
    this.bodyHidden = false,
    this.bodyOverPreviewLimit = false,
  });

  final String method;
  final String destination;
  final int headerCount;
  final bool hasBody;
  final List<String> headerNames;
  final List<String> queryNames;
  final String? bodyPreview;
  final PipelineBodyFormat? bodyFormat;
  final bool invalidJson;
  final int? repeatedQueryTotal;
  final bool bodyHidden;
  final bool bodyOverPreviewLimit;
}

class PipelineRequestDiagnosticsBuilder {
  const PipelineRequestDiagnosticsBuilder();

  PipelineRequestDiagnostics build({
    required PreparedRequest request,
    required bool sensitiveInputs,
    required Set<String> secretValues,
  }) {
    final method = request.method.toUpperCase();
    final format = sensitiveInputs ? null : _bodyFormat(request);
    final body = _bodyPreview(request.body, format, secretValues);
    final query = _queryDetails(request.url, sensitiveInputs, secretValues);
    return PipelineRequestDiagnostics(
      method:
          const {
            'GET',
            'POST',
            'PUT',
            'PATCH',
            'DELETE',
            'HEAD',
            'OPTIONS',
          }.contains(method)
          ? method
          : 'HTTP',
      destination: protectedDestination(
        request.url,
        sensitiveInputs,
        secretValues,
      ),
      headerCount: request.headers.length,
      hasBody: request.body != null || request.multipartFields != null,
      headerNames: _names(request.headers.keys, sensitiveInputs, secretValues),
      queryNames: query.names,
      repeatedQueryTotal: query.count,
      bodyFormat: format,
      invalidJson: body.invalid,
      bodyPreview: body.text,
      bodyOverPreviewLimit: body.overLimit,
      bodyHidden:
          sensitiveInputs &&
          (request.body != null || request.multipartFields != null),
    );
  }

  PipelineBodyFormat? _bodyFormat(PreparedRequest request) {
    if (request.multipartFields != null) return PipelineBodyFormat.multipart;
    if (request.body == null) return null;
    final contentType = request.headers.entries
        .where((entry) => entry.key.toLowerCase() == 'content-type')
        .firstOrNull
        ?.value
        .split(';')
        .first
        .trim()
        .toLowerCase();
    return switch (contentType) {
      'application/json' => PipelineBodyFormat.json,
      'application/x-www-form-urlencoded' => PipelineBodyFormat.form,
      'multipart/form-data' => PipelineBodyFormat.multipart,
      'text/plain' => PipelineBodyFormat.text,
      final String type when type.endsWith('+json') => PipelineBodyFormat.json,
      _ => PipelineBodyFormat.other,
    };
  }

  ({String? text, bool overLimit, bool invalid}) _bodyPreview(
    String? body,
    PipelineBodyFormat? format,
    Set<String> secrets,
  ) {
    const limited = (text: null, overLimit: true, invalid: false);
    if (format != PipelineBodyFormat.json || body == null) {
      return (text: null, overLimit: false, invalid: false);
    }
    if (body.length > 8192 || !_boundedDepth(body)) return limited;
    try {
      final decoded = jsonDecode(body);
      if (!const PipelineDiagnosticJson().accepts(decoded)) return limited;
      final preview = const PipelineResponseRedactor().redact(
        body: body,
        validUtf8: true,
        sensitive: false,
        sensitivePaths: const [],
        secretValues: secrets,
        maxBytes: 4096,
      );
      return preview.truncated
          ? limited
          : (text: preview.text, overLimit: false, invalid: false);
    } on FormatException {
      return (text: null, overLimit: false, invalid: true);
    }
  }

  bool _boundedDepth(String body) {
    var depth = 0;
    var quoted = false;
    var escaped = false;
    for (final code in body.codeUnits) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (quoted && code == 92) {
        escaped = true;
        continue;
      }
      if (code == 34) {
        quoted = !quoted;
        continue;
      }
      if (quoted) continue;
      if (code == 91 || code == 123) {
        if (++depth > 8) return false;
      } else if (code == 93 || code == 125) {
        depth--;
      }
    }
    return true;
  }

  List<String> _names(
    Iterable<String> names,
    bool sensitive,
    Set<String> secrets,
  ) {
    final values = names.take(33).toList();
    if (values.isEmpty) return const [];
    if (sensitive) return const ['[names hidden]'];
    final result = <String>[];
    for (final name in values.take(32)) {
      final lower = name.toLowerCase();
      final hidden =
          name.length > 80 ||
          !RegExp(r'^[\x21-\x7e]+$').hasMatch(name) ||
          _containsSecret(lower, secrets);
      result.add(hidden ? '[name hidden]' : name);
    }
    if (values.length > 32) result.add('[more omitted]');
    return List.unmodifiable(result);
  }

  ({List<String> names, int? count}) _queryDetails(
    Uri url,
    bool sensitive,
    Set<String> secrets,
  ) {
    if (!url.hasQuery) return (names: const <String>[], count: null);
    const hidden = (names: ['[names hidden]'], count: null);
    if (sensitive || url.query.length > 8192) return hidden;
    try {
      final parameters = url.queryParametersAll;
      final count = parameters.values.fold<int>(
        0,
        (total, values) => total + values.length,
      );
      return (
        names: _names(parameters.keys, false, secrets),
        count: count > parameters.length ? count : null,
      );
    } on FormatException {
      return hidden;
    }
  }

  String protectedDestination(
    Uri url,
    bool sensitiveInputs,
    Set<String> secrets,
  ) {
    if (sensitiveInputs ||
        !{'http', 'https'}.contains(url.scheme) ||
        url.host.isEmpty ||
        url.host.length > 253 ||
        _containsSecret(url.host.toLowerCase(), secrets)) {
      return '[destination hidden]';
    }
    final host = url.host.contains(':') ? '[${url.host}]' : url.host;
    final origin = '${url.scheme}://$host${url.hasPort ? ':${url.port}' : ''}';
    final path = url.path.isEmpty || url.path == '/' ? '' : '/[path hidden]';
    final query = url.hasQuery ? '?[query hidden]' : '';
    return '$origin$path$query';
  }

  /// Protects a saved URL without resolving environment or response values.
  String savedDestination(String source) {
    if (source.contains('{{') || source.contains('}}')) {
      return '[destination hidden]';
    }
    try {
      final url = Uri.tryParse(source);
      return url == null
          ? '[destination hidden]'
          : protectedDestination(url, false, const {});
    } on FormatException {
      return '[destination hidden]';
    }
  }

  bool _containsSecret(String text, Set<String> secrets) => secrets.any(
    (secret) =>
        secret.isNotEmpty &&
        [
          secret,
          Uri.encodeComponent(secret),
          Uri.encodeQueryComponent(secret),
        ].any((variant) => text.contains(variant.toLowerCase())),
  );
}
