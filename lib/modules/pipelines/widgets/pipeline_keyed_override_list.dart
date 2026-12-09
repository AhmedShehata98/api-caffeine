import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_keyed_override_kind.dart';

class PipelineKeyedOverrideList extends StatelessWidget {
  const PipelineKeyedOverrideList({
    required this.step,
    required this.kind,
    required this.onEdit,
    required this.onReset,
    super.key,
  });
  final PipelineStep step;
  final PipelineKeyedOverrideKind kind;
  final ValueChanged<Map<String, dynamic>?>? onEdit;
  final ValueChanged<String>? onReset;

  @override
  Widget build(BuildContext context) {
    final overrides = step.overrides.where((item) {
      final target = item['target'];
      return target is Map &&
          target['kind'] == kind.name &&
          target['key'] is String;
    }).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                kind == PipelineKeyedOverrideKind.header
                    ? 'Header overrides'
                    : 'Query overrides',
                style: Theme.of(context).textTheme.labelLarge,
              ),
            ),
            IconButton(
              tooltip: 'Add ${kind.name} override',
              onPressed: onEdit == null ? null : () => onEdit!(null),
              icon: const Icon(Icons.add),
            ),
          ],
        ),
        if (overrides.isEmpty)
          Text(
            kind == PipelineKeyedOverrideKind.header
                ? 'Headers inherited from the saved request.'
                : 'Query parameters inherited from the saved request.',
          ),
        for (final override in overrides)
          _OverrideRow(
            entry: override,
            kind: kind,
            onEdit: onEdit,
            onReset: onReset,
          ),
        const SizedBox(height: AppSpacing.sm),
      ],
    );
  }
}

class _OverrideRow extends StatelessWidget {
  const _OverrideRow({
    required this.entry,
    required this.kind,
    required this.onEdit,
    required this.onReset,
  });
  final Map<String, dynamic> entry;
  final PipelineKeyedOverrideKind kind;
  final ValueChanged<Map<String, dynamic>?>? onEdit;
  final ValueChanged<String>? onReset;

  @override
  Widget build(BuildContext context) {
    final name = (entry['target'] as Map)['key'] as String;
    final value = entry['value'];
    final editable =
        entry['operation'] == 'remove' ||
        (entry['operation'] == 'set' &&
            value is Map &&
            value['kind'] == 'template' &&
            value['text'] is String);
    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(name, maxLines: 1, overflow: TextOverflow.ellipsis),
              Text(
                entry['operation'] == 'remove' ? 'Removed' : 'Overridden',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
        ),
        IconButton(
          tooltip: kind == PipelineKeyedOverrideKind.header
              ? 'Edit $name override'
              : 'Edit $name query override',
          onPressed: !editable || onEdit == null ? null : () => onEdit!(entry),
          icon: const Icon(Icons.edit_outlined),
        ),
        IconButton(
          tooltip: kind == PipelineKeyedOverrideKind.header
              ? 'Reset $name override'
              : 'Reset $name query override',
          onPressed: onReset == null ? null : () => onReset!(name),
          icon: const Icon(Icons.restore),
        ),
      ],
    );
  }
}
