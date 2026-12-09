import 'dart:async';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/requests/models/http_response_result.dart';
import 'package:api_caffeine/modules/requests/models/prepared_request.dart';

/// Lets the caller cancel an in-flight request without knowing the HTTP client.
class CancelSignal {
  final _completer = Completer<void>();
  final _listeners = <void Function()>{};

  bool get isCancelled => _completer.isCompleted;
  Future<void> get whenCancelled => _completer.future;

  /// Registers a callback and returns a function that removes it.
  void Function() listen(void Function() listener) {
    if (isCancelled) {
      listener();
      return () {};
    }
    _listeners.add(listener);
    return () => _listeners.remove(listener);
  }

  void cancel() {
    if (isCancelled) return;
    _completer.complete();
    final listeners = List<void Function()>.of(_listeners);
    _listeners.clear();
    for (final listener in listeners) {
      try {
        listener();
      } on Object catch (error, stackTrace) {
        scheduleMicrotask(
          () => Zone.current.handleUncaughtError(error, stackTrace),
        );
      }
    }
  }
}

abstract interface class HttpRequestRepository {
  /// Sends [request]. A cancelled request returns a `NetworkFailure`.
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal cancelSignal, {
    int? maxResponseBytes,
  });
}
