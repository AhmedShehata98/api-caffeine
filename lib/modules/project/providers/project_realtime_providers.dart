import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/realtime/project_realtime.dart';
import 'package:api_caffeine/core/realtime/realtime_providers.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/project/providers/project_providers.dart';

/// Live channel of the current project. Subscribes only for the active
/// project and leaves the channel when the project (or user) changes.
/// Null while there is no project or session yet.
final projectRealtimeProvider = FutureProvider<ProjectRealtime?>((ref) async {
  final project = await ref.watch(currentProjectProvider.future);
  final user = await ref.watch(sessionProvider.future);
  if (user == null) return null;
  final realtime = ref.watch(projectRealtimeFactoryProvider)(project.id);
  realtime.start(
    self: PresenceUser(
      userId: user.id,
      name: user.label ?? 'Unnamed',
      avatarUrl: user.avatarUrl,
    ),
  );
  ref.onDispose(() => unawaited(realtime.dispose()));
  return realtime;
}, retry: (_, _) => null);

/// Row changes of the current project (RLS-filtered inserts and updates;
/// deletes carry only an id). Consumers ignore ids they do not hold.
final projectChangesProvider = StreamProvider<ProjectChange>((ref) async* {
  final realtime = await ref.watch(projectRealtimeProvider.future);
  if (realtime == null) return;
  yield* realtime.changes;
});

/// People in the current project right now, including this user.
final projectPresenceProvider = StreamProvider<List<PresenceUser>>((
  ref,
) async* {
  final realtime = await ref.watch(projectRealtimeProvider.future);
  if (realtime == null) return;
  yield realtime.users;
  yield* realtime.presence;
});
