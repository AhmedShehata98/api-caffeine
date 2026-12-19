import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/providers/organization_providers.dart';
import 'package:api_caffeine/modules/organization/screens/organization_dialogs.dart';

/// Top-bar menu: switch organization, create one, join with a link, restore a
/// deleted one. [onOpenSettings] opens the organization screen.
class OrganizationSwitcher extends ConsumerWidget {
  const OrganizationSwitcher({required this.onOpenSettings, super.key});

  final VoidCallback onOpenSettings;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final current = ref.watch(currentOrganizationProvider).value;
    final all = ref.watch(organizationsProvider).value ?? const [];
    if (current == null) return const SizedBox.shrink();
    return MenuAnchor(
      animated: !AppMotion.reduceMotionOf(context),
      menuChildren: [
        for (final m in all)
          MenuItemButton(
            leadingIcon: Icon(
              m.organization.id == current.organization.id ? Icons.check : null,
              size: 18,
            ),
            trailingIcon: m.organization.type.isPersonal
                ? const Text('Personal')
                : null,
            onPressed: () async {
              if (m.organization.id == current.organization.id) return;
              final canLeave = await ref.read(confirmProjectSwitchProvider)(
                context,
              );
              if (!canLeave || !context.mounted) return;
              ref
                  .read(selectedOrganizationIdProvider.notifier)
                  .select(m.organization.id);
              // Opening another organization opens its default project.
              ref.read(selectProjectProvider)(null);
            },
            child: Text(m.organization.name),
          ),
        const Divider(height: 1),
        MenuItemButton(
          leadingIcon: const Icon(Icons.settings_outlined, size: 18),
          onPressed: onOpenSettings,
          child: const Text('Organization settings'),
        ),
        MenuItemButton(
          leadingIcon: const Icon(Icons.add, size: 18),
          onPressed: () => showCreateOrganizationDialog(context, ref),
          child: const Text('New organization…'),
        ),
        MenuItemButton(
          leadingIcon: const Icon(Icons.link, size: 18),
          onPressed: () => showJoinInvitationDialog(context),
          child: const Text('Join with invitation link…'),
        ),
        MenuItemButton(
          leadingIcon: const Icon(Icons.restore_from_trash_outlined, size: 18),
          onPressed: () => showDeletedOrganizationsDialog(context, ref),
          child: const Text('Deleted organizations…'),
        ),
      ],
      builder: (context, controller, _) => TextButton.icon(
        onPressed: () =>
            controller.isOpen ? controller.close() : controller.open(),
        icon: Icon(
          current.organization.type == OrganizationType.personal
              ? Icons.badge_outlined
              : Icons.apartment,
          size: 18,
        ),
        label: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 160),
          child: Text(
            current.organization.name,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ),
        style: TextButton.styleFrom(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
        ),
      ),
    );
  }
}
