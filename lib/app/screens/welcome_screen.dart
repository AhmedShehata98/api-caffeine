import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/app/shell/sidebar/sidebar_actions.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:api_caffeine/modules/import/import.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Shown when the workspace has no collections yet.
class WelcomeScreen extends ConsumerWidget {
  const WelcomeScreen({super.key});

  static const double _cardMaxWidth = 260;
  static const double _cardMinHeight = 176;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MotionReveal(
              child: Text(
                'Welcome to API Caffeine',
                style: theme.textTheme.headlineLarge?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
              ),
            ),
            Text(
              'Create a request, organize your work, or connect to an MCP server.',
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: AppSpacing.xxl),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg),
              child: LayoutBuilder(
                builder: (context, constraints) {
                  // Keep four actions balanced as either two pairs or a single row.
                  const fourCards = _cardMaxWidth * 4 + AppSpacing.lg * 3;
                  const twoCards = _cardMaxWidth * 2 + AppSpacing.lg;
                  return Center(
                    child: SizedBox(
                      width: constraints.maxWidth >= fourCards
                          ? fourCards
                          : twoCards,
                      child: Wrap(
                        spacing: AppSpacing.lg,
                        runSpacing: AppSpacing.lg,
                        alignment: WrapAlignment.center,
                        children: [
                          SizedBox(
                            width: _cardMaxWidth,
                            child: _WelcomeActionCard(
                              minHeight: _cardMinHeight,
                              icon: Icons.send_outlined,
                              badge: 'HTTP',
                              title: 'New request',
                              description: 'Choose a method, enter a URL, and send a request.',
                              onTap: () {
                                ref
                                    .read(requestTabsProvider.notifier)
                                    .openNew();
                                context.go(requestPath);
                              },
                            ),
                          ),
                          SizedBox(
                            width: _cardMaxWidth,
                            child: _WelcomeActionCard(
                              minHeight: _cardMinHeight,
                              icon: Icons.folder_outlined,
                              badge: 'Group',
                              title: 'New collection',
                              description:
                                  'Group related requests in one place.',
                              onTap: () =>
                                  CollectionActions(context, ref).create(),
                            ),
                          ),
                          SizedBox(
                            width: _cardMaxWidth,
                            child: _WelcomeActionCard(
                              minHeight: _cardMinHeight,
                              icon: Icons.import_export_outlined,
                              badge: 'Import',
                              title: 'cURL / Postman',
                              description: 'Paste a cURL command or import a Postman v2.1 collection.',
                              onTap: () => showImportDialog(context),
                            ),
                          ),
                          SizedBox(
                            width: _cardMaxWidth,
                            child: _WelcomeActionCard(
                              minHeight: _cardMinHeight,
                              icon: Icons.hub_outlined,
                              badge: 'MCP',
                              title: 'MCP Lab',
                              description: 'Connect to MCP servers and explore tools, resources, and prompts.',
                              onTap: () => context.go('/mcp-lab'),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _WelcomeActionCard extends StatelessWidget {
  const _WelcomeActionCard({
    required this.minHeight,
    required this.icon,
    required this.badge,
    required this.title,
    required this.description,
    required this.onTap,
  });

  final double minHeight;
  final IconData icon;
  final String badge;
  final String title;
  final String description;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;

    return ConstrainedBox(
      constraints: BoxConstraints(minHeight: minHeight),
      child: SizedBox(
        width: double.infinity,

        child: Card(
          elevation: 0,
          color: theme.colorScheme.surfaceContainerHighest,
          margin: EdgeInsets.zero,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.card),
            side: BorderSide(color: theme.colorScheme.outline, width: 1.5),
          ),
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: theme.colorScheme.primary,
                          borderRadius: BorderRadius.circular(
                            AppRadius.cardLarge,
                          ),
                        ),
                        child: Icon(
                          icon,
                          color: theme.colorScheme.onPrimary,
                          size: 25,
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: theme.colorScheme.surfaceContainerHigh,
                          borderRadius: BorderRadius.circular(9),
                          border: Border.all(
                            color: theme.colorScheme.outline,
                            width: 0.7,
                          ),
                        ),
                        child: Text(
                          badge,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: theme.colorScheme.onSurfaceVariant,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    description,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: muted,
                      height: 1.35,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
