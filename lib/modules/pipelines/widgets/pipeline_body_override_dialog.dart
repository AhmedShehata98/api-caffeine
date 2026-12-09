import 'package:flutter/material.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_body_override.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_variable_insertion.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_variable_picker.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class PipelineBodyOverrideDialog extends StatefulWidget {
  const PipelineBodyOverrideDialog({
    required this.definition,
    required this.pipelineId,
    required this.stepId,
    required this.bodyType,
    required this.save,
    this.existing,
    super.key,
  });
  final PipelineDefinition definition;
  final String pipelineId;
  final String stepId;
  final BodyType bodyType;
  final Future<Result<void>> Function(Map<String, dynamic>) save;
  final Map<String, dynamic>? existing;

  @override
  State<PipelineBodyOverrideDialog> createState() =>
      _PipelineBodyOverrideDialogState();
}

class _PipelineBodyOverrideDialogState
    extends State<PipelineBodyOverrideDialog> {
  late final TextEditingController _value;
  final _valueFocus = FocusNode();
  late bool _remove;
  late bool _interpretBindings;
  bool _saving = false;
  Failure? _failure;

  bool get _json => widget.bodyType == BodyType.json;
  bool get _canReplace =>
      _json ||
      widget.bodyType == BodyType.raw ||
      widget.bodyType == BodyType.none;

  @override
  void initState() {
    super.initState();
    final existing = widget.existing;
    final editable = existing == null
        ? null
        : const PipelineBodyOverride().editable(existing, widget.bodyType);
    _value = TextEditingController(text: editable?.text ?? (_json ? '{}' : ''));
    _interpretBindings = editable?.interpretBindings ?? true;
    _remove = existing?['operation'] == 'remove' || !_canReplace;
  }

  @override
  void dispose() {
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
    if (!mounted || expression == null) return;
    _value.value = insertPipelineVariable(
      _value.value,
      expression,
      jsonValue: _json,
    );
    _valueFocus.requestFocus();
  }

  Future<void> _save() async {
    const builder = PipelineBodyOverride();
    final Result<Map<String, dynamic>> override;
    if (_remove) {
      override = Result.success(builder.suppress());
    } else if (!_canReplace) {
      override = const Result.failure(
        ValidationFailure(
          'Body replacement is not supported for form-encoded requests.',
        ),
      );
    } else {
      override = _json
          ? builder.json(_value.text, interpretBindings: _interpretBindings)
          : builder.raw(_value.text);
    }
    if (override case Err(:final failure)) {
      setState(() => _failure = failure);
      return;
    }
    setState(() {
      _saving = true;
      _failure = null;
    });
    final Result<void> saved;
    try {
      saved = await widget.save(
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
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_saving,
      child: AlertDialog(
        title: Text(
          widget.existing == null ? 'Add body override' : 'Edit body override',
        ),
        content: SizedBox(
          width: 500,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                DropdownButtonFormField<bool>(
                  initialValue: _remove,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Operation'),
                  items: [
                    if (_canReplace)
                      const DropdownMenuItem(
                        value: false,
                        child: Text('Replace body'),
                      ),
                    const DropdownMenuItem(
                      value: true,
                      child: Text('Remove inherited body'),
                    ),
                  ],
                  onChanged: _saving
                      ? null
                      : (value) => setState(() => _remove = value ?? false),
                ),
                if (!_canReplace)
                  const Text(
                    'Body replacement is not supported for form-encoded requests.',
                  ),
                if (!_remove && _canReplace) ...[
                  if (_json)
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Resolve variables in JSON strings'),
                      value: _interpretBindings,
                      onChanged: _saving
                          ? null
                          : (value) =>
                                setState(() => _interpretBindings = value),
                    ),
                  TextField(
                    controller: _value,
                    focusNode: _valueFocus,
                    enabled: !_saving,
                    minLines: 5,
                    maxLines: 10,
                    decoration: InputDecoration(
                      labelText: _json ? 'JSON body' : 'Raw body',
                      helperText: 'Use variables for secret values.',
                    ),
                  ),
                  if (!_json || _interpretBindings)
                    TextButton.icon(
                      onPressed: _saving ? null : _insertVariable,
                      icon: const Icon(Icons.data_object),
                      label: const Text('Insert variable'),
                    ),
                ],
                if (_failure case final failure?)
                  Text(
                    failure.message,
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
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
            child: Text(_saving ? 'Saving' : 'Save override'),
          ),
        ],
      ),
    );
  }
}
