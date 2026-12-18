import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/project/project.dart';

import '../../../support/fake_backend.dart';

void main() {
  late StreamController<ProjectChange> changes;
  late ProviderContainer container;

  setUp(() {
    changes = StreamController<ProjectChange>.broadcast();
    container = ProviderContainer.test(
      overrides: [
        ...fakeBackend(
          store: FakeStore(
            collections: const [
              Collection(id: 'c1', projectId: 'ws-1', name: 'Users', version: 2),
            ],
          ),
        ),
        projectChangesProvider.overrideWith((ref) => changes.stream),
      ],
    );
    addTearDown(changes.close);
  });

  Future<List<Collection>> load() async {
    container.listen(projectChangesProvider, (_, _) {});
    return container.read(collectionsProvider.future);
  }

  Map<String, dynamic> row(String id, String name, int version) => {
    'id': id,
    'project_id': 'ws-1',
    'name': name,
    'position': 0,
    'version': version,
  };

  test('applies a teammate rename and a new collection', () async {
    await load();

    changes
      ..add(
        ProjectChange(
          table: 'collections',
          type: ChangeType.update,
          id: 'c1',
          record: row('c1', 'People', 3),
        ),
      )
      ..add(
        ProjectChange(
          table: 'collections',
          type: ChangeType.insert,
          id: 'c2',
          record: row('c2', 'Orders', 1),
        ),
      );
    await Future<void>.delayed(Duration.zero);

    final names = container.read(collectionsProvider).value!.map((c) => c.name);
    expect(names, containsAll(['People', 'Orders']));
    expect(names, isNot(contains('Users')));
  });

  test('ignores an older version of a row we already hold', () async {
    await load();

    changes.add(
      ProjectChange(
        table: 'collections',
        type: ChangeType.update,
        id: 'c1',
        record: row('c1', 'Stale', 1),
      ),
    );
    await Future<void>.delayed(Duration.zero);

    expect(container.read(collectionsProvider).value!.single.name, 'Users');
  });

  test('deletes only ids it holds', () async {
    await load();

    changes
      ..add(
        const ProjectChange(
          table: 'collections',
          type: ChangeType.delete,
          id: 'someone-elses',
        ),
      )
      ..add(
        const ProjectChange(
          table: 'requests',
          type: ChangeType.delete,
          id: 'c1',
        ),
      );
    await Future<void>.delayed(Duration.zero);
    expect(container.read(collectionsProvider).value, hasLength(1));

    changes.add(
      const ProjectChange(
        table: 'collections',
        type: ChangeType.delete,
        id: 'c1',
      ),
    );
    await Future<void>.delayed(Duration.zero);
    expect(container.read(collectionsProvider).value, isEmpty);
  });
}
