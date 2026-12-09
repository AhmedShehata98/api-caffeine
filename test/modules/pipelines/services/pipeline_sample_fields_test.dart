import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sample_fields.dart';

void main() {
  test('extracts paths and types from complete redacted samples', () {
    const preview = PipelineResponsePreview(
      '{"user":{"name":"Ada","token":"[redacted]"},"items":[{"id":7}],"[redacted]":"hidden"}',
      truncated: false,
    );
    final fields = pipelineSampleFields(preview);
    expect(fields.map((field) => field.path), [
      '["user"]',
      '["user"]["name"]',
      '["user"]["token"]',
      '["items"]',
      '["items"][0]',
      '["items"][0]["id"]',
    ]);
    expect(fields.map((field) => field.type), [
      'object',
      'string',
      'masked',
      'array',
      'object',
      'number',
    ]);
  });

  test('does not infer paths from incomplete or unsafe previews', () {
    expect(pipelineSampleFields(null), isEmpty);
    expect(
      pipelineSampleFields(
        const PipelineResponsePreview('{"id":1}', truncated: true),
      ),
      isEmpty,
    );
    expect(
      pipelineSampleFields(
        const PipelineResponsePreview('[redacted]', truncated: false),
      ),
      isEmpty,
    );
    expect(
      pipelineSampleFields(
        PipelineResponsePreview('${'[' * 65}${']' * 65}', truncated: false),
      ),
      isEmpty,
    );
  });
}
