import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';

/// A small outlined pill for a role such as Owner. Stays on one line.
class RolePill extends StatelessWidget {
  const RolePill(this.label, {this.highlight = false, super.key});

  final String label;

  /// Primary-colored, used for the owner.
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final color = highlight ? scheme.primary : scheme.onSurfaceVariant;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.dialog),
        border: Border.all(color: color.withValues(alpha: 0.6)),
        color: highlight ? scheme.primary.withValues(alpha: 0.12) : null,
      ),
      child: Text(
        label,
        maxLines: 1,
        softWrap: false,
        overflow: TextOverflow.ellipsis,
        style: Theme.of(context).textTheme.labelLarge?.copyWith(color: color),
      ),
    );
  }
}
