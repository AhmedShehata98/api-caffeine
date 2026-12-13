import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Explains precedence without publishing saved or resolved credentials.
class PipelineInheritedSettings {
  const PipelineInheritedSettings(this.step, this.draft);
  final PipelineStep step;
  final HttpRequestDraft draft;

  Map<String, dynamic>? _override(String kind, String key) =>
      step.overrides.where((item) {
        final target = item['target'];
        if (key.isEmpty || target is! Map || target['kind'] != kind) {
          return false;
        }
        final targetKey = target['key'];
        return kind == 'header' && targetKey is String
            ? targetKey.toLowerCase() == key.toLowerCase()
            : targetKey == key;
      }).lastOrNull;

  String get authSummary {
    final (label, kind, key) = switch (draft.auth) {
      NoAuth() => ('None', '', ''),
      BearerAuth() => ('Bearer', 'header', 'Authorization'),
      BasicAuth() => ('Basic', 'header', 'Authorization'),
      ApiKeyAuth(:final name, :final location) => (
        'API key',
        location == ApiKeyLocation.header ? 'header' : 'query',
        name.trim(),
      ),
    };
    if (key.contains('{{')) return 'Auth: $label · dynamic key';
    final override = _override(kind, key);
    final status = switch (override?['operation']) {
      'remove' => 'suppressed by pipeline',
      'set' => 'replaced by pipeline',
      _ => 'inherited',
    };
    return 'Auth: $label · $status';
  }

  String get contentTypeSource {
    final operation = _override('header', 'content-type')?['operation'];
    if (operation == 'remove') return 'suppressed by pipeline';
    if (operation == 'set') return 'overridden by pipeline';
    final body = step.overrides.where((entry) {
      final target = entry['target'];
      return target is Map && target['kind'] == 'body';
    }).lastOrNull;
    if (body == null && draft.body.type == BodyType.formData) {
      return 'multipart boundary set by transport';
    }
    if (draft.auth case ApiKeyAuth(
      :final name,
      location: ApiKeyLocation.header,
    )) {
      if (name.contains('{{')) return 'depends on environment';
      if (name.toLowerCase() == 'content-type') {
        return 'set by saved authentication';
      }
    }
    final headers = draft.headers.where((header) => header.enabled);
    if (headers.any((header) => header.key.toLowerCase() == 'content-type')) {
      return 'inherited header';
    }
    if (headers.any((header) => header.key.contains('{{'))) {
      return 'depends on environment';
    }
    if (body?['operation'] == 'remove') return 'no body default';
    if (body != null) {
      return draft.body.type == BodyType.json
          ? 'automatic JSON'
          : 'automatic plain text';
    }
    return switch (draft.body.type) {
      BodyType.none => 'no body default',
      BodyType.urlEncoded => 'automatic URL-encoded form',
      BodyType.raw ||
      BodyType.json when draft.body.text.trim().isEmpty => 'no body default',
      BodyType.json => 'automatic JSON',
      BodyType.raw => 'automatic plain text',
      BodyType.formData => 'multipart boundary set by transport',
    };
  }
}
