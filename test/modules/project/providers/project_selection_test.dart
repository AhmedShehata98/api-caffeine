import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/preferences/last_selection_store.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/project/project.dart';

import '../../../support/fake_backend.dart';

void main() {
  test('opens the selected organization and project, and remembers them', () async {
    final repository = MockProjectRepository();
    when(
      () => repository.loadDefault(
        organizationId: any(named: 'organizationId'),
        projectId: any(named: 'projectId'),
      ),
    ).thenAnswer((_) async => const Result.success(testProject));
    final store = InMemoryLastSelectionStore();
    final container = ProviderContainer.test(
      overrides: [
        ...fakeBackend(projects: repository),
        lastSelectionStoreProvider.overrideWithValue(store),
      ],
    );

    await container.read(selectedOrganizationIdProvider.notifier).select('org-2');
    await container.read(selectedProjectIdProvider.notifier).select('p-9');
    await container.read(currentProjectProvider.future);

    verify(
      () => repository.loadDefault(organizationId: 'org-2', projectId: 'p-9'),
    ).called(1);
    expect(store.read(lastOrganizationIdKey), 'org-2');
    expect(store.read(lastProjectIdKey), 'p-9');
  });

  test('clearing the selection removes the stored id', () async {
    final store = InMemoryLastSelectionStore();
    final container = ProviderContainer.test(
      overrides: [lastSelectionStoreProvider.overrideWithValue(store)],
    );
    final notifier = container.read(selectedProjectIdProvider.notifier);

    await notifier.select('p-1');
    await notifier.select(null);

    expect(container.read(selectedProjectIdProvider), isNull);
    expect(store.read(lastProjectIdKey), isNull);
  });

  test('ProjectRole parses database values', () {
    expect(ProjectRole.parse('editor'), ProjectRole.editor);
    expect(ProjectRole.parse('viewer'), ProjectRole.viewer);
    expect(ProjectRole.parse(null), isNull);
    expect(ProjectRole.editor.canEdit, isTrue);
    expect(ProjectRole.viewer.canEdit, isFalse);
  });
}
