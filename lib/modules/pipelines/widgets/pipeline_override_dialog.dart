import 'package:flutter/material.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_header_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_query_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_url_override.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_variable_picker.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_variable_insertion.dart';

enum PipelineOverrideEditorKind { header, query, url }

class PipelineOverrideDialog extends StatefulWidget {
  const PipelineOverrideDialog({
    required this.save,
    required this.definition,
    required this.pipelineId,
    required this.stepId,
    required this.kind,
    this.existing,
    super.key,
  });
  final Future<Result<void>> Function(Map<String, dynamic>) save;
  final PipelineDefinition definition;
  final String pipelineId;
  final String stepId;
  final PipelineOverrideEditorKind kind;
  final Map<String, dynamic>? existing;

  @override
  State<PipelineOverrideDialog> createState() => _PipelineOverrideDialogState();
}

class _PipelineOverrideDialogState extends State<PipelineOverrideDialog> {
  late final TextEditingController _name;
  late final TextEditingController _value;
  final _valueFocus = FocusNode();
  late bool _remove;
  bool _saving = false;
  Failure? _failure;

  @override
  void initState() {
    super.initState();
    final existing = widget.existing;
    final target = existing?['target'] as Map?;
    final storedValue = existing?['value'];
    final value = storedValue is Map ? storedValue : null;
    _name = TextEditingController(text: target?['key'] as String? ?? '');
    _value = TextEditingController(text: value?['text'] as String? ?? '');
    _remove = existing?['operation'] == 'remove';
  }

  @override
  void dispose() {
    _name.dispose();
    _value.dispose();
    _valueFocus.dispose();
    super.dispose();
  }

  Future<void> _insertVariable() async {
    final expression = await showDialog<String>(
      context: context,
      builder: (_) => PipelineVariablePicker(
        definition: widget.definition,
        pipelineId: widget.pipelineId,
        stepId: widget.stepId,
      ),
    );
    if (expression == null || !mounted) return;
    _value.value = insertPipelineVariable(_value.value, expression);
    _valueFocus.requestFocus();
  }

  Future<void> _save() async {
    final override = switch (widget.kind) {
      PipelineOverrideEditorKind.header =>
        _remove
            ? const PipelineHeaderOverride().suppress(_name.text)
            : const PipelineHeaderOverride().set(_name.text, _value.text),
      PipelineOverrideEditorKind.query =>
        _remove
            ? const PipelineQueryOverride().suppress(_name.text)
            : const PipelineQueryOverride().set(_name.text, _value.text),
      PipelineOverrideEditorKind.url => const PipelineUrlOverride().set(
        _value.text,
      ),
    };
    if (override case Err(:final failure)) {
      setState(() => _failure = failure);
      return;
    }
    setState(() {
      _saving = true;
      _failure = null;
    });
    final Result<void> result;
    try {
      result = await widget.save(
        (override as Success<Map<String, dynamic>>).value,
      );
    } on Failure catch (failure) {
      if (mounted) {
        setState(() {
          _saving = false;
          _failure = failure;
        });
      }
      return;
    } on Object {
      if (mounted) {
        setState(() {
          _saving = false;
          _failure = const UnexpectedFailure('Could not save override.');
        });
      }
      return;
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
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_saving,
      child: AlertDialog(
        title: Text(
          '${widget.existing == null ? 'Add' : 'Edit'} ${switch (widget.kind) {
            PipelineOverrideEditorKind.header => 'header',
            PipelineOverrideEditorKind.query => 'query',
            PipelineOverrideEditorKind.url => 'URL',
          }} override',
        ),
        content: SizedBox(
          width: 420,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (widget.kind != PipelineOverrideEditorKind.url) ...[
                  TextField(
                    controller: _name,
                    autofocus: widget.existing == null,
                    readOnly: widget.existing != null,
                    enabled: !_saving,
                    decoration: InputDecoration(
                      labelText:
                          widget.kind == PipelineOverrideEditorKind.header
                          ? 'Header name'
                          : 'Parameter name',
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<bool>(
                    initialValue: _remove,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Operation'),
                    items: [
                      const DropdownMenuItem(
                        value: false,
                        child: Text('Set value'),
                      ),
                      DropdownMenuItem(
                        value: true,
                        child: Text(
                          widget.kind == PipelineOverrideEditorKind.header
                              ? 'Remove inherited header'
                              : 'Remove inherited parameter',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                    onChanged: _saving
                        ? null
                        : (value) => setState(() => _remove = value ?? false),
                  ),
                  if (widget.kind == PipelineOverrideEditorKind.query)
                    const Text(
                      'Applies to all parameters with this exact name.',
                    ),
                ],
                if (!_remove ||
                    widget.kind == PipelineOverrideEditorKind.url) ...[
                  const SizedBox(height: 12),
                  TextField(
                    controller: _value,
                    focusNode: _valueFocus,
                    autofocus: widget.kind == PipelineOverrideEditorKind.url,
                    enabled: !_saving,
                    decoration: InputDecoration(
                      labelText: widget.kind == PipelineOverrideEditorKind.url
                          ? 'URL or variable expression'
                          : 'Value or variable expression',
                      helperText: 'Use variables for secret values.',
                    ),
                  ),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      onPressed: _saving ? null : _insertVariable,
                      icon: const Icon(Icons.data_object),
                      label: const Text('Insert variable'),
                    ),
                  ),
                ],
                if (_failure case final failure?) ...[
                  const SizedBox(height: 12),
                  Text(
                    failure.message,
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                ],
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
            child: Text(_saving ? 'Saving' : 'Save override'),
          ),
        ],
      ),
    );
  }
}
