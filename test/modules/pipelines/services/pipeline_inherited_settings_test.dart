import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_settings.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  PipelineInheritedSettings settings(
    HttpRequestDraft draft, [
    List<Map<String, dynamic>> overrides = const [],
  ]) => PipelineInheritedSettings(
    PipelineStep(id: 's', name: 'Send', requestId: 'r', overrides: overrides),
    draft,
  );

  const json = HttpRequestDraft(
    body: RequestBody(type: BodyType.json, text: '{}'),
  );
  const removeBody = {
    'target': {'kind': 'body'},
    'operation': 'remove',
  };

  test('removing a body drops the automatic default but preserves an explicit header', () {
    expect(settings(json).contentTypeSource, 'automatic JSON');
    expect(settings(json, [removeBody]).contentTypeSource, 'no body default');
    final custom = json.copyWith(
      headers: const [KeyValue(key: 'CONTENT-TYPE', value: 'private')],
    );
    expect(
      settings(custom, [removeBody]).contentTypeSource,
      'inherited header',
    );
    for (final operation in ['set', 'remove']) {
      final summary = settings(custom, [
        {
          'target': {'kind': 'header', 'key': 'CoNTent-Type'},
          'operation': operation,
          if (operation == 'set') 'value': 'private',
        },
      ]);
      expect(
        summary.contentTypeSource,
        operation == 'set'
            ? 'overridden by pipeline'
            : 'suppressed by pipeline',
      );
    }
  });

  test('distinguishes generated, dynamic and disabled settings', () {
    expect(
      settings(
        json.copyWith(
          headers: const [KeyValue(key: 'Content-Type', enabled: false)],
        ),
      ).contentTypeSource,
      'automatic JSON',
    );
    final dynamicKey = settings(
      json.copyWith(
        auth: const RequestAuth.apiKey(name: '{{key}}', value: 'private'),
      ),
    );
    expect(dynamicKey.authSummary, 'Auth: API key · dynamic key');
    expect(dynamicKey.contentTypeSource, 'depends on environment');
    expect(
      settings(
        const HttpRequestDraft(body: RequestBody(type: BodyType.formData)),
      ).contentTypeSource,
      'multipart boundary set by transport',
    );
  });
}
