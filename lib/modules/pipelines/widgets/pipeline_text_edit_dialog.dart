import 'package:flutter/material.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';

class PipelineTextEditDialog extends StatefulWidget {
  const PipelineTextEditDialog({
    required this.title,
    required this.label,
    required this.confirmLabel,
    required this.initialValue,
    required this.save,
    super.key,
  });
  final String title;
  final String label;
  final String confirmLabel;
  final String initialValue;
  final Future<Result<void>> Function(String) save;

  @override
  State<PipelineTextEditDialog> createState() => _PipelineTextEditDialogState();
}

class _PipelineTextEditDialogState extends State<PipelineTextEditDialog> {
  late final _controller = TextEditingController(text: widget.initialValue)
    ..selection = TextSelection(
      baseOffset: 0,
      extentOffset: widget.initialValue.length,
    );
  bool _saving = false;
  Failure? _failure;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_saving) return;
    setState(() {
      _saving = true;
      _failure = null;
    });
    Result<void> result;
    try {
      result = await widget.save(_controller.text);
    } on Failure catch (failure) {
      result = Result.failure(failure);
    } on Object {
      result = const Result.failure(
        UnexpectedFailure('Could not save changes.'),
      );
    }
    if (!mounted) return;
    if (result case Err(:final failure)) {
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
      title: Text(widget.title),
      content: SizedBox(
        width: 360,
        child: TextField(
          controller: _controller,
          autofocus: true,
          enabled: !_saving,
          decoration: InputDecoration(
            labelText: widget.label,
            errorText: _failure?.message,
          ),
          onSubmitted: (_) => _submit(),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: Text(_saving ? 'Saving' : widget.confirmLabel),
        ),
      ],
    ),
  );
}
