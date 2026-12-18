import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/widgets/conflict_dialog.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/modules/requests/models/saved_request.dart';
import 'package:api_caffeine/modules/requests/providers/request_tabs_providers.dart';
import 'package:api_caffeine/modules/requests/providers/saved_request_providers.dart';
import 'package:api_caffeine/modules/requests/widgets/save_request_dialog.dart';

/// Saves the active tab: straight away if it already has a stored request,
/// otherwise after asking for a name and collection.
Future<void> saveActiveRequest(BuildContext context, WidgetRef ref) async {
  final tab = ref.read(requestTabsProvider).active;
  if (tab == null) return;
  if (!ref.read(canEditProvider)) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text(viewerTooltip)));
    return;
  }
  final saved = ref.read(savedRequestsProvider.notifier);

  var result = tab.isSaved
      ? await saved.saveTab(tab.id)
      : await _saveNew(context, saved, tab.id, tab.name, tab.collectionId);

  if (!context.mounted) return;
  var failure = result?.failureOrNull;
  if (failure is ConflictFailure) {
    // Someone saved this request after it was opened here.
    final choice = await showConflictDialog(
      context,
      itemLabel: 'request "${tab.name}"',
    );
    if (!context.mounted) return;
    switch (choice) {
      case ConflictChoice.reload:
        result = await saved.reloadTab(tab.id);
      case ConflictChoice.overwrite:
        result = await saved.saveTab(tab.id, overwrite: true);
      case null:
        return;
    }
    if (!context.mounted) return;
    failure = result.failureOrNull;
  }
  if (failure is PermissionFailure) {
    // The role may have changed: let the banner and removal flow find out.
    ref.invalidate(currentProjectRoleProvider);
  }
  if (failure != null) showFailureSnackBar(context, failure);
}

Future<Result<SavedRequest>?> _saveNew(
  BuildContext context,
  SavedRequestsNotifier saved,
  String tabId,
  String name,
  String? collectionId,
) async {
  final choice = await showDialog<SaveRequestChoice>(
    context: context,
    animationStyle: AppMotion.dialogStyle(context),
    builder: (_) =>
        SaveRequestDialog(initialName: name, initialCollectionId: collectionId),
  );
  if (choice == null) return null;

  final newCollection = choice.newCollectionName;
  return newCollection != null
      ? saved.saveTabInNewCollection(
          tabId,
          collectionName: newCollection,
          name: choice.name,
        )
      : saved.saveTab(
          tabId,
          collectionId: choice.collectionId,
          name: choice.name,
        );
}
