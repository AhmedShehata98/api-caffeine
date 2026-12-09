import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/method_pill.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_keyed_override_list.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_url_override_section.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_body_override_section.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_assertion_section.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_keyed_override_kind.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_diagnostics_view.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_preview_dialog.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/settings/settings.dart';

class PipelineStepInspector extends ConsumerWidget {
  const PipelineStepInspector({
    required this.workspaceId,
    required this.step,
    required this.onClose,
    required this.onReplace,
    required this.onEditHeader,
    required this.onResetHeader,
    required this.onEditQuery,
    required this.onResetQuery,
    required this.onEditUrl,
    required this.onResetUrl,
    required this.onEditBody,
    required this.onResetBody,
    this.lastRequest,
    this.onEditAssertion,
    this.onRemoveAssertion,
    this.onEditSensitivePaths,
    this.sectionKeys = const {},
    super.key,
  });

  final PipelineStep step;
  final String workspaceId;

  String _authSummary(RequestAuth auth) {
    final (label, kind, key) = switch (auth) {
      NoAuth() => ('None', '', ''),
      BearerAuth() => ('Bearer', 'header', 'Authorization'),
      BasicAuth() => ('Basic', 'header', 'Authorization'),
      ApiKeyAuth(:final name, :final location) => (
        'API key',
        location == ApiKeyLocation.header ? 'header' : 'query',
        name.trim(),
      ),
    };
    final override = step.overrides.where((item) {
      final target = item['target'];
      if (key.isEmpty || target is! Map || target['kind'] != kind) return false;
      final targetKey = target['key'];
      return kind == 'header' && targetKey is String
          ? targetKey.toLowerCase() == key.toLowerCase()
          : targetKey == key;
    }).lastOrNull;
    final status = switch (override?['operation']) {
      'remove' => 'suppressed by pipeline',
      'set' => 'replaced by pipeline',
      _ => 'inherited',
    };
    return 'Auth: $label · $status';
  }

