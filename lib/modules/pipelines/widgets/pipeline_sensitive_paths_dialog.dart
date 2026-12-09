import 'package:flutter/material.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sensitive_paths.dart';

class PipelineSensitivePathsDialog extends StatefulWidget {
  const PipelineSensitivePathsDialog({
    required this.paths,
    required this.save,
    super.key,
  });
  final List<List<Object>> paths;
  final Future<Result<void>> Function(List<List<Object>>) save;

  @override
  State<PipelineSensitivePathsDialog> createState() =>
      _PipelineSensitivePathsDialogState();
}

class _PipelineSensitivePathsDialogState
    extends State<PipelineSensitivePathsDialog> {
  late final TextEditingController _paths;
  bool _saving = false;
  Failure? _failure;

  @override
  void initState() {
    super.initState();
    _paths = TextEditingController(
      text: const PipelineSensitivePaths().format(widget.paths),
    );
  }

  @override
  void dispose() {
    _paths.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final parsed = const PipelineSensitivePaths().parse(_paths.text);
    if (parsed case Err(:final failure)) {
      setState(() => _failure = failure);
      return;
    }
    setState(() {
      _saving = true;
      _failure = null;
    });
    Result<void> saved;
    try {
      saved = await widget.save(parsed.valueOrNull!);
    } on Failure catch (failure) {
      saved = Result.failure(failure);
    } on Object {
      saved = const Result.failure(
        UnexpectedFailure('Could not save sensitive paths.'),
      );
    }
    if (!mounted) return;
    if (saved case Err(:final failure)) {
      setState(() {
        _saving = false;
        _failure = failure;
      });
    } else {
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !_saving,
    child: AlertDialog(
      title: const Text('Sensitive response paths'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Enter one exact response path per line. Marked values are hidden in previews and treated as sensitive in later steps.',
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _paths,
                enabled: !_saving,
                minLines: 4,
                maxLines: 8,
                decoration: const InputDecoration(
                  labelText: 'Response paths',
                  hintText: 'body.data.token\nheaders["X-Session"]\ntext',
                ),
              ),
              const SizedBox(height: 8),
              const Text(
                'Use body, headers, text or status. Leave empty to clear.',
              ),
              if (_failure case final failure?)
                Text(
                  failure.message,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'Saving' : 'Save paths'),
        ),
      ],
    ),
  );
}
