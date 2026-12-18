import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';

enum ConflictChoice {
  /// Drop my change and load what the other person saved.
  reload,

  /// Save my change on top of theirs.
  overwrite,
}

/// Shown when a save fails with `ConflictFailure`: someone else changed
/// [itemLabel] (for example `request "Login"`) after it was opened.
/// Returns null when the user cancels and keeps editing.
Future<ConflictChoice?> showConflictDialog(
  BuildContext context, {
  required String itemLabel,
}) {
  return showDialog<ConflictChoice>(
    context: context,
    animationStyle: AppMotion.dialogStyle(context),
    builder: (context) => AlertDialog(
      scrollable: true,
      title: const Text('Changed by someone else'),
      content: SizedBox(
        width: 380,
        child: Text(
          'Someone saved a newer version of $itemLabel while you were '
          'editing. Load their version, or save yours on top of it.',
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton.tonal(
          onPressed: () => Navigator.pop(context, ConflictChoice.reload),
          child: const Text('Load theirs'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, ConflictChoice.overwrite),
          child: const Text('Overwrite'),
        ),
      ],
    ),
  );
}
