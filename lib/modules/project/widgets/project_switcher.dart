import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/project/providers/project_providers.dart';

/// Top-bar menu that switches between the projects of the current
/// organization. Shows only the project name when there is just one.
class ProjectSwitcher extends ConsumerWidget {
  const ProjectSwitcher({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final current = ref.watch(currentProjectProvider).value;
    if (current == null) return const SizedBox.shrink();
    final projects =
        ref.watch(organizationProjectsProvider(current.organizationId)).value ??
        const [];
    final label = Text(
      current.name,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
    if (projects.length < 2) {
      return ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 160),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
          child: label,
        ),
      );
    }
    return MenuAnchor(
      animated: !AppMotion.reduceMotionOf(context),
      menuChildren: [
        for (final project in projects)
          MenuItemButton(
            leadingIcon: Icon(
              project.id == current.id ? Icons.check : null,
              size: 18,
            ),
            onPressed: () async {
              if (project.id == current.id) return;
              final canLeave = await ref.read(confirmProjectSwitchProvider)(
                context,
              );
              if (!canLeave || !context.mounted) return;
              await ref
                  .read(selectedProjectIdProvider.notifier)
                  .select(project.id);
            },
            child: Text(project.name),
          ),
      ],
      builder: (context, controller, _) => TextButton.icon(
        onPressed: () =>
            controller.isOpen ? controller.close() : controller.open(),
        icon: const Icon(Icons.expand_more, size: 18),
        iconAlignment: IconAlignment.end,
        label: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 140),
          child: label,
        ),
      ),
    );
  }
}
