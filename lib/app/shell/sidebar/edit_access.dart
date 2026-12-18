import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/modules/project/project.dart';

/// False (with an explanation) when the user is only a viewer of the project.
bool ensureCanEdit(BuildContext context, WidgetRef ref) {
  if (ref.read(canEditProvider)) return true;
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(const SnackBar(content: Text(viewerTooltip)));
  return false;
}

/// Shows a failure. A rejected write may mean the role changed or access was
/// removed, so the role is checked again (the banner and the removal flow
/// react to it).
void reportResult(BuildContext context, WidgetRef ref, Result<Object?> result) {
  final failure = result.failureOrNull;
  if (failure == null) return;
  if (failure is PermissionFailure) ref.invalidate(currentProjectRoleProvider);
  showFailureSnackBar(context, failure);
}
