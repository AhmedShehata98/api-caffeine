import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_fonts.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/theme/http_colors.dart';
import 'package:api_caffeine/core/ui/widgets/app_logo.dart';
import 'package:api_caffeine/core/ui/widgets/method_pill.dart';
import 'package:api_caffeine/core/ui/widgets/status_chip.dart';

/// Left side of the sign-in screen: the brand and a sample request.
class AuthBrandPanel extends StatelessWidget {
  const AuthBrandPanel({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ColoredBox(
      color: theme.colorScheme.surfaceContainer,
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.xxl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const ExcludeSemantics(child: AppLogo(size: 32)),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Text(
                    'API Caffeine',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontFamily: AppFonts.headline,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
            Expanded(
              child: Center(
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Send, inspect, repeat.',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.headlineMedium?.copyWith(
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      Text(
                        'Your collections and environments, on every computer.',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xxl),
                      // Decoration: a screen reader gains nothing from it.
                      const ExcludeSemantics(child: _SampleRequest()),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SampleRequest extends StatelessWidget {
  const _SampleRequest();

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final http = context.httpColors;
    final code = AppFonts.monoStyle.copyWith(
      fontSize: 13,
      color: scheme.onSurface,
    );

    BoxDecoration box(Color color, double radius) => BoxDecoration(
      color: color,
      borderRadius: BorderRadius.circular(radius),
      border: Border.all(color: scheme.outline.withValues(alpha: 0.35)),
    );
    TextSpan field(String key, String value, Color color, String end) =>
        TextSpan(
          children: [
            TextSpan(
              text: '  "$key"',
              style: TextStyle(color: http.put),
            ),
            const TextSpan(text: ': '),
            TextSpan(
              text: value,
              style: TextStyle(color: color),
            ),
            TextSpan(text: end),
          ],
        );

    return Container(
      padding: const EdgeInsets.all(AppSpacing.lg),
      decoration: box(scheme.surface, AppRadius.cardLarge),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.md,
              vertical: AppSpacing.sm,
            ),
            decoration: box(scheme.surfaceContainer, AppRadius.card),
            child: Row(
              children: [
                const MethodPill(method: 'GET'),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: '{{baseUrl}}',
                          style: TextStyle(color: scheme.primary),
                        ),
                        const TextSpan(text: '/users/42'),
                      ],
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: code,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          Row(
            children: [
              const StatusChip(statusCode: 200, reason: 'OK'),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Text(
                  '84 ms  1.2 KB',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: code.copyWith(
                    fontSize: 12,
                    color: scheme.onSurfaceVariant,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: box(scheme.surfaceContainer, AppRadius.card),
            child: Text.rich(
              TextSpan(
                children: [
                  const TextSpan(text: '{\n'),
                  field('id', '42', http.post, ',\n'),
                  field('name', '"Maya Lin"', http.get, ',\n'),
                  field('role', '"platform_admin"', http.get, '\n'),
                  const TextSpan(text: '}'),
                ],
              ),
              style: code.copyWith(height: 1.6),
            ),
          ),
        ],
      ),
    );
  }
}
