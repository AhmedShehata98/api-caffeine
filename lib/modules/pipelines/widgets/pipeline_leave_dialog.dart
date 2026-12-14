import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_providers.dart';

/// Normal route changes retain drafts. Only guard transitions that end the
/// session, where the in-memory registry can no longer recover those edits.
Future<bool> confirmLeavingPipelines(BuildContext context) async {
  final container = ProviderScope.containerOf(context, listen: false);
  if (!container.read(pipelineDraftRegistryProvider.exists)) return true;
  final registry = container.read(pipelineDraftRegistryProvider);
  if (registry.editing) {
    ScaffoldMessenger.maybeOf(context)?.showSnackBar(
      const SnackBar(
        content: Text('Finish or cancel the open pipeline editor first.'),
      ),
      snackBarAnimationStyle: AppMotion.snackBarStyle(context),
    );
    return false;
  }
  if (registry.pending.isEmpty) return true;

  final confirmed = await registry.trackEditor(
    () => showDialog<bool>(
      context: context,
      animationStyle: AppMotion.dialogStyle(context),
      barrierDismissible: false,
      builder: (_) => const _PipelineLeaveDialog(),
    ),
  );
  return confirmed == true && registry.pending.isEmpty && !registry.editing;
}

class _PipelineLeaveDialog extends ConsumerStatefulWidget {
  const _PipelineLeaveDialog();

  @override
  ConsumerState<_PipelineLeaveDialog> createState() =>
      _PipelineLeaveDialogState();
}

class _PipelineLeaveDialogState extends ConsumerState<_PipelineLeaveDialog> {
  bool _saving = false;

  Future<void> _save() async {
    final registry = ref.read(pipelineDraftRegistryProvider);
    setState(() => _saving = true);
    final results = await Future.wait([
      for (final draft in registry.pending) draft.flush(),
    ]);
    if (!mounted || ModalRoute.of(context)?.isCurrent != true) return;
    if (results.every((result) => result.isSuccess) &&
        registry.pending.isEmpty) {
      Navigator.pop(context, true);
    } else {
      setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final registry = ref.watch(pipelineDraftRegistryProvider);
    return ListenableBuilder(
      listenable: registry,
      builder: (context, _) {
        final drafts = registry.pending;
        final saving = _saving || drafts.any((draft) => draft.saving);
        return AlertDialog(
          title: const Text('Unsaved pipeline changes'),
          content: SizedBox(
            width: 420,
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    drafts.isEmpty ? 'All changes have been saved.' : 'Leaving without saving will discard these local changes.',
                  ),
                  for (final draft in drafts)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        draft.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      subtitle: Semantics(
                        liveRegion: true,
                        child: Text(
                          draft.saving
                              ? 'Saving…'
                              : draft.failure?.message ?? 'Unsaved changes',
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Stay'),
            ),
            if (drafts.isNotEmpty)
              TextButton(
                onPressed: saving
                    ? null
                    : () {
                        for (final draft in drafts) {
                          draft.discard();
                        }
                        ref.invalidate(pipelinesProvider);
                        Navigator.pop(context, true);
                      },
                child: const Text('Discard changes'),
              ),
            FilledButton(
              onPressed: saving
                  ? null
                  : drafts.isEmpty
                  ? () => Navigator.pop(context, true)
                  : _save,
              child: Text(
                saving
                    ? 'Saving…'
                    : drafts.isEmpty
                    ? 'Continue'
                    : drafts.any((draft) => draft.failure != null)
                    ? 'Retry save'
                    : 'Save changes',
              ),
            ),
          ],
        );
      },
    );
  }
}
