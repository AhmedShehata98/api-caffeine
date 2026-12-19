import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/widgets/confirm_dialog.dart';
import 'package:api_caffeine/modules/requests/providers/request_tabs_providers.dart';

/// Asks before leaving the project when open tabs have unsaved edits, which
/// are lost when its tabs close. Returns true when it is fine to leave.
Future<bool> confirmDiscardUnsavedTabs(BuildContext context) async {
  final container = ProviderScope.containerOf(context, listen: false);
  final unsaved = container
      .read(requestTabsProvider)
      .tabs
      .where((tab) => tab.isDirty)
      .length;
  if (unsaved == 0) return true;
  return showConfirmDialog(
    context,
    title: 'Discard unsaved changes?',
    message:
        'Open requests close when you leave this project. $unsaved '
        '${unsaved == 1 ? 'request has' : 'requests have'} unsaved changes '
        'that will be lost.',
    confirmLabel: 'Discard',
    destructive: true,
  );
}
