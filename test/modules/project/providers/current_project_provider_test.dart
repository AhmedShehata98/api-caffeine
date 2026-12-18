import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/project/project.dart';

import '../../../support/fake_backend.dart';

void main() {
  test('loads the default project for the session user', () async {
    final container = ProviderContainer.test(overrides: fakeBackend());

    final project = await container.read(currentProjectProvider.future);

    expect(project, testProject);
  });

  test('exposes the repository failure', () async {
    final container = ProviderContainer.test(
      overrides: fakeBackend(
        projects: stubProjects(
          const Result.failure(StorageFailure('No project found.')),
        ),
      ),
    );

    await expectLater(
      container.read(currentProjectProvider.future),
      throwsA(isA<StorageFailure>()),
    );
  });

  test('Project maps from a snake_case Supabase row', () {
    final project = Project.fromJson({
      'id': 'ws-1',
      'organization_id': 'org-1',
      'name': 'My Workspace',
      'created_at': '2026-11-11T00:00:00Z',
    });

    expect(project, testProject);
  });
}
