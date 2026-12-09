import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_body_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_input_sensitivity.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

Object? _reverseMaps(Object? value) {
  if (value is List) return value.map(_reverseMaps).toList();
  if (value is Map<String, dynamic>) {
    return {
      for (final entry in value.entries.toList().reversed)
        entry.key: _reverseMaps(entry.value),
    };
  }
  return value;
}

void main() {
  const body = PipelineBodyOverride();
  test('preserves typed references, literal JSON and reserved kind fields', () {
    final override = body
        .json(
          r'{"kind":"template","text":"hello","count":"{{steps.login.response.body.count}}","flag":true,"items":["Hi {{env.NAME}}",null]}',
          interpretBindings: true,
        )
        .valueOrNull!;
    const resolver = PipelineValueResolver(
      environment: {'NAME': 'Ada'},
      responses: {
        'login': {
          'body': {'count': 7},
        },
      },
    );
    expect(resolver.resolve(override['value']).valueOrNull, {
      'kind': 'template',
      'text': 'hello',
      'count': 7,
      'flag': true,
      'items': ['Hi Ada', null],
    });
    final literal = body
        .json(
          r'{"value":"{{env.NAME}}","kind":"reference"}',
          interpretBindings: false,
        )
        .valueOrNull!;
    expect(resolver.resolve(literal['value']).valueOrNull, {
      'value': '{{env.NAME}}',
      'kind': 'reference',
    });
    final editable = body.editable(override, BodyType.json)!;
    final reordered = {...override, 'value': _reverseMaps(override['value'])};
    expect(body.editable(reordered, BodyType.json), isNotNull);
    final roundTrip = body
        .json(editable.text, interpretBindings: editable.interpretBindings)
        .valueOrNull!;
    expect(roundTrip['value'], override['value']);
    final literalEditable = body.editable(literal, BodyType.json)!;
    expect(literalEditable.interpretBindings, isFalse);
    expect(
      body
          .json(literalEditable.text, interpretBindings: false)
          .valueOrNull!['value'],
      literal['value'],
    );
  });

  test(
    'rejects invalid JSON, excessive depth and literal sensitive fields',
    () {
      expect(body.json('{', interpretBindings: true).failureOrNull, isNotNull);
      expect(
        body.json('{"text":"${'[' * 100}"}', interpretBindings: true).isSuccess,
        isTrue,
      );
      expect(
        body
            .json('${'[' * 66}0${']' * 66}', interpretBindings: true)
            .failureOrNull,
        isNotNull,
      );
      expect(
        body
            .json('{"password":"secret"}', interpretBindings: true)
            .failureOrNull,
        isNotNull,
      );
      expect(
        body
            .json(r'{"password":"{{env.PASSWORD}}"}', interpretBindings: false)
            .failureOrNull,
        isNotNull,
      );
      expect(
        body
            .json(r'{"password":"{{env.PASSWORD}}"}', interpretBindings: true)
            .isSuccess,
        isTrue,
      );
      expect(body.raw('hello {{env.NAME}}').isSuccess, isTrue);
      expect(body.raw('hello {{invalid').failureOrNull, isNotNull);
    },
  );

  test('sensitive body keys mark response previews sensitive', () {
    final override = body
        .json(r'{"password":"{{env.PASSWORD}}"}', interpretBindings: true)
        .valueOrNull!;
    final step = PipelineStep(
      id: 's',
      name: 'Step',
      requestId: 'r',
      overrides: [override],
    );
    const resolver = PipelineValueResolver(
      environment: {'PASSWORD': 'value'},
      responses: {},
    );
    expect(
      const PipelineInputSensitivity().containsSecrets(
        step,
        const HttpRequestDraft(),
        resolver,
      ),
      isTrue,
    );
  });

  test('set and reset only affect body overrides', () {
    final pipeline = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(
          id: 's',
          name: 'Step',
          requestId: 'r',
          overrides: [
            {
              'target': {'kind': 'header', 'key': 'X'},
              'operation': 'remove',
            },
            body.suppress(),
          ],
        ),
      ]).toJson(),
    );
    final editor = PipelineStepEditor();
    final changed = editor
        .setBodyOverride(
          pipeline,
          's',
          body.json('{"ok":true}', interpretBindings: true).valueOrNull!,
        )
        .valueOrNull!;
    expect(
      ((changed['steps'] as List).single['overrides'] as List),
      hasLength(2),
    );
    final updated = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 2,
      definition: changed,
    );
    final reset = editor.resetBodyOverride(updated, 's').valueOrNull!;
    expect(
      ((reset['steps'] as List).single['overrides'] as List)
          .single['target']['kind'],
      'header',
    );
  });

  test('preflight rejects body replacement for form requests', () {
    final definition = PipelineDefinition([
      PipelineStep(
        id: 's',
        name: 'Step',
        requestId: 'r',
        overrides: [body.raw('text').valueOrNull!],
      ),
    ]);
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r'},
      environmentKeys: {},
      requestDrafts: const {
        'r': HttpRequestDraft(body: RequestBody(type: BodyType.formData)),
      },
      environmentValues: {},
    );
    expect(
      issues.map((issue) => issue.message),
      contains('Body replacement is not supported for form-encoded requests.'),
    );
  });

  test('preflight detects a saved body type change', () {
    final override = body
        .json('{"ok":true}', interpretBindings: true)
        .valueOrNull!;
    final definition = PipelineDefinition([
      PipelineStep(
        id: 's',
        name: 'Step',
        requestId: 'r',
        overrides: [override],
      ),
    ]);
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r'},
      environmentKeys: {},
      requestDrafts: const {
        'r': HttpRequestDraft(body: RequestBody(type: BodyType.raw)),
      },
      environmentValues: {},
    );
    expect(
      issues.map((issue) => issue.message),
      contains('The saved request body type changed. Review this override.'),
    );
    expect(body.editable(override, BodyType.raw), isNull);
  });
}
