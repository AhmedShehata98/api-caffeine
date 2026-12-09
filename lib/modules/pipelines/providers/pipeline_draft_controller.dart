import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository.dart';

/// Keeps local edits until their revision has been saved successfully.
class PipelineDraftController extends ChangeNotifier {
  PipelineDraftController(this._repository, Pipeline pipeline)
    : _committed = pipeline,
      _name = pipeline.name,
      _definition = _copy(pipeline.definition);

  final PipelineRepository _repository;
  Pipeline _committed;
  String _name;
  Map<String, dynamic> _definition;
  bool _saving = false;
  bool _dirty = false;
  Failure? _failure;
  Pipeline get committed => _committed;
  Pipeline get visible => Pipeline(
    id: _committed.id,
    workspaceId: _committed.workspaceId,
    name: _name,
    formatVersion: _committed.formatVersion,
    revision: _committed.revision,
    definition: definition,
  );
  String get name => _name;
  Map<String, dynamic> get definition => _copy(_definition);
  bool get saving => _saving;
  bool get dirty => _dirty;
  Failure? get failure => _failure;
  int _editRevision = 0;
  Timer? _debounce;
  Future<Result<void>>? _pending;
  bool _disposed = false;

  void edit({required String name, required Map<String, dynamic> definition}) {
    if (_disposed) throw StateError('Pipeline draft is disposed.');
    _name = name;
    _definition = _copy(definition);
    _dirty = true;
    _failure = null;
    _editRevision++;
    _notify();
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () {
      unawaited(flush());
    });
  }

  Future<Result<void>> flush() {
    if (_disposed) {
      return Future.value(
        const Result.failure(StorageFailure('Pipeline draft is closed.')),
      );
    }
    _debounce?.cancel();
    final pending = _pending;
    if (pending != null) return pending;
    late final Future<Result<void>> future;
    future = Future<Result<void>>.microtask(_saveChanges).whenComplete(() {
      if (identical(_pending, future)) _pending = null;
    });
    _pending = future;
    return future;
  }

  /// Discards only local edits; an in-flight save must finish first.
  void discard() {
    if (_disposed || _saving) return;
    _debounce?.cancel();
    _name = _committed.name;
    _definition = _copy(_committed.definition);
    _dirty = false;
    _failure = null;
    _editRevision++;
    _notify();
  }

  Future<Result<void>> _saveChanges() async {
    if (_disposed) {
      return const Result.failure(StorageFailure('Pipeline draft is closed.'));
    }
    while (_dirty) {
      final revision = _editRevision;
      final savedName = _name;
      final savedDefinition = _copy(_definition);
      _saving = true;
      _failure = null;
      _notify();
      Result<Pipeline> result;
      try {
        result = await _repository.save(
          pipeline: _committed,
          name: savedName,
          definition: savedDefinition,
        );
      } on Failure catch (failure) {
        result = Result.failure(failure);
      } on Object {
        result = const Result.failure(
          UnexpectedFailure('Could not save pipeline.'),
        );
      }
      if (result case Err(:final failure)) {
        _failure = failure;
        _saving = false;
        _notify();
        return Result.failure(failure);
      }
      _committed = (result as Success<Pipeline>).value;
      if (_editRevision == revision) _dirty = false;
      if (_disposed && _dirty) {
        _saving = false;
        return const Result.failure(
          StorageFailure('Pipeline draft is closed.'),
        );
      }
      _notify();
    }
    _saving = false;
    _notify();
    return const Result.success(null);
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  static Map<String, dynamic> _copy(Map<String, dynamic> input) =>
      jsonDecode(jsonEncode(input)) as Map<String, dynamic>;

  @override
  void dispose() {
    _disposed = true;
    _debounce?.cancel();
    super.dispose();
  }
}
