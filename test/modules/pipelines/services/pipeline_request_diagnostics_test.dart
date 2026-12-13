import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  const builder = PipelineRequestDiagnosticsBuilder();
  test(
    'reports malformed JSON and duplicate parameters without exposing input',
    () {
      final request = PreparedRequest(
        method: 'POST',
        url: Uri.parse('https://api.test?a=x&a=y&b=z'),
        headers: const {
          'Content-Type': 'application/problem+json; charset=utf-8',
        },
        body: '{"password":"secret"',
      );
      final details = builder.build(
        request: request,
        sensitiveInputs: false,
        secretValues: {},
      );
      expect(details.bodyFormat, PipelineBodyFormat.json);
      expect(details.invalidJson, isTrue);
      expect(details.bodyPreview, isNull);
      expect(details.repeatedQueryTotal, 3);
      expect(details.queryNames, ['a', 'b']);
      final hidden = builder.build(
        request: request,
        sensitiveInputs: true,
        secretValues: {},
      );
      expect(hidden.bodyFormat, isNull);
      expect(hidden.invalidJson, isFalse);
      expect(hidden.repeatedQueryTotal, isNull);
      expect(hidden.queryNames, ['[names hidden]']);
    },
  );

  test('protects saved destinations without resolving variables', () {
    expect(
      builder.savedDestination(
        'https://user:password@api.test/private?token=secret#fragment',
      ),
      'https://api.test/[path hidden]?[query hidden]',
    );
    expect(
      builder.savedDestination('{{BASE_URL}}/path'),
      '[destination hidden]',
    );
    expect(builder.savedDestination('not a URL'), '[destination hidden]');
  });
  test(
    'shows bounded JSON with known secrets masked and hides unsafe bodies',
    () {
      final request = PreparedRequest(
        method: 'POST',
        url: Uri.parse('https://api.test'),
        headers: const {'Content-Type': 'application/json'},
        body: '{"password":"private","name":"visible","copy":"env-secret"}',
      );
      final details = builder.build(
        request: request,
        sensitiveInputs: false,
        secretValues: {'env-secret'},
      );
      expect(
        details.bodyPreview,
        '{"password":"[redacted]","name":"visible","copy":"[redacted]"}',
      );
      expect(
        builder
            .build(request: request, sensitiveInputs: true, secretValues: {})
            .bodyPreview,
        isNull,
      );
      expect(
        builder
            .build(
              request: request.copyWith(body: '[' * 100 + ']' * 100),
              sensitiveInputs: false,
              secretValues: {},
            )
            .bodyOverPreviewLimit,
        isTrue,
      );
      final sensitiveLargeBody = builder.build(
        request: request.copyWith(body: 'x' * 9000),
        sensitiveInputs: true,
        secretValues: {},
      );
      expect(sensitiveLargeBody.bodyHidden, isTrue);
      expect(sensitiveLargeBody.bodyOverPreviewLimit, isFalse);
      expect(
        builder
            .build(
              request: request.copyWith(
                headers: const {'Content-Type': 'text/plain'},
              ),
              sensitiveInputs: false,
              secretValues: {},
            )
            .bodyPreview,
        isNull,
      );
    },
  );
  test('hides encoded secrets in destination hosts', () {
    final request = PreparedRequest(
      method: 'GET',
      url: Uri.parse('https://a%20b.example.test'),
    );
    expect(
      builder
          .build(
            request: request,
            sensitiveInputs: false,
            secretValues: {'a b'},
          )
          .destination,
      '[destination hidden]',
    );
  });
  test('hides encoded secrets embedded in header names', () {
    final request = PreparedRequest(
      method: 'GET',
      url: Uri.parse('https://api.test'),
      headers: const {'X-a%20b': 'value'},
    );
    final details = builder.build(
      request: request,
      sensitiveInputs: false,
      secretValues: {'a b'},
    );
    expect(details.headerNames, ['[name hidden]']);
  });
  test('publishes only method, origin and bounded request metadata', () {
    final request = PreparedRequest(
      method: 'POST',
      url: Uri.parse(
        'https://user:password@api.example.test:8443/private-token?api_key=secret#fragment',
      ),
      headers: const {'Authorization': 'Bearer secret', 'X-Private': 'secret'},
      body: '{"password":"secret"}',
    );
    final details = builder.build(
      request: request,
      sensitiveInputs: false,
      secretValues: {'secret'},
    );
    expect(details.method, 'POST');
    expect(
      details.destination,
      'https://api.example.test:8443/[path hidden]?[query hidden]',
    );
    expect(details.headerCount, 2);
    expect(details.headerNames, ['Authorization', 'X-Private']);
    expect(details.queryNames, ['api_key']);
    expect(details.hasBody, isTrue);
    expect(details.destination, isNot(contains('password')));
    expect(details.destination, isNot(contains('secret')));
  });
  test(
    'bounds and protects request field names without retaining their values',
    () {
      final headers = {
        for (var index = 0; index < 35; index++) 'X-$index': 'private-value',
        'X-Secret': 'also-private',
      };
      final request = PreparedRequest(
        method: 'GET',
        url: Uri.parse('https://api.test?secret-name=value&safe=private'),
        headers: headers,
      );
      final details = builder.build(
        request: request,
        sensitiveInputs: false,
        secretValues: {'secret'},
      );
      expect(details.queryNames, ['[name hidden]', 'safe']);
      expect(details.headerNames, hasLength(33));
      expect(details.headerNames.last, '[more omitted]');
      expect(details.headerNames.join(), isNot(contains('private')));
      final tainted = builder.build(
        request: request,
        sensitiveInputs: true,
        secretValues: {},
      );
      expect(tainted.headerNames, ['[names hidden]']);
      expect(tainted.queryNames, ['[names hidden]']);
    },
  );
  test('hides sensitive and secret-bearing destinations', () {
    final request = PreparedRequest(
      method: 'CUSTOM-secret',
      url: Uri.parse('https://secret.example.test/path'),
    );
    final protected = builder.build(
      request: request,
      sensitiveInputs: false,
      secretValues: {'SeCrEt'},
    );
    expect(protected.method, 'HTTP');
    expect(protected.destination, '[destination hidden]');
    expect(protected.hasBody, isFalse);
    expect(
      builder
          .build(request: request, sensitiveInputs: true, secretValues: {})
          .destination,
      '[destination hidden]',
    );
  });
}
