import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_creation.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  test('preserves selected order, duplicates, and unique step IDs', () {
    const requests = [
      SavedRequest(
        id: 'a',
        collectionId: 'c',
        name: 'Login',
        draft: HttpRequestDraft(),
      ),
      SavedRequest(
        id: 'b',
        collectionId: 'c',
        name: 'Profile',
        draft: HttpRequestDraft(),
      ),
    ];
    final result = PipelineCreation().fromRequests([
      'b',
      'a',
      'a',
    ], requests).valueOrNull!;
    final steps = (result['steps'] as List).cast<Map<String, dynamic>>();
    expect(steps.map((step) => step['requestId']), ['b', 'a', 'a']);
    expect(steps.map((step) => step['id']).toSet(), hasLength(3));
  });

  test('rejects a request outside the available catalog', () {
    expect(
      PipelineCreation().fromRequests(['missing'], []).failureOrNull,
      isNotNull,
    );
  });
}
