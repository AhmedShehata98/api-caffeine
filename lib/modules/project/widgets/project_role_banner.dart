import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/notice_banner.dart';
import 'package:api_caffeine/modules/project/models/project_role.dart';
import 'package:api_caffeine/modules/project/providers/project_providers.dart';

/// One-line notice under the top bar for viewers. When the role was lowered
/// while the app was open it says so ("Your role changed to Viewer").
class ProjectRoleBanner extends ConsumerStatefulWidget {
  const ProjectRoleBanner({super.key});

  @override
  ConsumerState<ProjectRoleBanner> createState() => _ProjectRoleBannerState();
}

class _ProjectRoleBannerState extends ConsumerState<ProjectRoleBanner> {
  ProjectRole? _previous;
  bool _changed = false;
  bool _dismissed = false;

  @override
  Widget build(BuildContext context) {
    ref.listen(currentProjectRoleProvider, (_, next) {
      final role = next.value;
      if (role == null) return;
      if (_previous == ProjectRole.editor && role == ProjectRole.viewer) {
        setState(() {
          _changed = true;
          _dismissed = false;
        });
      }
      if (role == ProjectRole.editor) {
        setState(() => _changed = false);
      }
      _previous = role;
    });
    // Seed from the value that is already loaded.
    _previous ??= ref.read(currentProjectRoleProvider).value;

    final role = ref.watch(currentProjectRoleProvider).value;
    if (role != ProjectRole.viewer || _dismissed) {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.sm,
        AppSpacing.lg,
        0,
      ),
      child: NoticeBanner(
        tone: _changed ? NoticeTone.warning : NoticeTone.info,
        message: _changed
            ? 'Your role changed to Viewer. You can read this project but not edit.'
            : 'You have view-only access to this project',
        onDismiss: _changed ? () => setState(() => _dismissed = true) : null,
      ),
    );
  }
}
