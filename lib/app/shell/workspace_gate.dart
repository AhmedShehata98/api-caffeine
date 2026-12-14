import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:api_caffeine/core/ui/widgets/skeleton_placeholder.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/workspaces/workspaces.dart';

/// Shows [child] once the guest session and default workspace are ready;
/// otherwise a loading or error state with a retry button.
class WorkspaceGate extends ConsumerWidget {
  const WorkspaceGate({required this.child, super.key});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final workspace = ref.watch(currentWorkspaceProvider);
    return workspace.when(
      data: (_) => child,
      loading: () =>
          const Center(child: SkeletonPlaceholder(label: 'Loading workspace')),
      error: (error, _) => MotionReveal(
        child: _LoadError(
          message: error is Failure
              ? error.message
              : const UnexpectedFailure().message,
          onRetry: () {
            if (ref.read(sessionProvider).hasError) {
              ref.invalidate(sessionProvider);
            } else {
              ref.invalidate(currentWorkspaceProvider);
            }
          },
        ),
      ),
    );
  }
}

class _LoadError extends StatelessWidget {
  const _LoadError({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            Icons.cloud_off_outlined,
            size: 40,
            color: theme.colorScheme.error,
          ),
          const SizedBox(height: AppSpacing.md),
          Text(
            message,
            style: theme.textTheme.bodyMedium,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: AppSpacing.md),
          FilledButton(onPressed: onRetry, child: const Text('Retry')),
        ],
      ),
    );
  }
}
