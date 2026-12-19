import 'package:flutter/material.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';

/// A failed load with its message and a Retry button.
class LoadError extends StatelessWidget {
  const LoadError({required this.error, required this.onRetry, super.key});

  /// Usually a `Failure`; anything else shows a generic message.
  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final error = this.error;
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            Icons.cloud_off_outlined,
            size: 40,
            color: theme.colorScheme.error,
          ),
          const SizedBox(height: AppSpacing.md),
          Text(
            error is Failure
                ? error.message
                : const UnexpectedFailure().message,
            style: theme.textTheme.bodyMedium,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: AppSpacing.md),
          FilledButton(onPressed: onRetry, child: const Text('Retry')),
        ],
      ),
    );
  }
}
