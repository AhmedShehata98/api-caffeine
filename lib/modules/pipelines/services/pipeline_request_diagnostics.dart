import 'dart:convert';

import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_diagnostic_json.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';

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
    final body = _bodyPreview(request, sensitiveInputs, secretValues);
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
      queryNames: _queryNames(request.url, sensitiveInputs, secretValues),
      bodyPreview: body.text,
      bodyOverPreviewLimit: body.overLimit,
      bodyHidden:
          sensitiveInputs &&
          (request.body != null || request.multipartFields != null),
    );
  }

  ({String? text, bool overLimit}) _bodyPreview(
    PreparedRequest request,
    bool sensitive,
    Set<String> secrets,
  ) {
    final body = request.body;
    const unavailable = (text: null, overLimit: false);
    const limited = (text: null, overLimit: true);
    if (sensitive || body == null) return unavailable;
    final contentType = request.headers.entries
        .where((entry) => entry.key.toLowerCase() == 'content-type')
        .firstOrNull
        ?.value
        .split(';')
        .first
        .trim()
        .toLowerCase();
    if (contentType != 'application/json' &&
        !(contentType?.endsWith('+json') ?? false)) {
      return unavailable;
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
          : (text: preview.text, overLimit: false);
    } on FormatException {
      return unavailable;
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

  List<String> _queryNames(Uri url, bool sensitive, Set<String> secrets) {
    if (!url.hasQuery) return const [];
    if (url.query.length > 8192 || sensitive) return const ['[names hidden]'];
    try {
      return _names(url.queryParametersAll.keys, false, secrets);
    } on FormatException {
      return const ['[names hidden]'];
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
