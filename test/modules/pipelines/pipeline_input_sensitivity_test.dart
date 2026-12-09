import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_input_sensitivity.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  const resolver = PipelineValueResolver(environment: {}, responses: {});
  final step = PipelineStep(id: 'one', name: 'One', requestId: 'r');
  bool sensitive(RequestBody body, [PipelineStep? effectiveStep]) =>
      const PipelineInputSensitivity().containsSecrets(
        effectiveStep ?? step,
        HttpRequestDraft(body: body),
        resolver,
      );

  test('recognizes nested sensitive keys in saved JSON', () {
    expect(
      sensitive(
        const RequestBody(
          type: BodyType.json,
          text: '{"auth":{"password":"private"}}',
        ),
      ),
      isTrue,
    );
    expect(
      sensitive(const RequestBody(type: BodyType.json, text: '{"name":"Ada"}')),
      isFalse,
    );
  });

  test('treats uninspectable and raw bodies conservatively', () {
    expect(
      sensitive(const RequestBody(type: BodyType.json, text: '{')),
      isTrue,
    );
    expect(
      sensitive(RequestBody(type: BodyType.json, text: ' ' * 65537)),
      isTrue,
    );
    expect(
      sensitive(const RequestBody(type: BodyType.raw, text: 'private')),
      isTrue,
    );
  });

  test('recognizes enabled sensitive form fields', () {
    expect(
      sensitive(
        const RequestBody(
          type: BodyType.urlEncoded,
          fields: [KeyValue(key: 'password', value: 'private')],
        ),
      ),
      isTrue,
    );
    expect(
      sensitive(
        const RequestBody(
          type: BodyType.formData,
          fields: [KeyValue(key: 'password', value: 'private', enabled: false)],
        ),
      ),
      isFalse,
    );
  });

  test('ignores an inherited body replaced by an override', () {
    final replaced = PipelineStep(
      id: 'one',
      name: 'One',
      requestId: 'r',
      overrides: const [
        {
          'target': {'kind': 'body'},
          'operation': 'set',
          'value': {'name': 'Ada'},
        },
      ],
    );
    expect(
      sensitive(
        const RequestBody(type: BodyType.json, text: '{"password":"private"}'),
        replaced,
      ),
      isFalse,
    );
  });
}
