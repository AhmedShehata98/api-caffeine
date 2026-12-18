import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/confirm_dialog.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/core/ui/widgets/name_dialog.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/team/models/team.dart';
import 'package:api_caffeine/modules/team/providers/team_providers.dart';

/// Teams of an organization. Admins create, rename and delete teams; team
/// leads (and admins) manage the people in them. A team grants no project
/// access by itself: give it a role on a project in the project settings.
class TeamsPanel extends ConsumerWidget {
  const TeamsPanel({required this.membership, super.key});

  final OrganizationMembership membership;

  void _report(BuildContext context, Result<Object?> result) {
    final failure = result.failureOrNull;
    if (failure != null) showFailureSnackBar(context, failure);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final org = membership.organization;
    if (org.type.isPersonal) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(AppSpacing.xl),
          child: Text(
            'Teams need a company organization. Convert this one on the '
            'Overview tab first.',
            textAlign: TextAlign.center,
          ),
        ),
      );
    }
    final isAdmin = membership.role.isAdmin;
    final teams = ref.watch(organizationTeamsProvider(org.id));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Row(
            children: [
              Expanded(
                child: Text('Teams', style: Theme.of(context).textTheme.titleMedium),
              ),
              FilledButton.icon(
                onPressed: isAdmin
                    ? () async {
                        final name = await showNameDialog(
                          context,
                          title: 'New team',
                          confirmLabel: 'Create',
                          label: 'Team name',
                        );
                        if (name == null) return;
                        final result = await ref
                            .read(teamControllerProvider)
                            .create(org.id, name);
                        if (context.mounted) _report(context, result);
                      }
                    : null,
                icon: const Icon(Icons.add, size: 18),
                label: const Text('New team'),
              ),
            ],
          ),
        ),
        Expanded(
          child: teams.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (e, _) => Center(
              child: Text(e is Failure ? e.message : const UnexpectedFailure().message),
            ),
            data: (list) => list.isEmpty
                ? const Center(child: Text('No teams yet.'))
                : ListView(
                    children: [
                      for (final team in list)
                        _TeamTile(team: team, isAdmin: isAdmin, orgId: org.id),
                    ],
                  ),
          ),
        ),
      ],
    );
  }
}

class _TeamTile extends ConsumerWidget {
  const _TeamTile({
    required this.team,
    required this.isAdmin,
    required this.orgId,
  });

  final Team team;
  final bool isAdmin;
  final String orgId;

  void _report(BuildContext context, Result<Object?> result) {
    final failure = result.failureOrNull;
    if (failure != null) showFailureSnackBar(context, failure);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(sessionProvider).value?.id;
    final members = ref.watch(teamMembersProvider(team.id)).value ?? const [];
    final iAmLead = members.any((m) => m.userId == me && m.role.isLead);
    final canManage = isAdmin || iAmLead;
    final controller = ref.read(teamControllerProvider);
    return ExpansionTile(
      title: Text(team.name, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text('${members.length} ${members.length == 1 ? 'member' : 'members'}'),
      children: [
        for (final m in members)
          ListTile(
            dense: true,
            title: Text(
              m.name ?? m.email ?? m.userId,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            subtitle: Text(m.role.isLead ? 'Lead' : 'Member'),
            trailing: canManage
                ? PopupMenuButton<String>(
                    tooltip: 'Member actions',
                    onSelected: (action) async {
                      final Result<void> result;
                      if (action == 'remove') {
                        result = await controller.removeMember(team.id, m.userId);
                      } else {
                        result = await controller.setMemberRole(
                          team.id,
                          m.userId,
                          action == 'lead' ? TeamRole.lead : TeamRole.member,
                        );
                      }
                      if (context.mounted) _report(context, result);
                    },
                    itemBuilder: (_) => [
                      if (isAdmin)
                        PopupMenuItem(
                          value: m.role.isLead ? 'member' : 'lead',
                          child: Text(m.role.isLead ? 'Make member' : 'Make lead'),
                        ),
                      const PopupMenuItem(value: 'remove', child: Text('Remove from team')),
                    ],
                  )
                : null,
          ),
        Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.lg,
            vertical: AppSpacing.sm,
          ),
          child: Wrap(
            spacing: AppSpacing.sm,
            children: [
              if (canManage)
                OutlinedButton.icon(
                  onPressed: () => _addMember(context, ref, members),
                  icon: const Icon(Icons.person_add_alt_1, size: 16),
                  label: const Text('Add member'),
                ),
              if (canManage)
                OutlinedButton.icon(
                  onPressed: () => showCreateInvitationDialog(
                    context,
                    organizationId: orgId,
                    teamId: team.id,
                    title: 'Invite to ${team.name}',
                    roles: const ['member', 'lead'],
                  ),
                  icon: const Icon(Icons.link, size: 16),
                  label: const Text('Invite link'),
                ),
              if (isAdmin)
                TextButton(
                  onPressed: () async {
                    final name = await showNameDialog(
                      context,
                      title: 'Rename team',
                      confirmLabel: 'Rename',
                      label: 'Team name',
                      initialValue: team.name,
                    );
                    if (name == null || name.trim() == team.name) return;
                    final result = await controller.rename(team, name);
                    if (context.mounted) _report(context, result);
                  },
                  child: const Text('Rename'),
                ),
              if (isAdmin)
                TextButton(
                  style: TextButton.styleFrom(
                    foregroundColor: Theme.of(context).colorScheme.error,
                  ),
                  onPressed: () async {
                    final ok = await showConfirmDialog(
                      context,
                      title: 'Delete "${team.name}"?',
                      message:
                          'Its members keep their other access. The team loses its project roles.',
                      confirmLabel: 'Delete',
                      destructive: true,
                    );
                    if (!ok) return;
                    final result = await controller.delete(team);
                    if (context.mounted) _report(context, result);
                  },
                  child: const Text('Delete'),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _addMember(
    BuildContext context,
    WidgetRef ref,
    List<TeamMember> current,
  ) async {
    final orgMembers = await ref.read(organizationMembersProvider(orgId).future);
    final taken = {for (final m in current) m.userId};
    final candidates = [
      for (final m in orgMembers)
        if (!taken.contains(m.userId)) m,
    ];
    if (!context.mounted) return;
    if (candidates.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Everyone in the organization is already in this team')),
      );
      return;
    }
    final picked = await showDialog<OrganizationMember>(
      context: context,
      builder: (context) => SimpleDialog(
        title: const Text('Add to team'),
        children: [
          for (final m in candidates)
            SimpleDialogOption(
              onPressed: () => Navigator.pop(context, m),
              child: Text(m.displayName, maxLines: 1, overflow: TextOverflow.ellipsis),
            ),
        ],
      ),
    );
    if (picked == null) return;
    final result = await ref
        .read(teamControllerProvider)
        .setMemberRole(team.id, picked.userId, TeamRole.member);
    if (context.mounted) _report(context, result);
  }
}
