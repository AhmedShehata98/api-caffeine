import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:api_caffeine/core/ui/widgets/skeleton_placeholder.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/app/shell/load_error.dart';
import 'package:api_caffeine/modules/project/project.dart';

/// Shows [child] once the project is ready;
/// otherwise a loading or error state with a retry button.
class ProjectGate extends ConsumerWidget {
  const ProjectGate({required this.child, super.key});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final project = ref.watch(currentProjectProvider);
    return project.when(
      data: (_) => child,
      loading: () =>
          const Center(child: SkeletonPlaceholder(label: 'Loading project')),
      error: (error, _) => MotionReveal(
        child: LoadError(
          error: error,
          onRetry: () => ref.invalidate(currentProjectProvider),
        ),
      ),
    );
  }
}
