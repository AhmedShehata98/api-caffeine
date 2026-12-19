import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/core/ui/widgets/name_dialog.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/project/providers/project_providers.dart';
import 'package:api_caffeine/modules/project/widgets/project_settings_dialog.dart';

/// Projects of an organization. Admins create projects and manage who can use
/// them; everyone can open the ones they have access to.
class ProjectsPanel extends ConsumerWidget {
  const ProjectsPanel({required this.membership, this.onOpened, super.key});

  final OrganizationMembership membership;

  /// Called after a project was opened (the screen then goes to the workspace).
  final VoidCallback? onOpened;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final org = membership.organization;
    final isAdmin = membership.role.isAdmin;
    final projects = ref.watch(organizationProjectsProvider(org.id));
    final current = ref.watch(currentProjectProvider).value;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Row(
            children: [
              Expanded(
                child: Text('Projects', style: Theme.of(context).textTheme.titleMedium),
              ),
              FilledButton.icon(
                onPressed: isAdmin
                    ? () async {
                        final name = await showNameDialog(
                          context,
                          title: 'New project',
                          confirmLabel: 'Create',
                          label: 'Project name',
                        );
                        if (name == null) return;
                        final result = await ref
                            .read(projectControllerProvider)
                            .create(org.id, name);
                        final failure = result.failureOrNull;
                        if (failure != null && context.mounted) {
                          showFailureSnackBar(context, failure);
                        }
                      }
                    : null,
                icon: const Icon(Icons.add, size: 18),
                label: const Text('New project'),
              ),
            ],
          ),
        ),
        Expanded(
          child: projects.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (e, _) => Center(
              child: Text(e is Failure ? e.message : const UnexpectedFailure().message),
            ),
            data: (list) => ListView(
              children: [
                for (final project in list)
                  ListTile(
                    leading: const Icon(Icons.folder_special_outlined),
                    title: Text(project.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                    subtitle: project.id == current?.id ? const Text('Open now') : null,
                    onTap: () async {
                      if (project.id != current?.id) {
                        final canLeave = await ref.read(
                          confirmProjectSwitchProvider,
                        )(context);
                        if (!canLeave || !context.mounted) return;
                      }
                      await ref
                          .read(selectedProjectIdProvider.notifier)
                          .select(project.id);
                      onOpened?.call();
                    },
                    trailing: TextButton(
                      onPressed: () => showProjectSettingsDialog(
                        context,
                        project: project,
                        canManage: isAdmin,
                      ),
                      child: Text(isAdmin ? 'Access' : 'Details'),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
