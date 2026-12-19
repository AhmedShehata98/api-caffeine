import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/widgets/person_avatar.dart';
import 'package:api_caffeine/modules/auth/providers/auth_providers.dart';
import 'package:api_caffeine/modules/auth/widgets/account_dialog.dart';

/// The signed-in user's picture or initial, for the nav rail. Clicking it
/// opens the Account dialog.
class UserAvatar extends ConsumerWidget {
  const UserAvatar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(sessionProvider).value;
    if (user == null) return const SizedBox.shrink();
    return Tooltip(
      message: user.label ?? 'Account',
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: () => showAccountDialog(context, user),
        child: Padding(
          padding: const EdgeInsets.all(4),
          child: PersonAvatar(
            name: user.label ?? '',
            seed: user.id,
            imageUrl: user.avatarUrl,
            radius: 16,
          ),
        ),
      ),
    );
  }
}
