import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/app_logo.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/settings/settings.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class NavDestination {
  const NavDestination(this.label, this.icon, this.path);

  final String label;
  final IconData icon;
  final String path;
}

const navDestinations = [
  NavDestination('Collections', Icons.folder_outlined, '/collections'),
  NavDestination('Environments', Icons.layers_outlined, '/environments'),
  NavDestination('Pipelines', Icons.alt_route_outlined, '/pipelines'),
  NavDestination('MCP Lab', Icons.hub_outlined, '/mcp-lab'),
  NavDestination('Settings', Icons.settings_outlined, '/settings'),
];

/// Compact navigation rail: logo, section items, guest avatar at the bottom.
class ShellNavRail extends ConsumerWidget {
  const ShellNavRail({required this.location, super.key});

  static const double width = 96;

  final String location;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scheme = Theme.of(context).colorScheme;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      // Preserve the inspector's usable width at the desktop minimum.
      width: MediaQuery.sizeOf(context).width < 1100
          ? 72
          : (width * MediaQuery.textScalerOf(context).scale(11) / 11).clamp(
              width,
              112.0,
            ),
      decoration: BoxDecoration(
        color: scheme.surfaceContainer,
        border: Border(right: BorderSide(color: scheme.outlineVariant)),
      ),
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
      child: Column(
        children: [
          const AppLogo(),
          const SizedBox(height: AppSpacing.lg),
          for (final item in navDestinations)
            _NavItem(
              item: item,
              selected:
                  location.startsWith(item.path) ||
                  (location == requestPath && item.path == '/collections'),
            ),
          const Spacer(),
          IconButton(
            tooltip: dark ? 'Switch to light theme' : 'Switch to dark theme',
            onPressed: () async {
              final result = await ref
                  .read(settingsProvider.notifier)
                  .toggleTheme();
              final failure = result.failureOrNull;
              if (failure != null && context.mounted) {
                showFailureSnackBar(context, failure);
              }
            },
            icon: Icon(dark ? Icons.dark_mode_outlined : Icons.light_mode),
          ),
          const SizedBox(height: AppSpacing.sm),
          const UserAvatar(),
        ],
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({required this.item, required this.selected});

  final NavDestination item;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final color = selected ? scheme.primary : scheme.onSurfaceVariant;
    return Tooltip(
      message: item.label,
      excludeFromSemantics: true,
      child: Semantics(
        button: true,
        selected: selected,
        child: InkWell(
          borderRadius: BorderRadius.circular(AppRadius.card),
          onTap: () => context.go(item.path),
          child: SizedBox(
            width: double.infinity,
            height:
                64 +
                (MediaQuery.textScalerOf(context).scale(11) - 11).clamp(0, 24) *
                    1.5,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                AnimatedContainer(
                  duration: AppMotion.duration(context, AppMotion.fast),
                  curve: AppMotion.feedback,
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.lg + 2,
                    vertical: AppSpacing.sm,
                  ),
                  decoration: BoxDecoration(
                    color: selected
                        ? scheme.primaryContainer
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(AppRadius.dialog),
                  ),
                  child: Icon(
                    item.icon,
                    size: 21,
                    color: selected ? scheme.onPrimaryContainer : color,
                  ),
                ),
                const SizedBox(height: 2),
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.xs,
                  ),
                  child: Text(
                    item.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall
                        ?.copyWith(color: color, letterSpacing: 0),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
