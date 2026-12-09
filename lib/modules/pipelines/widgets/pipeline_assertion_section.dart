import 'package:flutter/material.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';

class PipelineAssertionSection extends StatelessWidget {
  const PipelineAssertionSection({
    required this.step,
    required this.onEdit,
    required this.onRemove,
    super.key,
  });
  final PipelineStep step;
  final ValueChanged<Map<String, dynamic>?>? onEdit;
  final ValueChanged<String>? onRemove;

  @override
  Widget build(BuildContext context) {
    final hasStatus = step.assertions.any(
      (a) => a['enabled'] != false && a['source'] == 'status',
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: Text(
                'Assertions',
                style: Theme.of(context).textTheme.labelLarge,
              ),
            ),
            IconButton(
              tooltip: 'Add assertion',
              onPressed: onEdit == null ? null : () => onEdit!(null),
              icon: const Icon(Icons.add),
            ),
          ],
        ),
        if (!hasStatus) const Text('Default: status 200–299'),
        for (final assertion in step.assertions)
          Builder(
            builder: (context) {
              final valid = const PipelineAssertions().isValid({
                ...assertion,
                'enabled': true,
              });
              final id = assertion['id'];
              final label = !valid
                  ? 'Unsupported assertion'
                  : assertion['source'] == 'status'
                  ? 'Status ${assertion['operator'] == 'in_range' ? 'in range' : 'equals'}'
                  : 'JSON ${assertion['operator'] == 'exists' ? 'exists' : 'equals'}';
              return Row(
                children: [
                  Expanded(
                    child: Text(
                      '$label${assertion['enabled'] == false ? ' (disabled)' : ''}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  IconButton(
                    tooltip: 'Edit assertion',
                    onPressed: valid && onEdit != null
                        ? () => onEdit!(assertion)
                        : null,
                    icon: const Icon(Icons.edit_outlined),
                  ),
                  IconButton(
                    tooltip: 'Remove assertion',
                    onPressed: id is String && onRemove != null
                        ? () => onRemove!(id)
                        : null,
                    icon: const Icon(Icons.delete_outline),
                  ),
                ],
              );
            },
          ),
      ],
    );
  }
}
