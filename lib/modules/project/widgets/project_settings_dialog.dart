import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/confirm_dialog.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/core/ui/widgets/name_dialog.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/project/models/project.dart';
import 'package:api_caffeine/modules/project/models/project_role.dart';
import 'package:api_caffeine/modules/project/providers/project_providers.dart';
import 'package:api_caffeine/modules/team/team.dart';

/// People and teams with access to one project, with invitations.
/// [canManage] is true for organization owners and admins.
Future<void> showProjectSettingsDialog(
  BuildContext context, {
  required Project project,
  required bool canManage,
}) => showDialog<void>(
  context: context,
  animationStyle: AppMotion.dialogStyle(context),
  builder: (_) => _ProjectSettingsDialog(project: project, canManage: canManage),
);

class _ProjectSettingsDialog extends ConsumerWidget {
  const _ProjectSettingsDialog({required this.project, required this.canManage});

  final Project project;
  final bool canManage;

  void _report(BuildContext context, Result<Object?> result) {
    final failure = result.failureOrNull;
    if (failure != null) showFailureSnackBar(context, failure);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final controller = ref.read(projectControllerProvider);
    final members = ref.watch(projectMembersProvider(project.id)).value ?? const [];
    final teams = ref.watch(projectTeamsProvider(project.id)).value ?? const [];
    final me = ref.watch(sessionProvider).value?.id;
    return AlertDialog(
      scrollable: true,
      title: Text(project.name, maxLines: 1, overflow: TextOverflow.ellipsis),
      content: SizedBox(
        width: 480,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('People', style: Theme.of(context).textTheme.titleSmall),
            for (final m in members)
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text(
                  m.userId == me ? '${m.name ?? m.email ?? m.userId} (you)' : (m.name ?? m.email ?? m.userId),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                trailing: canManage
                    ? _RoleMenu(
                        role: m.role,
                        onChanged: (role) async {
                          final result = await controller.setMemberRole(project.id, m.userId, role);
                          if (context.mounted) _report(context, result);
                        },
                        onRemove: () async {
                          final result = await controller.removeMember(project.id, m.userId);
                          if (context.mounted) _report(context, result);
                        },
                      )
                    : Text(_label(m.role)),
              ),
            Text(
              'Organization owners and admins can open every project.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: AppSpacing.lg),
            Text('Teams', style: Theme.of(context).textTheme.titleSmall),
            if (teams.isEmpty) const Text('No team has a role on this project.'),
            for (final t in teams)
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text(t.teamName, maxLines: 1, overflow: TextOverflow.ellipsis),
                trailing: canManage
                    ? _RoleMenu(
                        role: t.role,
                        onChanged: (role) async {
                          final result = await controller.setTeamRole(project.id, t.teamId, role);
                          if (context.mounted) _report(context, result);
                        },
                        onRemove: () async {
                          final result = await controller.removeTeam(project.id, t.teamId);
                          if (context.mounted) _report(context, result);
                        },
                      )
                    : Text(_label(t.role)),
              ),
            if (canManage) ...[
              const SizedBox(height: AppSpacing.md),
              Wrap(
                spacing: AppSpacing.sm,
                runSpacing: AppSpacing.sm,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => _addPerson(context, ref, members.map((m) => m.userId).toSet()),
                    icon: const Icon(Icons.person_add_alt_1, size: 16),
                    label: const Text('Add person'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => _addTeam(context, ref, teams.map((t) => t.teamId).toSet()),
                    icon: const Icon(Icons.groups_outlined, size: 16),
                    label: const Text('Add team'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => showCreateInvitationDialog(
                      context,
                      organizationId: project.organizationId,
                      projectId: project.id,
                      title: 'Invite to ${project.name}',
                      roles: const ['editor', 'viewer'],
                    ),
                    icon: const Icon(Icons.link, size: 16),
                    label: const Text('Invite link'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () async {
                      final name = await showNameDialog(
                        context,
                        title: 'Rename project',
                        confirmLabel: 'Rename',
                        label: 'Project name',
                        initialValue: project.name,
                      );
                      if (name == null || name.trim() == project.name) return;
                      final result = await controller.rename(project, name);
                      if (context.mounted) {
                        _report(context, result);
                        Navigator.pop(context);
                      }
                    },
                    icon: const Icon(Icons.edit_outlined, size: 16),
                    label: const Text('Rename'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
      actions: [
        if (members.any((m) => m.userId == me))
          TextButton(
            onPressed: () async {
              final ok = await showConfirmDialog(
                context,
                title: 'Leave "${project.name}"?',
                message: 'You lose your direct role. Team roles and organization admin access are not affected.',
                confirmLabel: 'Leave',
                destructive: true,
              );
              if (!ok || !context.mounted) return;
              final canLeave = await ref.read(confirmProjectSwitchProvider)(
                context,
              );
              if (!canLeave) return;
              final result = await controller.leave(project);
              if (context.mounted) {
                _report(context, result);
                if (result.isSuccess) Navigator.pop(context);
              }
            },
            child: const Text('Leave project'),
          ),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close')),
      ],
    );
  }

  Future<void> _addPerson(BuildContext context, WidgetRef ref, Set<String> taken) async {
    final members = await ref.read(organizationMembersProvider(project.organizationId).future);
    final candidates = [for (final m in members) if (!taken.contains(m.userId)) m];
    if (!context.mounted) return;
    final picked = await _pick<OrganizationMember>(
      context,
      'Add person',
      candidates,
      (m) => m.displayName,
    );
    if (picked == null) return;
    final result = await ref
        .read(projectControllerProvider)
        .setMemberRole(project.id, picked.userId, ProjectRole.viewer);
    if (context.mounted) _report(context, result);
  }

  Future<void> _addTeam(BuildContext context, WidgetRef ref, Set<String> taken) async {
    final teams = await ref.read(organizationTeamsProvider(project.organizationId).future);
    final candidates = [for (final t in teams) if (!taken.contains(t.id)) t];
    if (!context.mounted) return;
    final picked = await _pick<Team>(context, 'Add team', candidates, (t) => t.name);
    if (picked == null) return;
    final result = await ref
        .read(projectControllerProvider)
        .setTeamRole(project.id, picked.id, ProjectRole.viewer);
    if (context.mounted) _report(context, result);
  }

  static Future<T?> _pick<T>(
    BuildContext context,
    String title,
    List<T> items,
    String Function(T) label,
  ) {
    if (items.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Nobody left to add')),
      );
      return Future.value();
    }
    return showDialog<T>(
      context: context,
      builder: (context) => SimpleDialog(
        title: Text(title),
        children: [
          for (final item in items)
            SimpleDialogOption(
              onPressed: () => Navigator.pop(context, item),
              child: Text(label(item), maxLines: 1, overflow: TextOverflow.ellipsis),
            ),
        ],
      ),
    );
  }

  static String _label(ProjectRole role) => role == ProjectRole.editor ? 'Editor' : 'Viewer';
}

class _RoleMenu extends StatelessWidget {
  const _RoleMenu({required this.role, required this.onChanged, required this.onRemove});

  final ProjectRole role;
  final ValueChanged<ProjectRole> onChanged;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        DropdownButton<ProjectRole>(
          value: role,
          underline: const SizedBox.shrink(),
          items: const [
            DropdownMenuItem(value: ProjectRole.editor, child: Text('Editor')),
            DropdownMenuItem(value: ProjectRole.viewer, child: Text('Viewer')),
          ],
          onChanged: (r) {
            if (r != null && r != role) onChanged(r);
          },
        ),
        IconButton(
          tooltip: 'Remove',
          iconSize: 18,
          visualDensity: VisualDensity.compact,
          onPressed: onRemove,
          icon: const Icon(Icons.close),
        ),
      ],
    );
  }
}
