import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/theme/http_colors.dart';

enum NoticeTone { warning, info, danger }

/// A bordered one-line notice: icon, message, optional action and dismiss.
/// Used for role changes, view-only access, blocked sends and dialog errors.
class NoticeBanner extends StatelessWidget {
  const NoticeBanner({
    required this.message,
    this.tone = NoticeTone.warning,
    this.icon,
    this.actionLabel,
    this.onAction,
    this.onDismiss,
    this.singleLine = true,
    super.key,
  });

  final String message;
  final NoticeTone tone;
  final IconData? icon;
  final String? actionLabel;
  final VoidCallback? onAction;
  final VoidCallback? onDismiss;

  /// Banners stay on one line; dialog warnings may wrap.
  final bool singleLine;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.extension<HttpColors>() ?? HttpColors.dark;
    final color = switch (tone) {
      NoticeTone.warning => colors.status4xx,
      NoticeTone.info => colors.status3xx,
      NoticeTone.danger => colors.status5xx,
    };
    final iconData =
        icon ??
        switch (tone) {
          NoticeTone.warning => Icons.warning_amber_rounded,
          NoticeTone.info => Icons.info_outline,
          NoticeTone.danger => Icons.error_outline,
        };
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.lg,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(AppRadius.card),
        border: Border.all(color: color.withValues(alpha: 0.55)),
      ),
      child: Row(
        children: [
          Icon(iconData, size: 18, color: color),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Semantics(
              liveRegion: true,
              child: Text(
                message,
                maxLines: singleLine ? 1 : null,
                overflow: singleLine ? TextOverflow.ellipsis : null,
                style: TextStyle(color: color),
              ),
            ),
          ),
          if (actionLabel != null) ...[
            const SizedBox(width: AppSpacing.md),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: color,
                foregroundColor: Colors.black,
                visualDensity: VisualDensity.compact,
              ),
              onPressed: onAction,
              child: Text(actionLabel!, maxLines: 1),
            ),
          ],
          if (onDismiss != null) ...[
            const SizedBox(width: AppSpacing.sm),
            TextButton(
              style: TextButton.styleFrom(foregroundColor: color),
              onPressed: onDismiss,
              child: const Text('Dismiss'),
            ),
          ],
        ],
      ),
    );
  }
}
