import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:flutter/services.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sample_fields.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_schema_fields.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_field_browser.dart';

/// Only schema and redacted sample metadata enter this dialog.
class PipelineOutputsDialog extends StatefulWidget {
  const PipelineOutputsDialog({
    required this.stepId,
    required this.schema,
    required this.samples,
    super.key,
  });

  final String stepId;
  final List<PipelineSchemaField> schema;
  final List<PipelineSampleField> samples;

  @override
  State<PipelineOutputsDialog> createState() => _PipelineOutputsDialogState();
}

class _PipelineOutputsDialogState extends State<PipelineOutputsDialog> {
  String _path = '';
  String? _feedback;

  Future<void> _copy(String expression, String label) async {
    String feedback;
    try {
      await Clipboard.setData(ClipboardData(text: expression));
      feedback = '$label expression copied.';
    } on PlatformException {
      feedback = 'Could not copy. Select the expression and press Ctrl+C.';
    }
    if (mounted) setState(() => _feedback = feedback);
  }

  void _selectPath(String path) => setState(() {
    _path = path;
    _feedback = null;
  });

  Widget _output(String field, String label) {
    final expression = pipelineResponseExpression(
      widget.stepId,
      field,
      field == 'body' ? _path : '',
    );
    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: Theme.of(context).textTheme.labelLarge),
              SelectableText(expression),
            ],
          ),
        ),
        IconButton(
          tooltip: 'Copy $label expression',
          onPressed: () => _copy(expression, label),
          icon: const Icon(Icons.copy_outlined, size: 18),
        ),
      ],
    );
  }

  Future<void> _browse() async {
    final path = await showDialog<String>(
      context: context,
      animationStyle: AppMotion.dialogStyle(context),
      builder: (_) => PipelineFieldBrowser(
        samples: widget.samples,
        schema: widget.schema,
        selectedPath: _path,
      ),
    );
    if (mounted && path != null) _selectPath(path);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Step outputs'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Semantics(
                liveRegion: true,
                child: Text(
                  _feedback ?? 'Copy an expression to use it in a later step.',
                ),
              ),
              for (final (field, label) in const [
                ('status', 'HTTP status'),
                ('headers', 'Response headers'),
                ('text', 'Response text'),
                ('body', 'JSON body'),
              ]) ...[
                const SizedBox(height: AppSpacing.md),
                _output(field, label),
              ],
              const SizedBox(height: AppSpacing.md),
              if (widget.samples.isEmpty)
                const Text(
                  'No complete JSON sample is available for this step.',
                )
              else
                const Text('Latest run sample · values masked.'),
              if (widget.samples.isNotEmpty || widget.schema.isNotEmpty)
                Wrap(
                  children: [
                    TextButton.icon(
                      onPressed: _browse,
                      icon: const Icon(Icons.account_tree_outlined),
                      label: const Text('Browse response fields'),
                    ),
                    if (_path.isNotEmpty)
                      TextButton(
                        onPressed: () => _selectPath(''),
                        child: const Text('Use entire body'),
                      ),
                  ],
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
      ],
    );
  }
}
