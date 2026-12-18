import 'dart:async';

import 'package:supabase_flutter/supabase_flutter.dart';

/// Tables whose changes reach the client (see the realtime migration).
const realtimeTables = [
  'collections',
  'requests',
  'pipelines',
  'mcp_servers',
  'environments',
  'env_vars',
];

enum ChangeType { insert, update, delete }

/// One row change in the project. Deletes carry only the id (the database
/// sends the primary key only, and does not filter deletes by access), so
/// consumers must ignore ids they do not hold.
class ProjectChange {
  const ProjectChange({
    required this.table,
    required this.type,
    required this.id,
    this.record = const {},
  });

  final String table;
  final ChangeType type;
  final String id;

  /// The new row for inserts and updates; empty for deletes.
  final Map<String, dynamic> record;
}

/// Someone looking at the project. [item] is what they have open, for
/// "also editing" hints.
class PresenceUser {
  const PresenceUser({
    required this.userId,
    required this.name,
    this.avatarUrl,
    this.item,
  });

  final String userId;
  final String name;
  final String? avatarUrl;
  final String? item;

  @override
  bool operator ==(Object other) =>
      other is PresenceUser &&
      other.userId == userId &&
      other.name == name &&
      other.avatarUrl == avatarUrl &&
      other.item == item;

  @override
  int get hashCode => Object.hash(userId, name, avatarUrl, item);
}

/// The Realtime channel of one project: row changes filtered by `project_id`
/// (Row Level Security decides which rows the user receives) plus Presence.
/// Create one per active project and [dispose] it when the project changes.
class ProjectRealtime {
  ProjectRealtime(this._client, this.projectId);

  final SupabaseClient _client;
  final String projectId;

  final _changes = StreamController<ProjectChange>.broadcast();
  final _presence = StreamController<List<PresenceUser>>.broadcast();
  RealtimeChannel? _channel;
  List<PresenceUser> _users = const [];
  bool _disposed = false;

  Stream<ProjectChange> get changes => _changes.stream;
  Stream<List<PresenceUser>> get presence => _presence.stream;
  List<PresenceUser> get users => _users;

  /// Joins the channel. [self] is what other people see about this user.
  void start({required PresenceUser self}) {
    final channel = _client.channel(
      'project:$projectId',
      opts: RealtimeChannelConfig(key: self.userId),
    );
    _channel = channel;
    final filter = PostgresChangeFilter(
      type: PostgresChangeFilterType.eq,
      column: 'project_id',
      value: projectId,
    );
    for (final table in realtimeTables) {
      channel
        ..onPostgresChanges(
          event: PostgresChangeEvent.insert,
          schema: 'public',
          table: table,
          filter: filter,
          callback: (payload) => _onChange(table, payload),
        )
        ..onPostgresChanges(
          event: PostgresChangeEvent.update,
          schema: 'public',
          table: table,
          filter: filter,
          callback: (payload) => _onChange(table, payload),
        )
        // Deletes cannot be filtered: the database sends only the primary key
        // to everyone listening to the table, so consumers drop unknown ids.
        ..onPostgresChanges(
          event: PostgresChangeEvent.delete,
          schema: 'public',
          table: table,
          callback: (payload) => _onChange(table, payload),
        );
    }
    channel
        .onPresenceSync((_) => _onPresence(self.userId))
        .subscribe((status, _) {
          if (status == RealtimeSubscribeStatus.subscribed) {
            unawaited(channel.track(_payload(self)));
          }
        });
  }

  /// Tells others which item (request, pipeline, ...) this user has open.
  Future<void> setOpenItem(PresenceUser self, String? item) async {
    final channel = _channel;
    if (channel == null || _disposed) return;
    await channel.track(_payload(
      PresenceUser(
        userId: self.userId,
        name: self.name,
        avatarUrl: self.avatarUrl,
        item: item,
      ),
    ));
  }

  static Map<String, dynamic> _payload(PresenceUser user) => {
    'user_id': user.userId,
    'name': user.name,
    'avatar_url': user.avatarUrl,
    'item': user.item,
  };

  void _onChange(String table, PostgresChangePayload payload) {
    if (_disposed) return;
    final type = switch (payload.eventType) {
      PostgresChangeEvent.insert => ChangeType.insert,
      PostgresChangeEvent.update => ChangeType.update,
      _ => ChangeType.delete,
    };
    final source = type == ChangeType.delete
        ? payload.oldRecord
        : payload.newRecord;
    final id = source['id'];
    if (id is! String) return;
    _changes.add(
      ProjectChange(
        table: table,
        type: type,
        id: id,
        record: type == ChangeType.delete ? const {} : payload.newRecord,
      ),
    );
  }

  void _onPresence(String selfId) {
    if (_disposed) return;
    final byUser = <String, PresenceUser>{};
    for (final state in _channel?.presenceState() ?? const []) {
      for (final presence in state.presences) {
        final data = presence.payload;
        final id = data['user_id'];
        if (id is! String) continue;
        byUser[id] = PresenceUser(
          userId: id,
          name: (data['name'] as String?) ?? '',
          avatarUrl: data['avatar_url'] as String?,
          item: data['item'] as String?,
        );
      }
    }
    _users = byUser.values.toList()
      ..sort((a, b) => a.name.compareTo(b.name));
    _presence.add(_users);
  }

  Future<void> dispose() async {
    if (_disposed) return;
    _disposed = true;
    final channel = _channel;
    _channel = null;
    if (channel != null) {
      await _client.removeChannel(channel);
    }
    await _changes.close();
    await _presence.close();
  }
}
