import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/modules/settings/settings.dart';

/// Switches the request and response panes between stacked and side by side.
/// Used in the top bar and in the status bar.
class LayoutToggleButton extends ConsumerWidget {
  const LayoutToggleButton({this.size = 20, super.key});

  final double size;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stacked = ref.watch(settingsProvider.select((s) => s.stackedLayout));
    return IconButton(
      tooltip: stacked ? 'Show panes side by side' : 'Stack the panes',
      iconSize: size,
      visualDensity: VisualDensity.compact,
      onPressed: () async {
        final result = await ref.read(settingsProvider.notifier).toggleLayout();
        final failure = result.failureOrNull;
        if (failure != null && context.mounted) {
          showFailureSnackBar(context, failure);
        }
      },
      icon: MotionReveal(
        key: ValueKey(stacked),
        duration: AppMotion.fast,
        child: Icon(
          stacked ? Icons.splitscreen : Icons.vertical_split_outlined,
        ),
      ),
    );
  }
}
