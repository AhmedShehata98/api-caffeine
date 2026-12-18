import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/app/shell/layout_toggle_button.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/app/screens/organization_screen.dart';
import 'package:api_caffeine/modules/import/import.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/settings/settings.dart';

/// 44 px top bar with the open request tabs, the environment dropdown, the
/// layout toggle and the overflow menu.
class ShellTopBar extends StatelessWidget {
  const ShellTopBar({super.key});

  static const double height = 44;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      height: height,
      padding: const EdgeInsets.only(left: AppSpacing.xs, right: AppSpacing.md),
      decoration: BoxDecoration(
        color: scheme.surfaceContainer,
        border: Border(bottom: BorderSide(color: scheme.outline)),
      ),
      child: Row(
        children: [
          Consumer(
            builder: (context, ref, _) => OrganizationSwitcher(
              onOpenSettings: () => context.go(organizationPath),
            ),
          ),
          const ProjectSwitcher(),
          const SizedBox(width: AppSpacing.xs),
          const Expanded(child: RequestTabBar()),
          const PresenceAvatars(),
          const SizedBox(width: AppSpacing.sm),
          const EnvironmentDropdown(),
          const SizedBox(width: AppSpacing.xs),
          const LayoutToggleButton(),
          const _OverflowMenu(),
        ],
      ),
    );
  }
}

class _OverflowMenu extends ConsumerWidget {
  const _OverflowMenu();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final hasTabs = ref.watch(
      requestTabsProvider.select((s) => s.tabs.isNotEmpty),
    );
    // Unsaved requests kept when access to a project was lost.
    ref.watch(currentProjectProvider);
    final drafts = ref.watch(requestDraftRecoveryProvider).pending();
    return MenuAnchor(
      animated: !AppMotion.reduceMotionOf(context),
      menuChildren: [
        MenuItemButton(
          leadingIcon: const Icon(Icons.file_download_outlined, size: 18),
          onPressed: () => showImportDialog(context),
          child: const Text('Import…'),
        ),
        if (drafts.isNotEmpty)
          MenuItemButton(
            leadingIcon: const Icon(Icons.restore, size: 18),
            onPressed: () async {
              final tabs = ref.read(requestTabsProvider.notifier);
              for (final d in drafts) {
                tabs.openDraft(d.draft, name: d.name);
              }
              await ref.read(requestDraftRecoveryProvider).clear();
              ref.invalidate(currentProjectProvider);
            },
            child: Text('Restore ${drafts.length} unsaved from this device'),
          ),
        MenuItemButton(
          leadingIcon: const Icon(Icons.link, size: 18),
          onPressed: () => showJoinInvitationDialog(context),
          child: const Text('Join with invitation link…'),
        ),
        MenuItemButton(
          leadingIcon: const Icon(Icons.tab_unselected, size: 18),
          onPressed: hasTabs
              ? ref.read(requestTabsProvider.notifier).closeAll
              : null,
          child: const Text('Close all tabs'),
        ),
        MenuItemButton(
          leadingIcon: const Icon(Icons.settings_outlined, size: 18),
          onPressed: () => context.go(settingsPath),
          child: const Text('Settings'),
        ),
      ],
      builder: (context, controller, _) => IconButton(
        tooltip: 'More options',
        iconSize: 20,
        visualDensity: VisualDensity.compact,
        onPressed: () =>
            controller.isOpen ? controller.close() : controller.open(),
        icon: const Icon(Icons.more_vert),
      ),
    );
  }
}
