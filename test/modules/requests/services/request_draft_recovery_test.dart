import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/preferences/last_selection_store.dart';
import 'package:api_caffeine/modules/requests/models/http_method.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/key_value.dart';
import 'package:api_caffeine/modules/requests/models/request_tab.dart';
import 'package:api_caffeine/modules/requests/services/request_draft_recovery.dart';

void main() {
  const edited = HttpRequestDraft(
    method: HttpMethod.post,
    url: 'https://a.test/x',
    headers: [KeyValue(key: 'X-A', value: '1')],
  );

  test('keeps only tabs with unsaved edits and restores them', () async {
    final recovery = RequestDraftRecovery(InMemoryLastSelectionStore());
    final count = await recovery.saveUnsaved([
      const RequestTab(id: 't1', name: 'Login', draft: edited),
      const RequestTab(
        id: 't2',
        name: 'Clean',
        draft: HttpRequestDraft(url: 'https://a.test/clean'),
        savedDraft: HttpRequestDraft(url: 'https://a.test/clean'),
        savedRequestId: 'r2',
      ),
    ]);

    expect(count, 1);
    final pending = recovery.pending();
    expect(pending.single.name, 'Login');
    expect(pending.single.draft.url, 'https://a.test/x');
    expect(pending.single.draft.method, HttpMethod.post);
    expect(pending.single.draft.headers.single.key, 'X-A');

    await recovery.clear();
    expect(recovery.pending(), isEmpty);
  });

  test('drafts that were never restored are kept by the next save', () async {
    final recovery = RequestDraftRecovery(InMemoryLastSelectionStore());
    await recovery.saveUnsaved([const RequestTab(id: 'a', name: 'A', draft: edited)]);
    await recovery.saveUnsaved([const RequestTab(id: 'b', name: 'B', draft: edited)]);

    expect(recovery.pending().map((d) => d.name), ['A', 'B']);
  });

  test('an unreadable store value is ignored, not fatal', () async {
    final store = InMemoryLastSelectionStore();
    await store.write('draft:requests', 'not json');

    expect(RequestDraftRecovery(store).pending(), isEmpty);
  });
}
