import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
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
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_settings.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_diagnostics_view.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_preview_dialog.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_schema_fields.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sample_fields.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_outputs_dialog.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/settings/settings.dart';

enum PipelineInspectorTab {
  config('Config', Icons.tune),
  inputs('Inputs', Icons.input_outlined),
  outputs('Outputs', Icons.output_outlined),
  tests('Tests', Icons.fact_check_outlined),
  advanced('Advanced', Icons.settings_outlined);

  const PipelineInspectorTab(this.label, this.icon);
  final String label;
  final IconData icon;

  static PipelineInspectorTab forIssue(PipelinePreflightTarget? target) =>
      switch (target) {
        PipelinePreflightTarget.timeout => advanced,
        PipelinePreflightTarget.assertions => tests,
        PipelinePreflightTarget.request || null => config,
        PipelinePreflightTarget.url ||
        PipelinePreflightTarget.header ||
        PipelinePreflightTarget.query ||
        PipelinePreflightTarget.body => inputs,
      };
}

class PipelineStepInspector extends ConsumerWidget {
  const PipelineStepInspector({
    required this.workspaceId,
    required this.tabs,
    required this.step,
    required this.onClose,
    required this.onRename,
    required this.onTimeout,
    required this.onToggle,
    required this.onRemove,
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
    this.lastResponse,
    this.onEditAssertion,
    this.onRemoveAssertion,
    this.onEditSensitivePaths,
    this.sectionKeys = const {},
    super.key,
  });

  final PipelineStep step;
  final String workspaceId;
  final TabController tabs;

