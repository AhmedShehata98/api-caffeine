import 'package:flutter/material.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';

class PipelineUrlOverrideSection extends StatelessWidget {
  const PipelineUrlOverrideSection({
    required this.step,
    required this.onEdit,
    required this.onReset,
    super.key,
  });
  final PipelineStep step;
  final ValueChanged<Map<String, dynamic>?>? onEdit;
  final VoidCallback? onReset;

  @override
  Widget build(BuildContext context) {
    final overrides = step.overrides.where((item) {
      final target = item['target'];
      return target is Map && target['kind'] == 'url';
    });
    final current = overrides.lastOrNull;
    final value = current?['value'];
    final editable =
        current == null ||
        (current['operation'] == 'set' &&
            value is Map &&
            value['kind'] == 'template' &&
            value['text'] is String);
    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('URL', style: Theme.of(context).textTheme.labelLarge),
              Text(
                current == null ? 'Inherited' : 'Overridden',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ],
          ),
        ),
        IconButton(
          tooltip: current == null ? 'Add URL override' : 'Edit URL override',
          onPressed: editable && onEdit != null ? () => onEdit!(current) : null,
          icon: Icon(current == null ? Icons.add : Icons.edit_outlined),
        ),
        if (current != null)
          IconButton(
            tooltip: 'Reset URL override',
            onPressed: onReset,
            icon: const Icon(Icons.restore),
          ),
      ],
    );
  }
}
