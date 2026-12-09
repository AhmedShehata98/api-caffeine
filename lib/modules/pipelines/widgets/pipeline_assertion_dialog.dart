import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertion_draft.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';

class PipelineAssertionDialog extends StatefulWidget {
  const PipelineAssertionDialog({required this.save, this.existing, super.key});

  final Map<String, dynamic>? existing;
  final Future<Result<void>> Function(Map<String, dynamic>) save;

  @override
  State<PipelineAssertionDialog> createState() =>
      _PipelineAssertionDialogState();
}

class _PipelineAssertionDialogState extends State<PipelineAssertionDialog> {
  late final String _id;
  late String _source;
  late String _operator;
  late bool _enabled;
  late final TextEditingController _path;
  late final TextEditingController _expected;
  late final TextEditingController _maximum;
  bool _saving = false;
  Failure? _failure;

  @override
  void initState() {
    super.initState();
    final existing = widget.existing;
    _id = existing?['id'] as String? ?? PipelineStepEditor().newAssertionId();
    _source = existing?['source'] as String? ?? 'status';
    _operator = existing?['operator'] as String? ?? 'equals';
    _enabled = existing?['enabled'] != false;
    _path = TextEditingController(text: existing?['path'] as String? ?? r'$');
    final value = existing?['expected'];
    _expected = TextEditingController(
      text: _source == 'body'
          ? (existing != null && existing.containsKey('expected')
                ? jsonEncode(value)
                : 'null')
          : (value is Map ? '${value['min']}' : '${value ?? 200}'),
    );
    _maximum = TextEditingController(
      text: value is Map ? '${value['max']}' : '299',
    );
  }

  @override
  void dispose() {
    _path.dispose();
    _expected.dispose();
    _maximum.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final result = const PipelineAssertionDraft().build(
      id: _id,
      source: _source,
      operator: _operator,
      enabled: _enabled,
      path: _path.text,
      expected: _expected.text,
      maximum: _maximum.text,
    );
    if (result case Err(:final failure)) {
      setState(() => _failure = failure);
      return;
    }
    setState(() {
      _saving = true;
      _failure = null;
    });
    Result<void> saved;
    try {
      saved = await widget.save(result.valueOrNull!);
    } on Failure catch (failure) {
      saved = Result.failure(failure);
    } on Object {
      saved = const Result.failure(
        UnexpectedFailure('Could not save assertion.'),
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
      title: Text(widget.existing == null ? 'Add assertion' : 'Edit assertion'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              DropdownButtonFormField<String>(
                initialValue: _source,
                decoration: const InputDecoration(labelText: 'Response'),
                items: const [
                  DropdownMenuItem(value: 'status', child: Text('Status code')),
                  DropdownMenuItem(value: 'body', child: Text('JSON body')),
                ],
                onChanged: _saving
                    ? null
                    : (value) => setState(() {
                        _source = value!;
                        _operator = 'equals';
                        _expected.text = _source == 'status' ? '200' : 'null';
                      }),
              ),
              DropdownButtonFormField<String>(
                key: ValueKey(_source),
                initialValue: _operator,
                decoration: const InputDecoration(labelText: 'Check'),
                items: [
                  const DropdownMenuItem(
                    value: 'equals',
                    child: Text('Equals'),
                  ),
                  if (_source == 'status')
                    const DropdownMenuItem(
                      value: 'in_range',
                      child: Text('In range'),
                    )
                  else
                    const DropdownMenuItem(
                      value: 'exists',
                      child: Text('Exists'),
                    ),
                ],
                onChanged: _saving
                    ? null
                    : (value) => setState(() => _operator = value!),
              ),
              if (_source == 'body')
                TextField(
                  controller: _path,
                  enabled: !_saving,
                  decoration: const InputDecoration(
                    labelText: 'JSON path',
                    hintText: r'$.data.id',
                  ),
                ),
              if (_operator != 'exists')
                TextField(
                  controller: _expected,
                  enabled: !_saving,
                  minLines: 1,
                  maxLines: _source == 'body' ? 4 : 1,
                  decoration: InputDecoration(
                    labelText: _source == 'body'
                        ? 'Expected JSON value'
                        : (_operator == 'in_range'
                              ? 'Minimum status'
                              : 'Expected status'),
                  ),
                ),
              if (_operator == 'in_range')
                TextField(
                  controller: _maximum,
                  enabled: !_saving,
                  decoration: const InputDecoration(
                    labelText: 'Maximum status',
                  ),
                ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Enabled'),
                value: _enabled,
                onChanged: _saving
                    ? null
                    : (value) => setState(() => _enabled = value),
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
          child: Text(_saving ? 'Saving' : 'Save assertion'),
        ),
      ],
    ),
  );
}