  final VoidCallback onClose;
  final VoidCallback? onRename;
  final VoidCallback? onTimeout;
  final VoidCallback? onToggle;
  final VoidCallback? onRemove;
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
  final PipelineResponsePreview? lastResponse;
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
      child: Column(
        children: [
          TabBar(
            controller: tabs,
            labelPadding: EdgeInsets.zero,
            indicatorSize: TabBarIndicatorSize.tab,
            tabs: [
              for (final tab in PipelineInspectorTab.values)
                Tab(
                  icon: Tooltip(
                    message: tab.label,
                    excludeFromSemantics: true,
                    child: Icon(tab.icon, size: 20, semanticLabel: tab.label),
                  ),
                ),
            ],
          ),
          Expanded(
            child: ListenableBuilder(
              listenable: tabs,
              builder: (context, _) {
                final tab = PipelineInspectorTab.values[tabs.index];
                return _tabContent(context, ref, tab, requests, defaultTimeout);
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _tabContent(
    BuildContext context,
    WidgetRef ref,
    PipelineInspectorTab tab,
    AsyncValue<List<SavedRequest>> requests,
    int defaultTimeout,
  ) {
    return SingleChildScrollView(
      key: ValueKey((step.id, tab)),
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Step details',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
              ),
              Semantics(
                liveRegion: true,
                child: Text(
                  tab.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelLarge,
                ),
              ),
              IconButton(
                tooltip: 'Close step details',
                onPressed: onClose,
                icon: const Icon(Icons.close),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Row(
            children: [
              Expanded(
                child: Text(
                  step.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.titleSmall,
                ),
              ),
              IconButton(
                tooltip: 'Rename step',
                onPressed: onRename,
                icon: const Icon(Icons.edit_outlined, size: 18),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),

          ...switch (tab) {
            PipelineInspectorTab.config => [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      step.enabled ? 'Enabled' : 'Disabled',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  IconButton(
                    tooltip: step.enabled ? 'Disable step' : 'Enable step',
                    onPressed: onToggle,
                    icon: Icon(
                      step.enabled
                          ? Icons.toggle_on
                          : Icons.toggle_off_outlined,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.lg),
              _section(
                PipelinePreflightTarget.request,
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Saved request',
                      style: Theme.of(context).textTheme.labelLarge,
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    _savedRequest(context, ref, requests),
                    TextButton.icon(
                      onPressed: onReplace,
                      icon: const Icon(Icons.swap_horiz, size: 18),
                      label: const Text('Replace request'),
                    ),
                  ],
                ),
              ),
              if (lastRequest case final request?)
                ExpansionTile(
                  expansionAnimationStyle: AppMotion.expansionStyle(context),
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
              Text(
                'The pipeline uses the saved request configuration.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            PipelineInspectorTab.inputs => [
              _section(
                PipelinePreflightTarget.header,
                PipelineKeyedOverrideList(
                  step: step,
                  kind: PipelineKeyedOverrideKind.header,
                  onEdit: onEditHeader,
                  onReset: onResetHeader,
                ),
              ),
              _section(
                PipelinePreflightTarget.query,
                PipelineKeyedOverrideList(
                  step: step,
                  kind: PipelineKeyedOverrideKind.query,
                  onEdit: onEditQuery,
                  onReset: onResetQuery,
                ),
              ),
              _section(
                PipelinePreflightTarget.url,
                PipelineUrlOverrideSection(
                  step: step,
                  onEdit: onEditUrl,
                  onReset: onResetUrl,
                ),
              ),
              _section(
                PipelinePreflightTarget.body,
                PipelineBodyOverrideSection(
                  step: step,
                  onEdit: onEditBody,
                  onReset: onResetBody,
                ),
              ),
            ],
            PipelineInspectorTab.outputs => [
              TextButton.icon(
                onPressed: step.enabled
                    ? () {
                        final source = requests.asData?.value
                            .where((request) => request.id == step.requestId)
                            .firstOrNull;
                        final fields = pipelineSchemaFields(
                          source?.draft.responseSchemaSource ?? '',
                        );
                        final samples = pipelineSampleFields(lastResponse);
                        showDialog<void>(
                          context: context,
                          animationStyle: AppMotion.dialogStyle(context),
                          builder: (_) => PipelineOutputsDialog(
                            stepId: step.id,
                            schema: fields,
                            samples: samples,
                          ),
                        );
                      }
                    : null,
                icon: const Icon(Icons.output_outlined, size: 18),
                label: const Text('Step outputs'),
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
            ],
            PipelineInspectorTab.tests => [
              _savedRequest(context, ref, requests, schemaOnly: true),
              _section(
                PipelinePreflightTarget.assertions,
                PipelineAssertionSection(
                  step: step,
                  onEdit: onEditAssertion,
                  onRemove: onRemoveAssertion,
                ),
              ),
            ],
            PipelineInspectorTab.advanced => [
              _section(
                PipelinePreflightTarget.timeout,
                _timeout(context, defaultTimeout),
              ),
              const SizedBox(height: AppSpacing.lg),
              Text(
                'Failure policy: Stop and skip later steps',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          },
        ],
      ),
    );
  }

  // Preflight can focus the first available control inside this section.
  Widget _section(PipelinePreflightTarget target, Widget child) => Focus(
    skipTraversal: true,
    child: KeyedSubtree(key: sectionKeys[target], child: child),
  );

  Widget _timeout(BuildContext context, int defaultTimeout) {
    return Row(
      children: [
        Text('Timeout', style: Theme.of(context).textTheme.labelLarge),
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
        IconButton(
          tooltip: 'Set step timeout',
          onPressed: onTimeout,
          icon: const Icon(Icons.timer_outlined, size: 18),
        ),
      ],
    );
  }

  List<Widget> _schema(
    BuildContext context,
    WidgetRef ref,
    SavedRequest request,
  ) => [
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
        ref.read(requestTabsProvider.notifier).openSaved(request);
        context.go(requestPath);
      },
      icon: const Icon(Icons.open_in_new, size: 18),
      label: const Text('Open original request'),
    ),
  ];

  Widget _savedRequest(
    BuildContext context,
    WidgetRef ref,
    AsyncValue<List<SavedRequest>> requests, {
    bool schemaOnly = false,
  }) {
    final scheme = Theme.of(context).colorScheme;
    return requests.when(
      loading: () => const LinearProgressIndicator(),
      error: (error, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(error is Failure ? error.message : 'Could not load requests.'),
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
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Request is missing or inaccessible.',
                style: TextStyle(color: scheme.error),
              ),
              TextButton.icon(
                onPressed: onRemove,
                icon: const Icon(Icons.delete_outline, size: 18),
                label: const Text('Remove step'),
              ),
            ],
          );
        }
        if (schemaOnly) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: _schema(context, ref, request),
          );
        }
        final settings = PipelineInheritedSettings(step, request.draft);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(request.name, maxLines: 1, overflow: TextOverflow.ellipsis),
            const SizedBox(height: AppSpacing.sm),
            Row(
              children: [
                MethodPill(method: request.draft.method.label),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Text(
                    const PipelineRequestDiagnosticsBuilder().savedDestination(
                      request.draft.url,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            Text(
              settings.authSummary,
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
            Tooltip(
              message: 'Content-Type: ${settings.contentTypeSource}',
              child: Text(
                'Content-Type: ${settings.contentTypeSource}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
            Text(
              'Saved headers: ${request.draft.headers.where((header) => header.enabled).length} · values hidden',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            ..._schema(context, ref, request),
            TextButton.icon(
              onPressed: () => showDialog<void>(
                context: context,
                animationStyle: AppMotion.dialogStyle(context),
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
    );
  }
}
