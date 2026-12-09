import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/network/dio_provider.dart';
import 'package:api_caffeine/modules/requests/models/prepared_request.dart';
import 'package:api_caffeine/modules/requests/repositories/http_request_repository.dart';
import 'package:api_caffeine/modules/requests/repositories/http_request_repository_impl.dart';

typedef _Handler = Future<ResponseBody> Function(
  RequestOptions options,
  List<int> sentBody,
  Future<void>? cancelFuture,
);

class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.handler);

  final _Handler handler;
  RequestOptions? lastOptions;
  String? lastBody;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    lastOptions = options;
    final sent = <int>[];
    if (requestStream != null) {
      await for (final chunk in requestStream) {
        sent.addAll(chunk);
      }
    }
    lastBody = utf8.decode(sent);
    return handler(options, sent, cancelFuture);
  }

  @override
  void close({bool force = false}) {}
}

HttpRequestRepositoryImpl _repository(_FakeAdapter adapter) {
  // The app's real shared client, with the network replaced by the fake.
  final dio = ProviderContainer.test().read(dioProvider)
    ..httpClientAdapter = adapter;
  return HttpRequestRepositoryImpl(dio);
}

final _get = PreparedRequest(method: 'GET', url: Uri.parse('http://a.test/x'));

void main() {
  test('cancellation listeners can be removed and fire only once', () {
    final signal = CancelSignal();
    var removedCalls = 0;
    var activeCalls = 0;
    final remove = signal.listen(() => removedCalls++);
    signal.listen(() => activeCalls++);
    remove();
    signal.cancel();
    signal.cancel();
    expect(removedCalls, 0);
    expect(activeCalls, 1);
    signal.listen(() => activeCalls++);
    expect(activeCalls, 2);
  });
  test('bounded responses allow the limit and fail beyond it', () async {
    final adapter = _FakeAdapter(
      (_, _, _) async => ResponseBody(
        Stream.fromIterable([
          Uint8List.fromList([65, 66]),
          Uint8List.fromList([67, 68]),
        ]),
        200,
      ),
    );
    final repository = _repository(adapter);
    final allowed = await repository.send(
      _get,
      CancelSignal(),
      maxResponseBytes: 4,
    );
    expect(allowed.valueOrNull!.body, 'ABCD');
    final tooLarge = await repository.send(
      _get,
      CancelSignal(),
      maxResponseBytes: 3,
    );
    expect(tooLarge.failureOrNull, isA<ResourceLimitFailure>());
  });

  test('bounded response cancels a stalled stream', () async {
    final controller = StreamController<Uint8List>();
    final adapter = _FakeAdapter(
      (_, _, _) async => ResponseBody(controller.stream, 200),
    );
    final signal = CancelSignal();
    final pending = _repository(adapter)
        .send(_get, signal, maxResponseBytes: 32);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    signal.cancel();
    final result = await pending.timeout(const Duration(seconds: 2));
    expect(result.failureOrNull, isA<NetworkFailure>());
    await controller.close();
  });

  test('maps status, reason, headers, body and size', () async {
    final adapter = _FakeAdapter(
      (_, _, _) async => ResponseBody.fromString(
        'héllo',
        200,
        statusMessage: 'OK',
        headers: {
          'content-type': ['text/plain'],
        },
      ),
    );

    final result = await _repository(adapter).send(_get, CancelSignal());

    final response = result.valueOrNull!;
    expect(response.statusCode, 200);
    expect(response.reason, 'OK');
    expect(response.body, 'héllo');
    expect(response.sizeBytes, utf8.encode('héllo').length);
    expect(response.headers['content-type'], ['text/plain']);
    expect(response.duration, isNot(Duration.zero));
  });

  test('4xx and 5xx are responses, not failures', () async {
    final adapter = _FakeAdapter(
      (_, _, _) async => ResponseBody.fromString('nope', 404),
    );

    final result = await _repository(adapter).send(_get, CancelSignal());

    expect(result.valueOrNull!.statusCode, 404);
  });

  test('preserves a readable body and records invalid UTF-8', () async {
    final adapter = _FakeAdapter(
      (_, _, _) async => ResponseBody.fromBytes([0x22, 0xff, 0x22], 200),
    );
    final response = (await _repository(
      adapter,
    ).send(_get, CancelSignal())).valueOrNull!;
    expect(response.body, '"\uFFFD"');
    expect(response.validUtf8, isFalse);
  });

  test('sends method, headers and string body as given', () async {
    final adapter = _FakeAdapter(
      (_, _, _) async => ResponseBody.fromString('', 204),
    );
    final request = PreparedRequest(
      method: 'POST',
      url: Uri.parse('http://a.test/x?a=1'),
      headers: const {'Content-Type': 'application/json', 'X-A': '1'},
      body: '{"k":"v"}',
    );

    await _repository(adapter).send(request, CancelSignal());

    expect(adapter.lastOptions!.method, 'POST');
    expect(adapter.lastOptions!.uri.toString(), 'http://a.test/x?a=1');
    expect(adapter.lastOptions!.headers['X-A'], '1');
    expect(adapter.lastBody, '{"k":"v"}');
  });

  test('sends multipart fields as form-data', () async {
    final adapter = _FakeAdapter(
      (_, _, _) async => ResponseBody.fromString('', 200),
    );
    final request = PreparedRequest(
      method: 'POST',
      url: Uri.parse('http://a.test/upload'),
      multipartFields: const {'name': 'value'},
    );

    await _repository(adapter).send(request, CancelSignal());

    expect(
      adapter.lastOptions!.headers['content-type'].toString(),
      startsWith('multipart/form-data; boundary='),
    );
    expect(adapter.lastBody, contains('name="name"'));
    expect(adapter.lastBody, contains('value'));
  });

  test('timeouts become a NetworkFailure', () async {
    final adapter = _FakeAdapter(
      (options, _, _) async => throw DioException.connectionTimeout(
        timeout: const Duration(seconds: 1),
        requestOptions: options,
      ),
    );

    final result = await _repository(adapter).send(_get, CancelSignal());

    expect(result.failureOrNull, isA<NetworkFailure>());
    expect(result.failureOrNull!.message, 'The request timed out.');
  });

  test('cancelling the signal cancels the in-flight request', () async {
    final adapter = _FakeAdapter((options, _, cancelFuture) async {
      await cancelFuture;
      throw DioException.requestCancelled(
        requestOptions: options,
        reason: 'cancelled',
      );
    });
    final signal = CancelSignal();

    final pending = _repository(adapter).send(_get, signal);
    await Future<void>.delayed(Duration.zero);
    signal.cancel();
    final result = await pending;

    expect(result.failureOrNull, isA<NetworkFailure>());
    expect(result.failureOrNull!.message, 'Request cancelled.');
  });

  test('unexpected errors never escape as exceptions', () async {
    final adapter = _FakeAdapter((_, _, _) async => throw StateError('boom'));

    final result = await _repository(adapter).send(_get, CancelSignal());

    expect(result.failureOrNull, isA<UnexpectedFailure>());
  });
}
