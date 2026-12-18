import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/screens/organization_dialogs.dart';

/// Name, type and the owner-only actions of one organization.
class OrganizationOverview extends ConsumerWidget {
  const OrganizationOverview({required this.membership, super.key});

  final OrganizationMembership membership;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final org = membership.organization;
    final theme = Theme.of(context);
    final isOwner = membership.role == OrganizationRole.owner;
    return ListView(
      padding: const EdgeInsets.all(AppSpacing.xl),
      children: [
        Text(org.name, style: theme.textTheme.headlineSmall),
        const SizedBox(height: AppSpacing.xs),
        Text(
          '${org.type.isPersonal ? 'Personal' : 'Company'} organization · '
          'you are ${membership.role.name}',
          style: theme.textTheme.bodyMedium?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
        const SizedBox(height: AppSpacing.xl),
        if (org.type.isPersonal) ...[
          Text('Work with others', style: theme.textTheme.titleMedium),
          const SizedBox(height: AppSpacing.xs),
          const Text(
            'A personal organization has one project and no members. Convert '
            'it to a company organization to invite people, create teams and '
            'add projects. This cannot be undone.',
          ),
          const SizedBox(height: AppSpacing.md),
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton.icon(
              onPressed: isOwner
                  ? () => showConvertOrganizationDialog(context, ref, org)
                  : null,
              icon: const Icon(Icons.apartment, size: 18),
              label: const Text('Convert to company'),
            ),
          ),
        ] else if (isOwner) ...[
          Text('Danger zone', style: theme.textTheme.titleMedium),
          const SizedBox(height: AppSpacing.xs),
          const Text(
            'Deleting hides the organization and its projects for everyone. '
            'You can restore it for 30 days.',
          ),
          const SizedBox(height: AppSpacing.md),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: theme.colorScheme.error,
              ),
              onPressed: () => showDeleteOrganizationDialog(context, ref, org),
              icon: const Icon(Icons.delete_outline, size: 18),
              label: const Text('Delete organization…'),
            ),
          ),
        ],
      ],
    );
  }
}
