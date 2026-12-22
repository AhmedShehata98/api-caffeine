// Writes migration/fixtures/pipeline_7a.json from the running Dart code. Run:
//   flutter test test/migration/slice7a_pipeline_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_reference_resolver.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sensitive_paths.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:flutter_test/flutter_test.dart';

Object refJson(PipelineReference r) => r.environmentKey != null
    ? {'env': r.environmentKey}
    : {'stepId': r.stepId, 'field': r.responseField, 'path': r.path};

Map<String, Object?> tryRef(Object? Function() body) {
  try {
    return {'ok': body()};
  } on FormatException {
    return {'error': true};
  }
}

// Responses shared by the resolver cases.
Map<String, Map<String, Object?>> responses() => {
  's1': {
    'status': 200,
    'headers': {
      'Content-Type': 'application/json',
      'Set-Cookie': 'a=b',
      'X-Trace': 't-1',
    },
    'body': {
      'token': 'abc',
      'items': [
        {'id': 1},
        {'id': 2.5},
      ],
      'n': null,
      'nested': {
        'a': {'b': true},
      },
      'weird key': 'w',
      '\u00fcn\u00ef': 'u',
    },
    'text': 'raw text',
  },
  's2': {
    'status': 404,
    'headers': {'X-Id': '7', 'Accept': 'x'},
    'body': [1, 2, 3],
    'text': 'x',
  },
  's3': {
    'status': 204,
    'headers': <String, Object?>{},
    'body': null,
    'text': '',
  },
};

const environment = {
  'A': '1',
  'baseUrl': 'http://x',
  'secret': 'shh',
  'with space': 'v',
  'a.b': 'dotted',
};

Map<String, Object?> contextJson(
  Set<String> secrets,
  Map<String, List<List<Object>>> paths,
) => {
  'secretKeys': secrets.toList(),
  'sensitivePaths': paths,
};

