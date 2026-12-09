import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_query_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_url_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_body_override.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  test('rechecks access before dispatching the next HTTP request', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    final paths = <String>[];
    var accessRevoked = false;
    server.listen((request) async {
      paths.add(request.uri.path);
      accessRevoked = true;
      await request.response.close();
    });
    final pipeline = Pipeline(
      id: 'revoked-access',
      workspaceId: 'ws',
      name: 'Revoked access',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(id: 'first', name: 'First', requestId: 'first'),
        PipelineStep(id: 'next', name: 'Next', requestId: 'next'),
      ]).toJson(),
    );
    final container = ProviderContainer.test();
    final result =
        await PipelineRunner(
          container.read(headlessRequestServiceProvider),
        ).run(
          pipeline: pipeline,
          requestDrafts: {
            for (final id in ['first', 'next'])
              id: HttpRequestDraft(url: 'http://127.0.0.1:${server.port}/$id'),
          },
          environment: {},
          defaultTimeout: const Duration(seconds: 5),
          cancellation: CancelSignal(),
          authorize: (_) async => accessRevoked
              ? const Result.failure(
                  ValidationFailure('Request is inaccessible.'),
                )
              : const Result.success(null),
        );
    final run = result.valueOrNull!;
    expect(run.status, PipelineRunStatus.failed);
    expect(run.steps.first.status, PipelineStepStatus.passed);
    expect(run.steps.last.failure, PipelineFailureKind.unauthorized);
    expect(paths, ['/first']);
  });

  for (final cancel in [false, true]) {
    test(
      'skips the next HTTP request after ${cancel ? 'cancellation' : 'timeout'}',
      () async {
        final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
        addTearDown(() => server.close(force: true));
        final signal = CancelSignal();
        final started = Completer<void>();
        final paths = <String>[];
        server.listen((request) {
          paths.add(request.uri.path);
          if (!started.isCompleted) started.complete();
          // Leave the response open until the runner stops waiting for it.
        });
        final pipeline = Pipeline(
          id: 'interrupted',
          workspaceId: 'ws',
          name: 'Interrupted run',
          formatVersion: 1,
          revision: 1,
          definition: PipelineDefinition([
            PipelineStep(id: 'first', name: 'First', requestId: 'first'),
            PipelineStep(id: 'next', name: 'Next', requestId: 'next'),
          ]).toJson(),
        );
        final container = ProviderContainer.test();
        final pending =
            PipelineRunner(container.read(headlessRequestServiceProvider)).run(
              pipeline: pipeline,
              requestDrafts: {
                for (final id in ['first', 'next'])
                  id: HttpRequestDraft(
                    url: 'http://127.0.0.1:${server.port}/$id',
                  ),
              },
              environment: {},
              defaultTimeout: Duration(seconds: cancel ? 5 : 1),
              cancellation: signal,
              authorize: (_) async => const Result.success(null),
            );
        if (cancel) {
          await started.future.timeout(const Duration(seconds: 3));
          signal.cancel();
        }
        final run = (await pending).valueOrNull!;
        expect(
          run.status,
          cancel ? PipelineRunStatus.cancelled : PipelineRunStatus.failed,
        );
        expect(
          run.steps.first.status,
          cancel ? PipelineStepStatus.cancelled : PipelineStepStatus.failed,
        );
        if (!cancel) {
          expect(run.steps.first.failure, PipelineFailureKind.timeout);
        }
        expect(run.steps.last.status, PipelineStepStatus.skipped);
        expect(paths, ['/first']);
      },
    );
  }

  test('stops the run when a streamed response exceeds the budget', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    final receivedPaths = <String>[];
    server.listen((request) async {
      receivedPaths.add(request.uri.path);
      final chunk = Uint8List(1024 * 1024);
      try {
        for (
          var bytes = 0;
          bytes <= PipelineRunner.responseBudget;
          bytes += chunk.length
        ) {
          request.response.add(chunk);
          await request.response.flush();
        }
        await request.response.close();
      } on IOException {
        // The client may close the connection as soon as it hits the limit.
      }
    });
    final pipeline = Pipeline(
      id: 'resource-limit',
      workspaceId: 'ws',
      name: 'Resource limit',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(id: 'large', name: 'Large response', requestId: 'large'),
        PipelineStep(id: 'next', name: 'Next request', requestId: 'next'),
      ]).toJson(),
    );
    final container = ProviderContainer.test();
    final result =
        await PipelineRunner(
          container.read(headlessRequestServiceProvider),
        ).run(
          pipeline: pipeline,
          requestDrafts: {
            for (final id in ['large', 'next'])
              id: HttpRequestDraft(url: 'http://127.0.0.1:${server.port}/$id'),
          },
          environment: {},
          defaultTimeout: const Duration(seconds: 10),
          cancellation: CancelSignal(),
          authorize: (_) async => const Result.success(null),
        );
    final run = result.valueOrNull!;
    expect(run.status, PipelineRunStatus.failed);
    expect(run.steps.first.failure, PipelineFailureKind.resourceLimit);
    expect(run.steps.last.status, PipelineStepStatus.skipped);
    expect(receivedPaths, ['/large']);
  });

  test('previews the effective non-sensitive JSON request', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    Object? received;
    server.listen((request) async {
      received = jsonDecode(await utf8.decoder.bind(request).join());
      request.response.headers.contentType = ContentType.json;
      request.response.write('{"ok":true}');
      await request.response.close();
    });
    final pipeline = Pipeline(
      id: 'preview',
      workspaceId: 'ws',
      name: 'Preview',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(id: 'one', name: 'Send', requestId: 'r'),
      ]).toJson(),
    );
    final container = ProviderContainer.test();
    final run =
        (await PipelineRunner(container.read(headlessRequestServiceProvider))
                .run(
                  pipeline: pipeline,
                  requestDrafts: {
                    'r': HttpRequestDraft(
                      url: 'http://127.0.0.1:${server.port}/send',
                      method: HttpMethod.post,
                      body: const RequestBody(
                        type: BodyType.json,
                        text: '{"name":"Ada","count":7}',
                      ),
                    ),
                  },
                  environment: {},
                  defaultTimeout: const Duration(seconds: 5),
                  cancellation: CancelSignal(),
                  authorize: (_) async => const Result.success(null),
                ))
            .valueOrNull!;
    expect(run.status, PipelineRunStatus.passed);
    expect(received, {'name': 'Ada', 'count': 7});
    expect(jsonDecode(run.steps.single.request!.bodyPreview!), {
      'name': 'Ada',
      'count': 7,
    });
  });

  test('hides a saved password echoed under another name', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    Object? received;
    server.listen((request) async {
      received = jsonDecode(await utf8.decoder.bind(request).join());
      request.response.headers.contentType = ContentType.json;
      request.response.write(
        jsonEncode({'echo': (received as Map)['password']}),
      );
      await request.response.close();
    });
    final pipeline = Pipeline(
      id: 'secret',
      workspaceId: 'ws',
      name: 'Secret',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(id: 'one', name: 'Send', requestId: 'r'),
      ]).toJson(),
    );
    final container = ProviderContainer.test();
    final run =
        (await PipelineRunner(container.read(headlessRequestServiceProvider))
                .run(
                  pipeline: pipeline,
                  requestDrafts: {
                    'r': HttpRequestDraft(
                      url: 'http://127.0.0.1:${server.port}/send',
                      method: HttpMethod.post,
                      body: const RequestBody(
                        type: BodyType.json,
                        text: '{"password":"private"}',
                      ),
                    ),
                  },
                  environment: {},
                  defaultTimeout: const Duration(seconds: 5),
                  cancellation: CancelSignal(),
                  authorize: (_) async => const Result.success(null),
                ))
            .valueOrNull!;
    expect(received, {'password': 'private'});
    expect(run.status, PipelineRunStatus.passed);
    expect(run.steps.single.sensitiveInputs, isTrue);
    expect(run.steps.single.request!.bodyPreview, isNull);
    expect(run.steps.single.request!.bodyHidden, isTrue);
    expect(run.steps.single.responsePreview!.text, '[redacted]');
  });

  test(
    'detected response secrets taint later request and response diagnostics',
    () async {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => server.close(force: true));
      String? observed;
      server.listen((request) async {
        request.response.headers.contentType = ContentType.json;
        if (request.uri.path == '/login') {
          request.response.write(jsonEncode({'token': 'unmarked-secret'}));
        } else {
          observed = request.headers.value('x-session');
          request.response.write(jsonEncode({'echo': observed}));
        }
        await request.response.close();
      });
      final base = 'http://127.0.0.1:${server.port}';
      final pipeline = Pipeline(
        id: 'taint',
        workspaceId: 'ws',
        name: 'Taint',
        formatVersion: 1,
        revision: 1,
        definition: PipelineDefinition([
          PipelineStep(id: 'login', name: 'Login', requestId: 'r1'),
          PipelineStep(
            id: 'next',
            name: 'Next',
            requestId: 'r2',
            overrides: const [
              {
                'target': {'kind': 'header', 'key': 'X-Session'},
                'operation': 'set',
                'value': {
                  'kind': 'template',
                  'text': '{{steps.login.response.body.token}}',
                },
              },
            ],
          ),
        ]).toJson(),
      );
      final container = ProviderContainer.test();
      final run =
          (await PipelineRunner(container.read(headlessRequestServiceProvider))
                  .run(
                    pipeline: pipeline,
                    requestDrafts: {
                      'r1': HttpRequestDraft(url: '$base/login'),
                      'r2': HttpRequestDraft(url: '$base/next'),
                    },
                    environment: {},
                    defaultTimeout: const Duration(seconds: 5),
                    cancellation: CancelSignal(),
                    authorize: (_) async => const Result.success(null),
                  ))
              .valueOrNull!;
      expect(run.status, PipelineRunStatus.passed);
      expect(observed, 'unmarked-secret');
      expect(
        run.steps.first.responsePreview!.text,
        isNot(contains('unmarked-secret')),
      );
      expect(run.steps[1].sensitiveInputs, isTrue);
      expect(run.steps[1].responsePreview!.text, '[redacted]');
      expect(run.steps[1].request!.destination, '[destination hidden]');
    },
  );

  test('runs a login and authenticated request through real HTTP', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    String? observedAuthorization;
    server.listen((request) async {
      request.response.headers.contentType = ContentType.json;
      if (request.uri.path == '/login') {
        request.response.write(jsonEncode({'token': 'test-secret'}));
      } else {
        observedAuthorization = request.headers.value('authorization');
        request.response.write(jsonEncode({'id': 7}));
      }
      await request.response.close();
    });
    final base = 'http://127.0.0.1:${server.port}';
    final definition = PipelineDefinition([
      PipelineStep(id: 'login', name: 'Login', requestId: 'r1'),
      PipelineStep(
        id: 'profile',
        name: 'Profile',
        requestId: 'r2',
        overrides: [
          {
            'target': {'kind': 'header', 'key': 'Authorization'},
            'operation': 'set',
            'value': {
              'kind': 'template',
              'text': 'Bearer {{steps.login.response.body.token}}',
            },
          },
        ],
        assertions: [
          {
            'id': 'profile-id',
            'source': 'body',
            'operator': 'equals',
            'path': r'$.id',
            'expected': 7,
          },
        ],
      ),
    ]);
    final pipeline = Pipeline(
      id: 'test',
      workspaceId: 'ws',
      name: 'Login',
      formatVersion: 1,
      revision: 1,
      definition: definition.toJson(),
    );
    final container = ProviderContainer.test();
    final runner = PipelineRunner(
      container.read(headlessRequestServiceProvider),
    );
    final result = await runner.run(
      pipeline: pipeline,
      requestDrafts: {
        'r1': HttpRequestDraft(url: '$base/login'),
        'r2': HttpRequestDraft(url: '$base/profile'),
      },
      environment: {},
      defaultTimeout: const Duration(seconds: 5),
      cancellation: CancelSignal(),
      authorize: (_) async => const Result.success(null),
    );
    expect(result.valueOrNull!.status, PipelineRunStatus.passed);
    expect(observedAuthorization, 'Bearer test-secret');
    expect(result.valueOrNull!.steps.map((step) => step.status), [
      PipelineStepStatus.passed,
      PipelineStepStatus.passed,
    ]);
    expect(
      result.valueOrNull!.steps.first.responsePreview!.text,
      isNot(contains('test-secret')),
    );
    expect(result.valueOrNull!.steps[1].responsePreview!.text, '[redacted]');
  });

  test(
    'runs URL and query templates through HTTP without exposing query secrets',
    () async {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => server.close(force: true));
      Uri? observed;
      server.listen((request) async {
        observed = request.uri;
        request.response.headers.contentType = ContentType.json;
        request.response.write(
          jsonEncode({'echo': request.uri.queryParameters['access_token']}),
        );
        await request.response.close();
      });
      final definition = PipelineDefinition([
        PipelineStep(
          id: 'search',
          name: 'Search',
          requestId: 'r',
          overrides: [
            const PipelineUrlOverride()
                .set('{{env.BASE}}/search?tag=old&tag=older')
                .valueOrNull!,
            const PipelineQueryOverride()
                .set('tag', '{{env.PAGE}}')
                .valueOrNull!,
            const PipelineQueryOverride()
                .set('access_token', '{{env.TOKEN}}')
                .valueOrNull!,
          ],
        ),
      ]);
      final pipeline = Pipeline(
        id: 'p-url',
        workspaceId: 'ws',
        name: 'Search',
        formatVersion: 1,
        revision: 1,
        definition: definition.toJson(),
      );
      final container = ProviderContainer.test();
      final runner = PipelineRunner(
        container.read(headlessRequestServiceProvider),
      );
      final result = await runner.run(
        pipeline: pipeline,
        requestDrafts: const {
          'r': HttpRequestDraft(url: '{{missing}}/original'),
        },
        environment: {
          'BASE': 'http://127.0.0.1:${server.port}',
          'PAGE': 'new',
          'TOKEN': 'query-secret',
        },
        secretEnvironmentKeys: {'TOKEN'},
        defaultTimeout: const Duration(seconds: 5),
        cancellation: CancelSignal(),
        authorize: (_) async => const Result.success(null),
      );
      expect(result.valueOrNull!.status, PipelineRunStatus.passed);
      expect(observed!.path, '/search');
      expect(observed!.queryParametersAll['tag'], ['new']);
      expect(observed!.queryParameters['access_token'], 'query-secret');
      expect(
        result.valueOrNull!.steps.single.responsePreview!.text,
        '[redacted]',
      );
    },
  );

  test(
    'runs a typed JSON body binding and redacts the echoed secret',
    () async {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => server.close(force: true));
      Object? observed;
      String? contentType;
      server.listen((request) async {
        request.response.headers.contentType = ContentType.json;
        if (request.uri.path == '/login') {
          request.response.write(jsonEncode({'id': 42}));
        } else {
          contentType = request.headers.value('content-type');
          observed = jsonDecode(await utf8.decoder.bind(request).join());
          request.response.write(
            jsonEncode({'echo': (observed as Map)['password']}),
          );
        }
        await request.response.close();
      });
      final base = 'http://127.0.0.1:${server.port}';
      final override = const PipelineBodyOverride()
          .json(
            r'{"userId":"{{steps.login.response.body.id}}","password":"{{env.PASSWORD}}","kind":"template"}',
            interpretBindings: true,
          )
          .valueOrNull!;
      final definition = PipelineDefinition([
        PipelineStep(id: 'login', name: 'Login', requestId: 'r1'),
        PipelineStep(
          id: 'submit',
          name: 'Submit',
          requestId: 'r2',
          overrides: [override],
        ),
      ]);
      final pipeline = Pipeline(
        id: 'p-body',
        workspaceId: 'ws',
        name: 'Flow',
        formatVersion: 1,
        revision: 1,
        definition: definition.toJson(),
      );
      final container = ProviderContainer.test();
      final runner = PipelineRunner(
        container.read(headlessRequestServiceProvider),
      );
      final result = await runner.run(
        pipeline: pipeline,
        requestDrafts: {
          'r1': HttpRequestDraft(url: '$base/login'),
          'r2': HttpRequestDraft(
            url: '$base/submit',
            method: HttpMethod.post,
            body: const RequestBody(type: BodyType.json, text: '{"old":true}'),
          ),
        },
        environment: {'PASSWORD': 'body-secret'},
        secretEnvironmentKeys: {'PASSWORD'},
        defaultTimeout: const Duration(seconds: 5),
        cancellation: CancelSignal(),
        authorize: (_) async => const Result.success(null),
      );
      expect(result.valueOrNull!.status, PipelineRunStatus.passed);
      expect(observed, {
        'userId': 42,
        'password': 'body-secret',
        'kind': 'template',
      });
      expect(contentType, startsWith('application/json'));
      expect(result.valueOrNull!.steps.last.request!.bodyPreview, isNull);
      expect(
        result.valueOrNull!.steps.last.responsePreview!.text,
        '[redacted]',
      );
    },
  );
}
