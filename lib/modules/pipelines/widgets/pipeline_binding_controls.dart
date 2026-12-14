import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_editable_bindings.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_variable_insertion.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_variable_picker.dart';

class PipelineBindingControls extends StatelessWidget {
  const PipelineBindingControls({
    required this.controller,
    required this.focusNode,
    required this.definition,
    required this.stepId,
    required this.pipelineId,
    required this.enabled,
    this.json = false,
    super.key,
  });

  final TextEditingController controller;
  final FocusNode focusNode;
  final PipelineDefinition definition;
  final String stepId;
  final String pipelineId;
  final bool enabled;
  final bool json;

  void _apply(TextEditingValue draft, String expression) {
    if (!enabled || controller.text != draft.text) return;
    controller.value = insertPipelineVariable(
      draft,
      expression,
      jsonValue: json,
    );
    focusNode.requestFocus();
  }

  Future<void> _pick(
    BuildContext context,
    TextEditingValue draft, {
    String? source,
    PipelineReference? reference,
  }) async {
    final expression = await showDialog<String>(
      context: context,
      animationStyle: AppMotion.dialogStyle(context),
      builder: (_) => PipelineVariablePicker(
        definition: definition,
        pipelineId: pipelineId,
        stepId: stepId,
        initialStepId: source ?? reference?.stepId,
        initialReference: reference,
      ),
    );
    if (context.mounted && expression != null) _apply(draft, expression);
  }

  String _label(PipelineReference reference) {
    if (reference.environmentKey case final key?) return 'Environment → $key';
    final source = definition.steps
        .where((step) => step.id == reference.stepId)
        .firstOrNull;
    return '${source?.name ?? "Missing step"} → ${reference.responseField}${pipelinePathSuffix(reference)}';
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<TextEditingValue>(
      valueListenable: controller,
      builder: (context, draft, _) {
        final selection = draft.selection;
        final cursor = selection.end;
        final open = selection.isValid && selection.isCollapsed && cursor >= 2
            ? draft.text.lastIndexOf('{{', cursor - 2)
            : -1;
        final partial = open < 0
            ? null
            : draft.text.substring(open + 2, cursor);
        final completing =
            partial != null && !partial.contains(RegExp(r'[{}"]'));
        final replacement = completing
            ? draft.copyWith(
                selection: TextSelection(
                  baseOffset: open,
                  extentOffset: draft.text.startsWith('}}', cursor)
                      ? cursor + 2
                      : cursor,
                ),
              )
            : draft;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextButton.icon(
              onPressed: enabled
                  ? () => _pick(
                      context,
                      controller.value == draft
                          ? replacement
                          : controller.value,
                    )
                  : null,
              icon: const Icon(Icons.data_object),
              label: const Text('Insert variable'),
            ),
            if (completing && enabled)
              _Suggestions(
                query: partial.trim().toLowerCase(),
                steps: earlierPipelineSteps(definition, stepId),
                onVariable: (key) =>
                    _apply(replacement, '{{env[${jsonEncode(key)}]}}'),
                onStep: (id) => _pick(context, replacement, source: id),
              ),
            Wrap(
              spacing: 6,
              children: [
                for (final binding in editablePipelineBindings(
                  draft.text,
                  json: json,
                ).take(24))
                  Builder(
                    builder: (context) {
                      final range = TextSelection(
                        baseOffset: binding.start,
                        extentOffset: binding.end,
                      );
                      return InputChip(
                        label: Text(
                          _label(binding.reference),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        tooltip:
                            'Edit ${draft.text.substring(binding.start, binding.end)}',
                        deleteButtonTooltipMessage: 'Clear binding',
                        onPressed: enabled
                            ? () => _pick(
                                context,
                                draft.copyWith(selection: range),
                                reference: binding.reference,
                              )
                            : null,
                        onDeleted: enabled
                            ? () {
                                if (controller.text != draft.text) return;
                                controller.value = draft
                                    .replaced(range, '')
                                    .copyWith(
                                      selection: TextSelection.collapsed(
                                        offset: range.start,
                                      ),
                                    );
                                focusNode.requestFocus();
                              }
                            : null,
                      );
                    },
                  ),
              ],
            ),
          ],
        );
      },
    );
  }
}

class _Suggestions extends ConsumerWidget {
  const _Suggestions({
    required this.query,
    required this.steps,
    required this.onVariable,
    required this.onStep,
  });
  final String query;
  final Iterable<PipelineStep> steps;
  final ValueChanged<String> onVariable;
  final ValueChanged<String> onStep;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = ref.watch(activeEnvironmentIdProvider);
    final environment = id == null
        ? null
        : ref
              .watch(environmentsProvider)
              .asData
              ?.value
              .where((item) => item.id == id)
              .firstOrNull;
    return Wrap(
      spacing: 6,
      children: [
        if (environment != null && !query.startsWith('steps.'))
          for (final entry in availablePipelineVariables(
            environment,
            query.replaceFirst(RegExp(r'^env\.'), ''),
          ).take(4))
            ActionChip(
              label: Text(
                'env.${entry.key}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              onPressed: () => onVariable(entry.key),
            ),
        if (!query.startsWith('env.'))
          for (final step
              in steps
                  .where((step) {
                    final search = query.replaceFirst(RegExp(r'^steps\.'), '');
                    return step.name.toLowerCase().contains(search) ||
                        step.id.toLowerCase().contains(search);
                  })
                  .take(4))
            ActionChip(
              label: Text(
                'Step · ${step.name}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              onPressed: () => onStep(step.id),
            ),
      ],
    );
  }
}
