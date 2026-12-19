import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/core/ui/widgets/person_avatar.dart';
import 'package:api_caffeine/modules/auth/models/auth_user.dart';
import 'package:api_caffeine/modules/auth/providers/auth_providers.dart';

/// Opens the Account dialog: picture, full name, email and Sign out.
Future<void> showAccountDialog(BuildContext context, AuthUser user) =>
    showDialog<void>(
      context: context,
      animationStyle: AppMotion.dialogStyle(context),
      builder: (_) => _AccountDialog(user: user),
    );

class _AccountDialog extends ConsumerStatefulWidget {
  const _AccountDialog({required this.user});

  final AuthUser user;

  @override
  ConsumerState<_AccountDialog> createState() => _AccountDialogState();
}

class _AccountDialogState extends ConsumerState<_AccountDialog> {
  bool _busy = false;

  Future<void> _signOut() async {
    setState(() => _busy = true);
    final confirmed = await ref.read(confirmAccountChangeProvider)(context);
    if (!mounted) return;
    if (!confirmed) {
      setState(() => _busy = false);
      return;
    }
    final result = await ref.read(sessionProvider.notifier).signOut();
    if (!mounted) return;
    final failure = result.failureOrNull;
    if (failure == null) {
      // The app closes open dialogs on sign-out; do not pop the page below.
      if (ModalRoute.of(context)?.isCurrent ?? false) Navigator.pop(context);
      return;
    }
    setState(() => _busy = false);
    showFailureSnackBar(context, failure);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final user = widget.user;
    final label = user.label ?? 'Signed in';
    final email = user.email;
    return AlertDialog(
      scrollable: true,
      title: const Text('Account'),
      content: SizedBox(
        width: 360,
        child: Row(
          children: [
            PersonAvatar(
              name: label,
              seed: user.id,
              imageUrl: user.avatarUrl,
              radius: 28,
            ),
            const SizedBox(width: AppSpacing.lg),
            Expanded(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleMedium,
                  ),
                  if (email != null && email.isNotEmpty && email != label)
                    Text(
                      email,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.pop(context),
          child: const Text('Close'),
        ),
        FilledButton(
          onPressed: _busy ? null : _signOut,
          child: const Text('Sign out'),
        ),
      ],
    );
  }
}