void main() {
  test('write pipeline 7a fixtures', () {
    final out = <String, Object?>{};

    // ---- expressions ----
    final expressions = <String>[
      '{{env.A}}',
      '  {{ env.A }}  ',
      '{{env["with space"]}}',
      '{{env}}',
      '{{env.a.b}}',
      '{{env[0]}}',
      '{{steps["s1"].response.status}}',
      '{{steps["s1"].response.status.x}}',
      '{{steps["s1"].response.text}}',
      '{{steps["s1"].response.text[0]}}',
      '{{steps["s1"].response.body}}',
      '{{steps["s1"].response.body.token}}',
      '{{steps["s1"].response.body.items[1].id}}',
      '{{steps["s1"].response.body["weird key"]}}',
      '{{steps["s1"].response.body["a\\"b"]}}',
      r'{{steps["s1"].response.body["a\u0041"]}}',
      '{{steps["s1"].response.body["\u00fcn\u00ef"]}}',
      '{{steps["s1"].response.headers["X-Trace"]}}',
      '{{steps["s1"].response.headers.X-Trace}}',
      '{{steps["s1"].response.headers.x-trace[0]}}',
      '{{steps.s1.response.body}}',
      '{{steps[1].response.body}}',
      '{{steps["s1"].request.body}}',
      '{{steps["s1"].response}}',
      '{{steps["s1"].response.headers.}}',
      '{{steps["s1"].response.body[]}}',
      '{{steps["s1"].response.body[-1]}}',
      '{{steps["s1"].response.body[007]}}',
      '{{steps["s1"].response.body[99999999999999999999]}}',
      '{{steps["s1"].response.body[9223372036854775807]}}',
      '{{steps["s1"].response.body[9223372036854775808]}}',
      '{{steps["s1"].response.body["x"}}',
      '{{steps["s1"].response.body["x]}}',
      '{{steps["s1"].response.body[1}}',
      '{{steps["s1"].response.body.__proto__}}',
      '{{steps["s1"].response.body["constructor"]}}',
      '{{steps["s1"].response.body.prototype}}',
      '{{steps["__proto__"].response.body}}',
      '{{steps[""].response.body}}',
      '{{steps["s1"].response.body[""]}}',
      '{{steps["s1"].response.body.a b}}',
      '{{steps["s1"].response.body.a;b}}',
      '{{steps["s1"].response.body["a"]x}}',
      '{{ }}',
      '{{}}',
      '{{',
      '}}',
      '{{}',
      '{}}',
      'env.A',
      '{{env.A}} ',
      ' {{env.A}}x',
      '{{env.A}}}',
      '{{{env.A}}}',
      '{{env.A}}{{env.B}}',
      '{{env.\u00fcn\u00ef}}',
      '{{steps["s1"].response.body["\u00e9"]}}',
      '{{steps["s1"].response.body["\\"]}}',
      '{{steps["s1"].response.body["tab\tin key"]}}',
      '{{steps["s1"].response.body["nl\\nkey"]}}',
      '{{\u00a0env.A\u00a0}}',
      '\u0085{{env.A}}\u0085',
      '\ufeff{{env.A}}',
      '{{steps["a"].response.headers["B"]["C"]}}',
      '{{steps["a"].response.body[0][1]["k"].z}}',
    ];
    out['expressions'] = [
      for (final e in expressions)
        {
          'input': e,
          ...tryRef(() => refJson(const PipelineExpressionParser().parse(e))),
        },
    ];

    // ---- reference objects ----
    final refObjects = <Map<String, dynamic>>[
      {
        'kind': 'reference',
        'source': 'env',
        'path': ['A'],
      },
      {'kind': 'reference', 'source': 'env', 'path': []},
      {
        'kind': 'reference',
        'source': 'env',
        'path': ['A', 'b'],
      },
      {
        'kind': 'reference',
        'source': 'env',
        'path': [0],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', 'token'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', 'items', 1, 'id'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['status'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['status', 'x'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': [],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', -1],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', 1.5],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', true],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', 'a"b'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's"1',
        'path': ['body'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 7,
        'path': ['body'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'path': ['body'],
      },
      {
        'kind': 'reference',
        'source': 'other',
        'path': ['body'],
      },
      {'kind': 'reference', 'source': 'env', 'path': 'A'},
      {'kind': 'reference', 'path': []},
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', '__proto__'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', ''],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['headers', 'X-Trace'],
      },
    ];
    out['referenceObjects'] = [
      for (final r in refObjects)
        {
          'input': r,
          ...tryRef(() => refJson(const PipelineBindingExtractor().parseReference(r))),
        },
    ];

    // ---- templates ----
    final templates = <String>[
      '',
      'plain',
      '{{A}}',
      'x {{A}} y',
      '{{A}}{{A}}',
      '{{ A }}',
      '{{env.A}}',
      '{{ env.A }}',
      '{{env["with space"]}}',
      '{{with space}}',
      '{{a.b}}',
      '{{steps["s1"].response.status}} ok',
      '\u00e9{{A}}\u00fc{{env.A}}\u00df',
      '{{steps["s1"].response.body["a}}b"]}}',
      '{{steps["s1"].response.body["a\\"}}b"]}}',
      '{{unclosed',
      '{{unclosed}',
      '{{}}',
      '{{ }}',
      '{{{A}}}',
      '{{A}}}',
      '{{A}}}}',
      '{{a{b}}',
      'a }} b',
      '{{steps["s1"].response.body[}}',
      '{{steps.s1.response.body}}',
      '{{env.}}',
      '{{env}}',
      '{{steps}}',
      '{{\u00a0A\u00a0}}',
      '{{\u00fcn\u00ef}}',
      '{{\ufeffA}}',
      '{{A\u0085B}}',
      '{{"quoted"}}',
      '{{a"b}}',
      '{{a\\b}}',
    ];
    out['templates'] = [
      for (final t in templates)
        {
          'input': t,
          ...tryRef(
            () => [
              for (final b in const PipelineBindingExtractor().parseTemplate(t))
                {
                  'text': t.substring(b.start, b.end),
                  'ref': refJson(b.reference),
                },
            ],
          ),
        },
    ];

    // ---- extractor over overrides ----
    final overrideSets = <List<Map<String, dynamic>>>[
      [],
      [
        {
          'operation': 'set',
          'value': {'kind': 'literal', 'value': '{{A}}'},
        },
      ],
      [
        {
          'operation': 'set',
          'value': {'kind': 'template', 'text': 'a {{A}} {{env.B}}'},
        },
      ],
      [
        {'operation': 'remove'},
      ],
      [
        {'operation': 'set'},
      ],
      [
        {
          'operation': 'set',
          'value': {'kind': 'template', 'text': 5},
        },
      ],
      [
        {
          'operation': 'set',
          'value': {
            'kind': 'reference',
            'source': 'step',
            'stepId': 's1',
            'path': ['body'],
          },
        },
      ],
      [
        {
          'operation': 'set',
          'value': {
            'a': [
              {'kind': 'template', 'text': '{{A}}'},
              {'kind': 'literal', 'value': 1},
              7,
            ],
            'b': {
              'kind': 'reference',
              'source': 'env',
              'path': ['B'],
            },
          },
        },
      ],
      [
        {'operation': 'set', 'value': 'plain {{A}} text'},
      ],
      [
        {
          'operation': 'set',
          'value': {'kind': 'template', 'text': '{{bad bad}}'},
        },
      ],
    ];
    out['extract'] = [
      for (final set in overrideSets)
        {
          'input': set,
          ...tryRef(
            () => [
              for (final r in const PipelineBindingExtractor().extract(set))
                refJson(r),
            ],
          ),
        },
    ];

    // ---- reference resolver ----
    final resolveCases = <String>[
      '{{env.A}}',
      '{{env.Z}}',
      '{{steps["s1"].response.status}}',
      '{{steps["s1"].response.text}}',
      '{{steps["s1"].response.body}}',
      '{{steps["s1"].response.body.token}}',
      '{{steps["s1"].response.body.items[1].id}}',
      '{{steps["s1"].response.body.items[2]}}',
      '{{steps["s1"].response.body.n}}',
      '{{steps["s1"].response.body.nested.a.b}}',
      '{{steps["s1"].response.body.nested.a.c}}',
      '{{steps["s1"].response.body["weird key"]}}',
      '{{steps["s1"].response.body["\u00fcn\u00ef"]}}',
      '{{steps["s1"].response.headers["content-type"]}}',
      '{{steps["s1"].response.headers.CONTENT-TYPE}}',
      '{{steps["s1"].response.headers["x-trace"]}}',
      '{{steps["s1"].response.headers["x-none"]}}',
      '{{steps["s1"].response.headers}}',
      '{{steps["s2"].response.body[0]}}',
      '{{steps["s2"].response.body[3]}}',
      '{{steps["s2"].response.body.x}}',
      '{{steps["s2"].response.headers.x-id}}',
      '{{steps["s3"].response.body}}',
      '{{steps["s3"].response.body.x}}',
      '{{steps["s3"].response.headers.a}}',
      '{{steps["s4"].response.body}}',
    ];
    final resolver = const PipelineReferenceResolver();
    out['resolveReferences'] = [
      for (final e in resolveCases)
        () {
          final ref = const PipelineExpressionParser().parse(e);
          final r = resolver.resolve(
            ref,
            environment: environment,
            responses: responses(),
          );
          return {'input': e, 'found': r.found, 'value': r.value};
        }(),
    ];

    // ---- value resolver ----
    final values = <Object?>[
      null,
      1,
      1.5,
      'text {{A}}',
      true,
      [],
      [1, 'a'],
      {},
      {'kind': 'literal', 'value': 5},
      {'kind': 'literal', 'value': null},
      {'kind': 'literal'},
      {
        'kind': 'literal',
        'value': {'kind': 'reference'},
      },
      {
        'kind': 'reference',
        'source': 'env',
        'path': ['A'],
      },
      {
        'kind': 'reference',
        'source': 'env',
        'path': ['secret'],
      },
      {
        'kind': 'reference',
        'source': 'env',
        'path': ['missing'],
      },
      {'kind': 'reference', 'source': 'env', 'path': 'bad'},
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', 'token'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['body', 'items', 1, 'id'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['status'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['text'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['headers'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['headers', 'x-trace'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's1',
        'path': ['headers', 'set-cookie'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's2',
        'path': ['headers', 'x-id'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's2',
        'path': ['headers', 'accept'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's2',
        'path': ['body', 0],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's2',
        'path': ['text'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's2',
        'path': ['status'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's3',
        'path': ['body'],
      },
      {
        'kind': 'reference',
        'source': 'step',
        'stepId': 's9',
        'path': ['body'],
      },
      {'kind': 'template', 'text': 'Bearer {{env.A}}'},
      {'kind': 'template', 'text': '{{secret}}!'},
      {'kind': 'template', 'text': '{{A}}-{{A}}'},
      {'kind': 'template', 'text': ''},
      {'kind': 'template', 'text': 'none'},
      {'kind': 'template', 'text': 5},
      {'kind': 'template'},
      {'kind': 'template', 'text': '{{missing}}'},
      {'kind': 'template', 'text': '{{unclosed'},
      {
        'kind': 'template',
        'text': '{{steps["s1"].response.body.token}} {{steps["s1"].response.status}}',
      },
      {
        'kind': 'template',
        'text': 'n={{steps["s1"].response.body.n}} f={{steps["s1"].response.body.items[1].id}} b={{steps["s1"].response.body.nested.a.b}}',
      },
      {'kind': 'template', 'text': '{{steps["s1"].response.body}}'},
      {'kind': 'template', 'text': '{{steps["s1"].response.headers}}'},
      {'kind': 'template', 'text': '\u00e9 {{A}} \u00fc {{steps["s2"].response.text}}'},
      {'kind': 'template', 'text': '{{steps["s2"].response.headers.X-ID}}'},
      {'kind': 'unknown', 'x': 1},
      {
        'a': {'kind': 'template', 'text': '{{A}}'},
        'b': [
          {
            'kind': 'reference',
            'source': 'env',
            'path': ['secret'],
          },
          3,
        ],
      },
      {
        'a': {'kind': 'literal'},
        'b': {'kind': 'reference', 'source': 'x'},
      },
      {
        'a': {'kind': 'reference', 'source': 'x'},
        'b': {'kind': 'reference', 'source': 'env', 'path': ['missing']},
      },
      {
        'a': {
          'kind': 'reference',
          'source': 'env',
          'path': ['missing'],
        },
        'b': {'kind': 'literal'},
      },
      [
        {
          'kind': 'reference',
          'source': 'env',
          'path': ['A'],
        },
        {'kind': 'literal'},
      ],
      {'kind': 5, 'v': 1},
    ];
    final contexts = <Map<String, Object?>>[
      contextJson({}, {}),
      contextJson({
        'secret',
      }, {
        's1': [
          ['body', 'token'],
        ],
      }),
      contextJson({}, {
        's2': [
          ['headers', 'X-Id'],
        ],
        's1': [
          ['text'],
        ],
      }),
      contextJson({}, {
        's1': [
          ['body', 'items', 0],
          ['headers', 'Set-Cookie'],
        ],
        's2': [
          ['status'],
        ],
      }),
      contextJson({}, {'s3': []}),
    ];
    out['valueContexts'] = contexts;
    out['values'] = [
      for (final v in values)
        {
          'input': v,
          'results': [
            for (final c in contexts)
              () {
                final resolver = PipelineValueResolver(
                  environment: environment,
                  responses: responses(),
                  secretEnvironmentKeys: {
                    for (final s in c['secretKeys']! as List) s as String,
                  },
                  sensitiveResponsePaths: {
                    for (final e
                        in (c['sensitivePaths']!
                                as Map<String, List<List<Object>>>)
                            .entries)
                      e.key: e.value,
                  },
                );
                final r = resolver.resolveTracked(v);
                return switch (r) {
                  Success(:final value) => {
                    'value': value.value,
                    'sensitive': value.sensitive,
                  },
                  Err(:final failure) => {'message': failure.message},
                };
              }(),
          ],
        },
    ];

    // ---- sensitive path text ----
    final pathTexts = <String>[
      '',
      '\n\n',
      'body',
      'body.token',
      'body["a b"]',
      'body.items[0].id',
      'text',
      'status',
      'headers',
      'headers["X-Id"]',
      'headers.x-id',
      'headers["X-Id"][0]',
      'headers["X-Id"][0][1]',
      'headers[0]',
      'headers["a"]["b"]',
      'body\nbody',
      'body\r\ntext\rstatus',
      '  body.token  \n  text  ',
      'body.token\nbody.token',
      'body[0]\nbody["0"]',
      'bogus',
      'body.',
      'body..x',
      'status.x',
      'text[0]',
      'body.__proto__',
      '{{x}}',
      'body.a b',
      'body\u2028text',
      'body\u0085text',
      '\u00a0body\u00a0',
      'Body',
    ];
    out['sensitivePaths'] = [
      for (final t in pathTexts)
        () {
          final r = const PipelineSensitivePaths().parse(t);
          return switch (r) {
            Success(:final value) => {
              'input': t,
              'paths': value,
              'formatted': const PipelineSensitivePaths().format(value),
            },
            Err(:final failure) => {'input': t, 'message': failure.message},
          };
        }(),
    ];

    // ---- assertions ----
    final assertionDefs = <Map<String, dynamic>>[
      {'id': 'a', 'source': 'status', 'operator': 'equals', 'expected': 200},
      {'id': 'a', 'source': 'status', 'operator': 'equals', 'expected': '200'},
      {'id': 'a', 'source': 'status', 'operator': 'equals', 'expected': 200.0},
      {
        'id': 'a',
        'source': 'status',
        'operator': 'in_range',
        'expected': {'min': 200, 'max': 299},
      },
      {
        'id': 'a',
        'source': 'status',
        'operator': 'in_range',
        'expected': {'min': 300, 'max': 200},
      },
      {
        'id': 'a',
        'source': 'status',
        'operator': 'in_range',
        'expected': {'min': 200},
      },
      {'id': 'a', 'source': 'status', 'operator': 'in_range', 'expected': 5},
      {'id': 'a', 'source': 'status', 'operator': 'exists'},
      {'id': '', 'source': 'status', 'operator': 'equals', 'expected': 200},
      {'source': 'status', 'operator': 'equals', 'expected': 200},
      {
        'id': 'a',
        'enabled': false,
        'source': 'status',
        'operator': 'equals',
        'expected': 500,
      },
      {
        'id': 'a',
        'enabled': 'no',
        'source': 'status',
        'operator': 'equals',
        'expected': 500,
      },
      {
        'id': 'a',
        'enabled': true,
        'source': 'status',
        'operator': 'equals',
        'expected': 200,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.name',
        'operator': 'equals',
        'expected': 'Ada',
      },
      {'id': 'b', 'source': 'body', 'path': r'$.name', 'operator': 'exists'},
      {'id': 'b', 'source': 'body', 'path': r'$.missing', 'operator': 'exists'},
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.missing',
        'operator': 'equals',
        'expected': 1,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.n',
        'operator': 'equals',
        'expected': null,
      },
      {'id': 'b', 'source': 'body', 'path': r'$.n', 'operator': 'exists'},
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.count',
        'operator': 'equals',
        'expected': 3,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.count',
        'operator': 'equals',
        'expected': 3.0,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.price',
        'operator': 'equals',
        'expected': 2.5,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.items',
        'operator': 'equals',
        'expected': [1, 2],
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.items',
        'operator': 'equals',
        'expected': [2, 1],
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.obj',
        'operator': 'equals',
        'expected': {'b': 2, 'a': 1},
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.obj',
        'operator': 'equals',
        'expected': {'a': 1},
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.items[1]',
        'operator': 'equals',
        'expected': 2,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.items[5]',
        'operator': 'exists',
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$["weird key"]',
        'operator': 'equals',
        'expected': 'w',
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$',
        'operator': 'exists',
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.big',
        'operator': 'equals',
        'expected': 12345678901234567890.0,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.exp',
        'operator': 'equals',
        'expected': 1000.0,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.dup',
        'operator': 'equals',
        'expected': 2,
      },
      {
        'id': 'b',
        'source': 'body',
        'path': 'name',
        'operator': 'exists',
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.name',
        'operator': 'contains',
        'expected': 'A',
      },
      {
        'id': 'b',
        'source': 'body',
        'path': 5,
        'operator': 'exists',
      },
      {
        'id': 'b',
        'source': 'headers',
        'path': r'$.name',
        'operator': 'exists',
      },
      {
        'id': 'b',
        'source': 'body',
        'path': r'$.__proto__',
        'operator': 'exists',
      },
    ];
    const bodies = <String>[
      '{"name":"Ada","n":null,"count":3,"price":2.5,"items":[1,2],"obj":{"a":1,"b":2},"weird key":"w","big":12345678901234567890,"exp":1e3,"dup":1,"dup":2}',
      '[1,2,3]',
      '"just a string"',
      '',
      'not json',
      '{"name":"Ada"} trailing',
      '{"name": }',
      '  {"name":"Ada"}  ',
      'null',
    ];
    final cases = <Map<String, Object?>>[];
    void addCase(List<Map<String, dynamic>> defs, int code, String body, bool valid) {
      List<Object?> results;
      try {
        results = [
          for (final r in const PipelineAssertions().evaluate(
            assertions: defs,
            statusCode: code,
            body: body,
            validUtf8: valid,
          ))
            {
              'id': r.id,
              'status': r.status.name,
              'expected': r.expected,
              'actual': r.actual,
            },
        ];
      } on Object catch (e) {
        results = [
          {'crash': e.runtimeType.toString()},
        ];
      }
      cases.add({
        'assertions': defs,
        'status': code,
        'body': body,
        'validUtf8': valid,
        'results': results,
      });
    }

    // Each definition alone against each body, then a few combined sets.
    for (final def in assertionDefs.whereType<Map<String, dynamic>>()) {
      for (final body in bodies) {
        for (final code in const [200, 404]) {
          addCase([def], code, body, true);
        }
      }
      addCase([def], 200, bodies.first, false);
    }
    addCase([], 200, '', true);
    addCase([], 500, '', true);
    addCase([assertionDefs[0], assertionDefs[13], assertionDefs[14]], 200, bodies.first, true);
    addCase([assertionDefs[13], assertionDefs[15], assertionDefs[16]], 201, bodies.first, true);
    addCase([assertionDefs[10], assertionDefs[13]], 500, bodies.first, true);
    out['assertions'] = cases;
    out['assertionValidity'] = [
      for (final def in assertionDefs.whereType<Map<String, dynamic>>())
        {'input': def, 'valid': const PipelineAssertions().isValid(def)},
    ];

    final file = File('migration/fixtures/pipeline_7a.json');
    file.parent.createSync(recursive: true);
    file.writeAsStringSync(jsonEncode(out));
    expect(file.existsSync(), isTrue);
  });
}
