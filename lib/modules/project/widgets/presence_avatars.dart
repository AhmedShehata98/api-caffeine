import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/realtime/project_realtime.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/project/providers/project_realtime_providers.dart';

/// Overlapping avatars of the other people in the project right now.
/// Shows nothing when you are alone.
class PresenceAvatars extends ConsumerWidget {
  const PresenceAvatars({super.key, this.maxShown = 4});

  final int maxShown;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(sessionProvider).value?.id;
    final others = [
      for (final u in ref.watch(projectPresenceProvider).value ?? const [])
        if (u.userId != me) u,
    ];
    if (others.isEmpty) return const SizedBox.shrink();
    final shown = others.take(maxShown).toList();
    final extra = others.length - shown.length;
    return Semantics(
      label: '${others.length} other ${others.length == 1 ? 'person' : 'people'} in this project',
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final user in shown) _Avatar(user: user),
          if (extra > 0)
            Padding(
              padding: const EdgeInsets.only(left: AppSpacing.xs),
              child: Text('+$extra', style: Theme.of(context).textTheme.labelSmall),
            ),
        ],
      ),
    );
  }
}

class _Avatar extends StatelessWidget {
  const _Avatar({required this.user});

  final PresenceUser user;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final name = user.name.isEmpty ? 'Someone' : user.name;
    final initial = name[0].toUpperCase();
    return Tooltip(
      message: user.item == null ? name : '$name · editing ${user.item}',
      child: Padding(
        padding: const EdgeInsets.only(left: 2),
        child: CircleAvatar(
          radius: 12,
          backgroundColor: scheme.tertiaryContainer,
          backgroundImage: user.avatarUrl == null
              ? null
              : NetworkImage(user.avatarUrl!),
          child: user.avatarUrl == null
              ? Text(
                  initial,
                  style: TextStyle(
                    fontSize: 11,
                    color: scheme.onTertiaryContainer,
                  ),
                )
              : null,
        ),
      ),
    );
  }
}
