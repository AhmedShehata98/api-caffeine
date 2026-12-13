import 'package:flutter/material.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';

/// Displays only the protected, bounded diagnostics produced by the runner.
class PipelineRequestDiagnosticsView extends StatelessWidget {
  const PipelineRequestDiagnosticsView({required this.request, super.key});
  final PipelineRequestDiagnostics request;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      const Text('Request (sensitive values hidden)'),
      SelectableText('${request.method} ${request.destination}'),
      Text(
        '${request.headerCount} headers · ${request.hasBody ? 'Body present' : 'No body'}',
      ),
      if (request.headerNames.isNotEmpty)
        Text(
          'Header names: ${request.headerNames.join(', ')}',
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
      if (request.queryNames.isNotEmpty)
        Text(
          'Query names: ${request.queryNames.join(', ')}',
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
      if (request.repeatedQueryTotal case final count?)
        Text('$count query parameters including repeated names'),
      if (request.bodyFormat case final format?)
        Text('Body format: ${format.label}'),
      if (request.bodyPreview case final body?) ...[
        const Text('Request JSON preview (redacted where detected)'),
        SelectableText(body),
      ] else if (request.bodyHidden)
        const Text('Body preview hidden because the request is sensitive.')
      else if (request.bodyOverPreviewLimit)
        const Text('Body exceeds the preview limits.')
      else if (request.invalidJson)
        const Text('Body preview unavailable because the JSON is invalid.')
      else if (request.hasBody)
        const Text('Body preview unavailable.'),
    ],
  );
}
