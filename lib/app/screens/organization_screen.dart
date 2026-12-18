import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/audit/audit.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/modules/team/team.dart';

const organizationPath = '/organization';

/// Organization settings: overview, members, teams, projects and audit log.
/// Composed here because it spans several modules.
class OrganizationScreen extends ConsumerWidget {
  const OrganizationScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final current = ref.watch(currentOrganizationProvider);
    return current.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Center(
        child: Text(
          e is Failure ? e.message : const UnexpectedFailure().message,
        ),
      ),
      data: (membership) {
        final org = membership.organization;
        final projects =
            ref.watch(organizationProjectsProvider(org.id)).value ?? const [];
        final members =
            ref.watch(organizationMembersProvider(org.id)).value ?? const [];
        final isAdmin = membership.role.isAdmin;
        final tabs = <(String, Widget)>[
          ('Overview', OrganizationOverview(membership: membership)),
          ('Members', MembersPanel(membership: membership)),
          ('Teams', TeamsPanel(membership: membership)),
          (
            'Projects',
            ProjectsPanel(
              membership: membership,
              onOpened: () => context.go('/collections'),
            ),
          ),
          if (isAdmin && !org.type.isPersonal)
            (
              'Audit log',
              AuditLogPanel(
                organizationId: org.id,
                projects: {for (final p in projects) p.id: p.name},
                members: {for (final m in members) m.userId: m.displayName},
              ),
            ),
        ];
        return DefaultTabController(
          // A new organization starts on its overview.
          key: ValueKey(org.id),
          length: tabs.length,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.xl,
                  AppSpacing.lg,
                  AppSpacing.xl,
                  0,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${org.name}  /  Organization settings',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: Theme.of(context).colorScheme.onSurfaceVariant,
                      ),
                    ),
                    Text(
                      'Organization settings',
                      maxLines: 1,
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                  ],
                ),
              ),
              TabBar(
                isScrollable: true,
                tabAlignment: TabAlignment.start,
                tabs: [for (final t in tabs) Tab(text: t.$1)],
              ),
              Expanded(
                child: TabBarView(children: [for (final t in tabs) t.$2]),
              ),
            ],
          ),
        );
      },
    );
  }
}
