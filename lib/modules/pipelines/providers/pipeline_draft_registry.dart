import 'package:flutter/foundation.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_draft_controller.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository.dart';

/// Retains unsaved drafts when the editor route or selected pipeline changes.
class PipelineDraftRegistry extends ChangeNotifier {
  PipelineDraftRegistry(this._repository, this._onCommitted);
  final PipelineRepository _repository;
  final VoidCallback _onCommitted;
  final _drafts = <(String, String), PipelineDraftController>{};

  int _openEditors = 0;

  bool get editing => _openEditors > 0;

  Future<T> trackEditor<T>(Future<T> Function() open) async {
    _openEditors++;
    try {
      return await open();
    } finally {
      _openEditors--;
    }
  }

  List<PipelineDraftController> get pending => [
    for (final draft in _drafts.values)
      if (draft.dirty || draft.saving) draft,
  ];

  bool hasPending(Pipeline pipeline) {
    final draft = _drafts[(pipeline.workspaceId, pipeline.id)];
    return draft != null && (draft.dirty || draft.saving);
  }

  PipelineDraftController forPipeline(Pipeline pipeline) {
    final key = (pipeline.workspaceId, pipeline.id);
    var draft = _drafts[key];
    if (draft != null &&
        !draft.dirty &&
        !draft.saving &&
        pipeline.revision > draft.committed.revision) {
      draft.dispose();
      _drafts.remove(key);
      draft = null;
    }
    if (draft != null) return draft;
    draft = PipelineDraftController(_repository, pipeline);
    var reportedRevision = pipeline.revision;
    final current = draft;
    draft.addListener(() {
      if (current.committed.revision > reportedRevision) {
        reportedRevision = current.committed.revision;
        _onCommitted();
      }
      notifyListeners();
    });
    _drafts[key] = draft;
    return draft;
  }

  void clear() {
    for (final draft in _drafts.values) {
      draft.dispose();
    }
    _drafts.clear();
    notifyListeners();
  }

  @override
  void dispose() {
    for (final draft in _drafts.values) {
      draft.dispose();
    }
    _drafts.clear();
    super.dispose();
  }
}
