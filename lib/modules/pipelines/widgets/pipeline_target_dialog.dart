import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_providers.dart';

class PipelineTargetDialog extends ConsumerStatefulWidget {
  const PipelineTargetDialog({required this.add, super.key});
  final Future<Result<Pipeline>> Function(Pipeline pipeline) add;

  @override
  ConsumerState<PipelineTargetDialog> createState() =>
      _PipelineTargetDialogState();
}

class _PipelineTargetDialogState extends ConsumerState<PipelineTargetDialog> {
  bool _saving = false;
  Failure? _failure;

  Future<void> _add(Pipeline pipeline) async {
    if (_saving) return;
    setState(() {
      _saving = true;
      _failure = null;
    });
    Result<Pipeline> result;
    try {
      result = await widget.add(pipeline);
    } on Failure catch (failure) {
      result = Result.failure(failure);
    } on Object {
      result = const Result.failure(
        UnexpectedFailure('Could not add request.'),
      );
    }
    if (!mounted) return;
    if (result case Err(:final failure)) {
      setState(() {
        _saving = false;
        _failure = failure;
      });
    } else {
      Navigator.pop(context, (createNew: false, pipeline: result.valueOrNull));
    }
  }

  @override
  Widget build(BuildContext context) {
    final pipelines = ref.watch(pipelinesProvider);
    return PopScope(
      canPop: !_saving,
      child: AlertDialog(
        title: const Text('Add request to pipeline'),
        content: SizedBox(
          width: 440,
          height: 280,
          child: pipelines.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (error, _) => Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    error is Failure
                        ? error.message
                        : 'Could not load pipelines.',
                  ),
                  TextButton(
                    onPressed: _saving
                        ? null
                        : () => ref.invalidate(pipelinesProvider),
                    child: const Text('Retry'),
                  ),
                ],
              ),
            ),
            data: (pipelines) => pipelines.isEmpty
                ? const Center(
                    child: Text(
                      'No pipelines yet. Create one to add this request.',
                    ),
                  )
                : ListView.builder(
                    itemCount: pipelines.length,
                    itemBuilder: (context, index) {
                      final pipeline = pipelines[index];
                      return ListTile(
                        title: Text(
                          pipeline.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        trailing: const Icon(Icons.add),
                        enabled: !_saving,
                        onTap: () => _add(pipeline),
                      );
                    },
                  ),
          ),
        ),
        actions: [
          if (_failure case final failure?)
            Text(
              failure.message,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          if (_failure != null)
            TextButton(
              onPressed: _saving
                  ? null
                  : () {
                      ref.invalidate(pipelinesProvider);
                      setState(() => _failure = null);
                    },
              child: const Text('Refresh pipelines'),
            ),
          TextButton(
            onPressed: _saving ? null : () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: _saving
                ? null
                : () =>
                      Navigator.pop(context, (createNew: true, pipeline: null)),
            child: const Text('New pipeline'),
          ),
        ],
      ),
    );
  }
}
