import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_schema_fields.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sample_fields.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_providers.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class PipelineVariablePicker extends ConsumerStatefulWidget {
  const PipelineVariablePicker({
    required this.definition,
    required this.pipelineId,
    required this.stepId,
    super.key,
  });
  final PipelineDefinition definition;
  final String pipelineId;
  final String stepId;

  @override
  ConsumerState<PipelineVariablePicker> createState() =>
      _PipelineVariablePickerState();
}

class _PipelineVariablePickerState
    extends ConsumerState<PipelineVariablePicker> {
  final _path = TextEditingController();
  String? _stepId;
  String _field = 'body';
  String _query = '';
  String? _error;

  @override
  void dispose() {
    _path.dispose();
    super.dispose();
  }

  void _insertStep() {
    final step = _stepId;
    if (step == null) return;
    final suffix = _field == 'body' || _field == 'headers'
        ? _path.text.trim()
        : '';
    final expression = '{{steps[${jsonEncode(step)}].response.$_field$suffix}}';
    try {
      const PipelineExpressionParser().parse(expression);
      Navigator.pop(context, expression);
    } on FormatException {
      setState(
        () => _error = 'Enter a valid path, such as .token or ["token"].',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final index = widget.definition.steps.indexWhere(
      (step) => step.id == widget.stepId,
    );
    final idCounts = <String, int>{};
    for (final step in widget.definition.steps) {
      idCounts.update(step.id, (count) => count + 1, ifAbsent: () => 1);
    }
    final requests = ref.watch(savedRequestsProvider);
    final requestsById = {
      for (final request in requests.asData?.value ?? <SavedRequest>[])
        request.id: request,
    };
    final earlier = index < 0
        ? <PipelineStep>[]
        : widget.definition.steps
              .take(index)
              .where(
                (step) =>
                    step.enabled &&
                    idCounts[step.id] == 1 &&
                    (step.name.toLowerCase().contains(_query) ||
                        (requestsById[step.requestId]?.draft.method.label
                                .toLowerCase()
                                .contains(_query) ??
                            false)),
              )
              .toList();
    final environmentId = ref.watch(activeEnvironmentIdProvider);
    final environments = environmentId == null
        ? null
        : ref.watch(environmentsProvider);
    final sourceStep = earlier.where((step) => step.id == _stepId).firstOrNull;
    final sourceRequest = requestsById[sourceStep?.requestId];
    final schemaFields = sourceRequest == null
        ? <PipelineSchemaField>[]
        : pipelineSchemaFields(sourceRequest.draft.responseSchemaSource);
    final run = ref.read(pipelineRunControllerProvider);
    final sampleFields =
        run.pipelineId == widget.pipelineId && sourceStep != null
        ? pipelineSampleFields(run.steps[sourceStep.id]?.responsePreview)
        : <PipelineSampleField>[];
    return AlertDialog(
      title: const Text('Insert variable'),
      content: SizedBox(
        width: 440,
        height: 400,
        child: ListView(
          children: [
            TextField(
              decoration: const InputDecoration(
                labelText: 'Search variables and steps',
                prefixIcon: Icon(Icons.search),
              ),
              onChanged: (query) => setState(() {
                _query = query.trim().toLowerCase();
                _stepId = null;
                _path.clear();
                _error = null;
              }),
            ),
            const SizedBox(height: AppSpacing.lg),
            Text(
              'Environment variables',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            if (environmentId == null)
              const Text('Select an environment to see its variables.')
            else if (environments!.isLoading)
              const LinearProgressIndicator()
            else if (environments.hasError) ...[
              Text(
                environments.error is Failure
                    ? (environments.error as Failure).message
                    : 'Could not load environments.',
              ),
              TextButton(
                onPressed: () => ref.invalidate(environmentsProvider),
                child: const Text('Retry'),
              ),
            ] else
              _EnvironmentVariables(
                query: _query,
                environment: environments.requireValue
                    .where((environment) => environment.id == environmentId)
                    .firstOrNull,
              ),
            const SizedBox(height: AppSpacing.lg),
            Text(
              'Earlier step response',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            if (earlier.isEmpty)
              Text(
                _query.isEmpty
                    ? 'No earlier enabled steps.'
                    : 'No matching earlier steps.',
              )
            else ...[
              DropdownButtonFormField<String>(
                key: ValueKey(_query),
                initialValue: earlier.any((step) => step.id == _stepId)
                    ? _stepId
                    : null,
                decoration: const InputDecoration(labelText: 'Source step'),
                isExpanded: true,
                items: [
                  for (final step in earlier)
                    DropdownMenuItem(
                      value: step.id,
                      child: Text(
                        step.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
                onChanged: (value) => setState(() {
                  if (_stepId != value) _path.clear();
                  _stepId = value;
                  _error = null;
                }),
              ),
              const SizedBox(height: AppSpacing.sm),
              DropdownButtonFormField<String>(
                initialValue: _field,
                decoration: const InputDecoration(labelText: 'Response field'),
                items: const [
                  DropdownMenuItem(value: 'body', child: Text('JSON body')),
                  DropdownMenuItem(value: 'headers', child: Text('Headers')),
                  DropdownMenuItem(value: 'status', child: Text('Status')),
                  DropdownMenuItem(value: 'text', child: Text('Text')),
                ],
                onChanged: (value) => setState(() {
                  final field = value ?? 'body';
                  if (_field != field) _path.clear();
                  _field = field;
                  _error = null;
                }),
              ),
              if (_field == 'body' || _field == 'headers') ...[
                if (_field == 'body' && sampleFields.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.sm),
                  DropdownButtonFormField<String>(
                    key: ValueKey('sample:$_stepId:${_path.text}'),
                    initialValue:
                        sampleFields.any((field) => field.path == _path.text)
                        ? _path.text
                        : null,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Sampled field',
                    ),
                    items: [
                      for (final field in sampleFields)
                        DropdownMenuItem(
                          value: field.path,
                          child: Text(
                            '${field.path} · ${field.type}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: (value) => setState(() {
                      if (value != null) _path.text = value;
                      _error = null;
                    }),
                  ),
                  const Text('Latest run sample · values masked.'),
                ],
                if (_field == 'body' && schemaFields.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.sm),
                  DropdownButtonFormField<String>(
                    key: ValueKey('$_stepId:${_path.text}'),
                    initialValue:
                        schemaFields.any((field) => field.path == _path.text)
                        ? _path.text
                        : null,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Schema-defined field',
                    ),
                    items: [
                      for (final field in schemaFields)
                        DropdownMenuItem(
                          value: field.path,
                          child: Text(
                            '${field.path} · ${field.type}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: (value) => setState(() {
                      if (value != null) _path.text = value;
                      _error = null;
                    }),
                  ),
                ],
                const SizedBox(height: AppSpacing.sm),
                TextField(
                  controller: _path,
                  onChanged: (_) => setState(() => _error = null),
                  decoration: InputDecoration(
                    labelText: 'Optional path',
                    hintText: '.token or ["token"]',
                    errorText: _error,
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.sm),
              if (sampleFields.isEmpty)
                const Text('Response values are available after execution.'),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  onPressed: _stepId == null ? null : _insertStep,
                  child: const Text('Insert step reference'),
                ),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
      ],
    );
  }
}

class _EnvironmentVariables extends StatelessWidget {
  const _EnvironmentVariables({required this.environment, required this.query});
  final Environment? environment;
  final String query;

  @override
  Widget build(BuildContext context) {
    final selected = environment;
    if (selected == null) {
      return const Text('Selected environment is missing or inaccessible.');
    }
    final keys = <String, bool>{
      for (final variable in selected.variables)
        if (variable.enabled &&
            !variable.missingOnDevice &&
            variable.key.trim().isNotEmpty)
          variable.key.trim(): variable.secret,
    };
    final valid = keys.entries.where((entry) {
      if (!entry.key.toLowerCase().contains(query)) return false;
      try {
        const PipelineExpressionParser().parse(
          '{{env[${jsonEncode(entry.key)}]}}',
        );
        return true;
      } on FormatException {
        return false;
      }
    }).toList();
    if (valid.isEmpty) {
      return Text(
        query.isEmpty ? 'No available variables.' : 'No matching variables.',
      );
    }
    return Column(
      children: [
        for (final entry in valid)
          ListTile(
            dense: true,
            title: Text(
              entry.key,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            subtitle: entry.value ? const Text('Secret') : null,
            trailing: const Icon(Icons.add),
            onTap: () =>
                Navigator.pop(context, '{{env[${jsonEncode(entry.key)}]}}'),
          ),
      ],
    );
  }
}
