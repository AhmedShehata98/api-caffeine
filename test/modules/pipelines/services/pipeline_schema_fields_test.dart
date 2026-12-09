import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_schema_fields.dart';

void main() {
  test('lists only schema-defined paths, including array items', () {
    final fields = pipelineSchemaFields('''
      {"properties":{"user":{"type":"object","properties":{
        "full name":{"type":"string"}}},"items":{"type":"array",
        "items":{"properties":{"id":{"type":"integer"}}}}}}
    ''');
    expect(fields.map((field) => field.path), [
      '["user"]',
      '["user"]["full name"]',
      '["items"]',
      '["items"][0]["id"]',
    ]);
    expect(fields.map((field) => field.type), [
      'object',
      'string',
      'array',
      'integer',
    ]);
  });

  test('ignores invalid or excessive schemas', () {
    expect(pipelineSchemaFields('{'), isEmpty);
    expect(pipelineSchemaFields(' ' * 65537), isEmpty);
    expect(pipelineSchemaFields('${'[' * 65}${']' * 65}'), isEmpty);
    expect(
      pipelineSchemaFields('{"properties":{"":{"type":"string"}}}'),
      isEmpty,
    );
  });
}
