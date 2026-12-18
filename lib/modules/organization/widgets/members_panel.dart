import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_fonts.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/person_avatar.dart';
import 'package:api_caffeine/core/ui/widgets/role_pill.dart';
import 'package:api_caffeine/core/ui/widgets/section_card.dart';
import 'package:api_caffeine/core/ui/widgets/confirm_dialog.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/models/organization_member.dart';
import 'package:api_caffeine/modules/organization/providers/organization_providers.dart';
import 'package:api_caffeine/modules/organization/screens/organization_dialogs.dart';

/// Members of an organization with role changes, removal, ownership transfer
/// and invitations. Personal organizations cannot have members.
class MembersPanel extends ConsumerWidget {
  const MembersPanel({required this.membership, super.key});

  final OrganizationMembership membership;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final org = membership.organization;
    final me = ref.watch(sessionProvider).value?.id;
    final isOwner = membership.role == OrganizationRole.owner;
    final isAdmin = membership.role.isAdmin;
    final members = ref.watch(organizationMembersProvider(org.id));

    if (org.type.isPersonal) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(AppSpacing.xl),
          child: Text(
            'A personal organization has no members. Convert it to a company '
            'organization on the Overview tab to invite people.',
            textAlign: TextAlign.center,
          ),
        ),
      );
    }

    return members.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Center(
        child: Text(
          e is Failure ? e.message : const UnexpectedFailure().message,
        ),
      ),
      data: (list) => ListView(
        padding: const EdgeInsets.all(AppSpacing.xl),
        children: [
          SectionCard(
            title: 'Members',
            count: list.length,
            footer: 'Owner and admins can invite. Only the owner can transfer ownership.',
            action: FilledButton.icon(
              onPressed: isAdmin
                  ? () => showCreateInvitationDialog(
                      context,
                      organizationId: org.id,
                      title: 'Invite to ${org.name}',
                      roles: const ['member'],
                    )
                  : null,
              icon: const Icon(Icons.person_add_alt_1, size: 18),
              label: const Text('Invite'),
            ),
            child: ListView(
              shrinkWrap: true,
              children: [
                for (final m in list)
                  _MemberTile(
                    member: m,
                    organizationId: org.id,
                    isMe: m.userId == me,
                    canManage:
                        isAdmin &&
                        m.role != OrganizationRole.owner &&
                        m.userId != me,
                    canTransfer: isOwner && m.userId != me,
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _MemberTile extends ConsumerWidget {
  const _MemberTile({
    required this.member,
    required this.organizationId,
    required this.isMe,
    required this.canManage,
    required this.canTransfer,
  });

  final OrganizationMember member;
  final String organizationId;
  final bool isMe;
  final bool canManage;
  final bool canTransfer;

  void _report(BuildContext context, Result<Object?> result) {
    final failure = result.failureOrNull;
    if (failure != null) showFailureSnackBar(context, failure);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final controller = ref.read(organizationControllerProvider);
    return ListTile(
      leading: PersonAvatar(
        name: member.displayName,
        seed: member.userId,
        imageUrl: member.avatarUrl,
      ),
      title: Row(
        children: [
          Flexible(
            child: Text(
              isMe ? '${member.displayName} (you)' : member.displayName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Flexible(
            child: Text(
              member.email ?? '',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                fontFamily: AppFonts.mono,
                color: Theme.of(context).colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (canManage)
            DropdownButton<OrganizationRole>(
              value: member.role,
              underline: const SizedBox.shrink(),
              items: const [
                DropdownMenuItem(
                  value: OrganizationRole.admin,
                  child: Text('Admin'),
                ),
                DropdownMenuItem(
                  value: OrganizationRole.member,
                  child: Text('Member'),
                ),
              ],
              onChanged: (role) async {
                if (role == null || role == member.role) return;
                final result = await controller.changeRole(
                  organizationId,
                  member.userId,
                  role,
                );
                if (context.mounted) _report(context, result);
              },
            )
          else
            RolePill(
              member.role.name[0].toUpperCase() + member.role.name.substring(1),
              highlight: member.role == OrganizationRole.owner,
            ),
          if (canManage || canTransfer)
            PopupMenuButton<String>(
              tooltip: 'Member actions',
              onSelected: (action) async {
                if (action == 'remove') {
                  final ok = await showConfirmDialog(
                    context,
                    title: 'Remove ${member.displayName}?',
                    message: 'They lose access to every project in this organization.',
                    confirmLabel: 'Remove',
                    destructive: true,
                  );
                  if (!ok || !context.mounted) return;
                  final result = await controller.removeMember(
                    organizationId,
                    member.userId,
                  );
                  if (context.mounted) _report(context, result);
                } else if (action == 'transfer') {
                  final ok = await showConfirmDialog(
                    context,
                    title: 'Make ${member.displayName} the owner?',
                    message: 'You become an admin. Only the new owner can delete the organization.',
                    confirmLabel: 'Transfer ownership',
                    destructive: true,
                  );
                  if (!ok || !context.mounted) return;
                  final result = await controller.transferOwnership(
                    organizationId,
                    member.userId,
                  );
                  if (context.mounted) _report(context, result);
                }
              },
              itemBuilder: (_) => [
                if (canManage)
                  const PopupMenuItem(value: 'remove', child: Text('Remove')),
                if (canTransfer)
                  const PopupMenuItem(
                    value: 'transfer',
                    child: Text('Transfer ownership…'),
                  ),
              ],
            ),
        ],
      ),
    );
  }
}
