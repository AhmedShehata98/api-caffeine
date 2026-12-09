import 'dart:async';
import 'dart:convert';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/network/dio_failure_mapper.dart';
import 'package:api_caffeine/modules/requests/models/http_response_result.dart';
import 'package:api_caffeine/modules/requests/models/prepared_request.dart';
import 'package:api_caffeine/modules/requests/repositories/http_request_repository.dart';

/// Bodies above this size are decoded off the main isolate.
const _isolateDecodeThreshold = 1024 * 1024;

class HttpRequestRepositoryImpl implements HttpRequestRepository {
  HttpRequestRepositoryImpl(this._dio);

  final Dio _dio;

  @override
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal cancelSignal, {
    int? maxResponseBytes,
  }) async {
    if (maxResponseBytes != null && maxResponseBytes <= 0) {
      return const Result.failure(
        ValidationFailure('Response limit must be positive.'),
      );
    }
    if (cancelSignal.isCancelled) {
      return const Result.failure(NetworkFailure('Request cancelled.'));
    }
    final token = CancelToken();
    final stopTokenListener = cancelSignal.listen(token.cancel);

    final stopwatch = Stopwatch()..start();
    try {
      if (maxResponseBytes != null) {
        final response = await _dio.requestUri<ResponseBody>(
          request.url,
          data: _data(request),
          options: Options(
            method: request.method,
            headers: request.headers,
            responseType: ResponseType.stream,
          ),
          cancelToken: token,
        );
        final buffer = BytesBuilder(copy: false);
        final iterator = StreamIterator<List<int>>(
          response.data?.stream ?? const Stream<List<int>>.empty(),
        );
        final stopStreamListener = cancelSignal.listen(() {
          unawaited(iterator.cancel());
        });
        try {
          while (await iterator.moveNext()) {
            if (cancelSignal.isCancelled) {
              token.cancel();
              return const Result.failure(NetworkFailure('Request cancelled.'));
            }
            final chunk = iterator.current;
            if (buffer.length + chunk.length > maxResponseBytes) {
              token.cancel();
              return const Result.failure(
                ResourceLimitFailure(
                  'Response exceeds the configured size limit.',
                ),
              );
            }
            buffer.add(chunk);
          }
        } finally {
          stopStreamListener();
          await iterator.cancel();
        }
        stopwatch.stop();
        if (cancelSignal.isCancelled) {
          return const Result.failure(NetworkFailure('Request cancelled.'));
        }
        final bytes = buffer.takeBytes();
        final decoded = await _decode(bytes);
        if (cancelSignal.isCancelled) {
          return const Result.failure(NetworkFailure('Request cancelled.'));
        }
        return Result.success(
          HttpResponseResult(
            statusCode: response.statusCode ?? 0,
            reason: response.statusMessage,
            headers: response.headers.map,
            body: decoded.body,
            validUtf8: decoded.validUtf8,
            duration: stopwatch.elapsed,
            sizeBytes: bytes.length,
          ),
        );
      }
      final response = await _dio.requestUri<List<int>>(
        request.url,
        data: _data(request),
        options: Options(method: request.method, headers: request.headers),
        cancelToken: token,
      );
      stopwatch.stop();

      final bytes = response.data ?? const <int>[];
      final decoded = await _decode(bytes);
      return Result.success(
        HttpResponseResult(
          statusCode: response.statusCode ?? 0,
          reason: response.statusMessage,
          headers: response.headers.map,
          body: decoded.body,
          validUtf8: decoded.validUtf8,
          duration: stopwatch.elapsed,
          sizeBytes: bytes.length,
        ),
      );
    } on DioException catch (error) {
      return Result.failure(mapDioError(error));
    } on Object {
      return const Result.failure(UnexpectedFailure());
    } finally {
      stopTokenListener();
    }
  }

  Object? _data(PreparedRequest request) {
    final fields = request.multipartFields;
    if (fields != null) return FormData.fromMap(fields);
    return request.body;
  }

  Future<({String body, bool validUtf8})> _decode(List<int> bytes) {
    if (bytes.length > _isolateDecodeThreshold) {
      return Isolate.run(() => _decodeBytes(bytes));
    }
    return Future.value(_decodeBytes(bytes));
  }

  static ({String body, bool validUtf8}) _decodeBytes(List<int> bytes) {
    try {
      return (body: utf8.decode(bytes), validUtf8: true);
    } on FormatException {
      return (body: utf8.decode(bytes, allowMalformed: true), validUtf8: false);
    }
  }
}
