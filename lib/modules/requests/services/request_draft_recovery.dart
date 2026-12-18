import 'dart:convert';

import 'package:api_caffeine/core/preferences/last_selection_store.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/request_tab.dart';
import 'package:api_caffeine/modules/requests/repositories/request_row_mapper.dart';

/// A request that was open with unsaved edits.
class RecoveredDraft {
  const RecoveredDraft({required this.name, required this.draft});

  final String name;
  final HttpRequestDraft draft;
}

/// Keeps the unsaved edits of open request tabs on this device when the user
/// loses access to a project, so they can be restored as new tabs. Secrets are
/// not special-cased: drafts stay in the device's preferences and are never
/// sent to Supabase.
class RequestDraftRecovery {
  RequestDraftRecovery(this._store);

  final LastSelectionStore _store;

  static const _key = 'draft:requests';

  /// Stores every dirty tab; returns how many were stored.
  Future<int> saveUnsaved(List<RequestTab> tabs) async {
    final dirty = [
      for (final tab in tabs)
        if (tab.isDirty) tab,
    ];
    if (dirty.isEmpty) return 0;
    final encoded = [
      for (final tab in dirty)
        {'name': tab.name, 'row': RequestRowMapper.toRow(tab.draft)},
    ];
    // Earlier drafts that were never restored stay.
    final earlier = _decode(_store.read(_key));
    await _store.write(_key, jsonEncode([...earlier, ...encoded]));
    return dirty.length;
  }

  static List<Map<String, dynamic>> _decode(String? raw) {
    if (raw == null) return const [];
    try {
      return (jsonDecode(raw) as List).cast<Map<String, dynamic>>();
    } on Object {
      return const [];
    }
  }

  List<RecoveredDraft> pending() {
    final raw = _store.read(_key);
    if (raw == null) return const [];
    try {
      return [
        for (final item in _decode(raw))
          RecoveredDraft(
            name: item['name'] as String,
            draft: RequestRowMapper.fromRow({
              'id': 'draft',
              'collection_id': 'draft',
              'name': item['name'],
              ...(item['row'] as Map<String, dynamic>),
            }).draft,
          ),
      ];
    } on Object {
      // A draft we cannot read is dropped by the next save; never crash on it.
      return const [];
    }
  }

  Future<void> clear() => _store.write(_key, null);
}