  final VoidCallback onClose;
  final VoidCallback? onReplace;
  final ValueChanged<Map<String, dynamic>?>? onEditHeader;
  final ValueChanged<String>? onResetHeader;
  final ValueChanged<Map<String, dynamic>?>? onEditQuery;
  final ValueChanged<String>? onResetQuery;
  final ValueChanged<Map<String, dynamic>?>? onEditUrl;
  final VoidCallback? onResetUrl;
  final void Function(Map<String, dynamic>?, BodyType)? onEditBody;
  final VoidCallback? onResetBody;
  final PipelineRequestDiagnostics? lastRequest;
  final ValueChanged<Map<String, dynamic>?>? onEditAssertion;
  final ValueChanged<String>? onRemoveAssertion;
  final VoidCallback? onEditSensitivePaths;
  final Map<PipelinePreflightTarget, GlobalKey> sectionKeys;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scheme = Theme.of(context).colorScheme;
    final requests = ref.watch(savedRequestsProvider);
    final defaultTimeout = ref.watch(
      settingsProvider.select((settings) => settings.timeoutSeconds),
    );
    return Container(
      decoration: BoxDecoration(
        border: Border(left: BorderSide(color: scheme.outlineVariant)),
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Step details',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
                IconButton(
                  tooltip: 'Close step details',
                  onPressed: onClose,
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              step.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            Row(
              key: sectionKeys[PipelinePreflightTarget.timeout],
              children: [
                Expanded(
                  child: Text(
                    step.enabled ? 'Enabled' : 'Disabled',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Tooltip(
                    message: step.timeoutMs == null
                        ? 'Default timeout: $defaultTimeout seconds'
                        : 'Step timeout: ${step.timeoutMs} milliseconds',
                    child: Text(
                      step.timeoutMs == null
                          ? '$defaultTimeout s · default'
                          : '${step.timeoutMs} ms',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.lg),
            Text(
              'Saved request',
              key: sectionKeys[PipelinePreflightTarget.request],
              style: Theme.of(context).textTheme.labelLarge,
            ),
            const SizedBox(height: AppSpacing.sm),
            requests.when(
              loading: () => const LinearProgressIndicator(),
              error: (error, _) => Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    error is Failure
                        ? error.message
                        : 'Could not load requests.',
                  ),
                  TextButton(
                    onPressed: () => ref.invalidate(savedRequestsProvider),
                    child: const Text('Retry'),
                  ),
                ],
              ),
              data: (requests) {
                final request = requests
                    .where((request) => request.id == step.requestId)
                    .firstOrNull;
                if (request == null) {
                  return Text(
                    'Request is missing or inaccessible.',
                    style: TextStyle(color: scheme.error),
                  );
                }
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      request.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Row(
                      children: [
                        MethodPill(method: request.draft.method.label),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Text(
                            const PipelineRequestDiagnosticsBuilder()
                                .savedDestination(request.draft.url),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      _authSummary(request.draft.auth),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    Text(
                      'Body type: ${request.draft.body.type.label} · saved request',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    Text(
                      'Saved headers: ${request.draft.headers.where((header) => header.enabled).length} · values hidden',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      !request.draft.responseSchemaEnabled
                          ? 'Schema validation: Disabled · inherited'
                          : request.draft.responseSchemaSource.trim().isEmpty
                          ? 'Schema validation: Enabled · empty schema'
                          : 'Schema validation: Enabled · inherited',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    TextButton.icon(
                      onPressed: () {
                        ref
                            .read(requestTabsProvider.notifier)
                            .openSaved(request);
                        context.go(requestPath);
                      },
                      icon: const Icon(Icons.open_in_new, size: 18),
                      label: const Text('Open original request'),
                    ),
                    TextButton.icon(
                      onPressed: () => showDialog<void>(
                        context: context,
                        builder: (_) => PipelineRequestPreviewDialog(
                          workspaceId: workspaceId,
                          step: step,
                          draft: request.draft,
                        ),
                      ),
                      icon: const Icon(Icons.preview_outlined, size: 18),
                      label: const Text('Preview request'),
                    ),
                  ],
                );
              },
            ),
            TextButton.icon(
              onPressed: onReplace,
              icon: const Icon(Icons.swap_horiz, size: 18),
              label: const Text('Replace request'),
            ),
            if (lastRequest case final request?)
              ExpansionTile(
                tilePadding: EdgeInsets.zero,
                childrenPadding: const EdgeInsets.only(bottom: AppSpacing.md),
                title: const Text(
                  'Latest prepared request',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                children: [PipelineRequestDiagnosticsView(request: request)],
              )
            else
              const Text('Effective request available after execution.'),
            const SizedBox(height: AppSpacing.lg),
            PipelineKeyedOverrideList(
              key: sectionKeys[PipelinePreflightTarget.header],
              step: step,
              kind: PipelineKeyedOverrideKind.header,
              onEdit: onEditHeader,
              onReset: onResetHeader,
            ),
            PipelineKeyedOverrideList(
              key: sectionKeys[PipelinePreflightTarget.query],
              step: step,
              kind: PipelineKeyedOverrideKind.query,
              onEdit: onEditQuery,
              onReset: onResetQuery,
            ),
            PipelineUrlOverrideSection(
              key: sectionKeys[PipelinePreflightTarget.url],
              step: step,
              onEdit: onEditUrl,
              onReset: onResetUrl,
            ),
            PipelineBodyOverrideSection(
              key: sectionKeys[PipelinePreflightTarget.body],
              step: step,
              onEdit: onEditBody,
              onReset: onResetBody,
            ),
            PipelineAssertionSection(
              key: sectionKeys[PipelinePreflightTarget.assertions],
              step: step,
              onEdit: onEditAssertion,
              onRemove: onRemoveAssertion,
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              'Sensitive response paths',
              style: Theme.of(context).textTheme.labelLarge,
            ),
            Text('${step.sensitivePaths.length} marked'),
            TextButton.icon(
              onPressed: onEditSensitivePaths,
              icon: const Icon(Icons.visibility_off_outlined),
              label: const Text('Edit sensitive paths'),
            ),
            const SizedBox(height: AppSpacing.lg),
            Text(
              'Failure policy: Stop and skip later steps',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            Text(
              'The pipeline uses the saved request configuration.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }
}
