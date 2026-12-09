import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class PipelineBodyOverrideSection extends ConsumerWidget {
  const PipelineBodyOverrideSection({
    required this.step,
    required this.onEdit,
    required this.onReset,
    super.key,
  });
  final PipelineStep step;
  final void Function(Map<String, dynamic>?, BodyType)? onEdit;
  final VoidCallback? onReset;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final requests = ref.watch(savedRequestsProvider).asData?.value;
    final request = requests
        ?.where((request) => request.id == step.requestId)
        .firstOrNull;
    final overrides = step.overrides.where((item) {
      final target = item['target'];
      return target is Map && target['kind'] == 'body';
    });
    final current = overrides.lastOrNull;
    final type = request?.draft.body.type;
    final format = current?['bodyFormat'];
    final editable =
        type != null &&
        (current == null ||
            current['operation'] == 'remove' ||
            (format == 'json' && type == BodyType.json) ||
            (format == 'raw' &&
                (type == BodyType.raw || type == BodyType.none)));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Body', style: Theme.of(context).textTheme.labelLarge),
                  Text(
                    current == null
                        ? 'Inherited'
                        : current['operation'] == 'remove'
                        ? 'Removed'
                        : 'Overridden',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            IconButton(
              tooltip: current == null
                  ? 'Add body override'
                  : 'Edit body override',
              onPressed: editable && onEdit != null
                  ? () => onEdit!(current, type)
                  : null,
              icon: Icon(current == null ? Icons.add : Icons.edit_outlined),
            ),
            if (current != null)
              IconButton(
                tooltip: 'Reset body override',
                onPressed: onReset,
                icon: const Icon(Icons.restore),
              ),
          ],
        ),
        if (current != null && type != null && !editable)
          const Text(
            'This body override cannot be edited for the current request type. Reset it to continue.',
          ),
      ],
    );
  }
}
