import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/preferences/last_selection_store.dart';
import 'package:api_caffeine/modules/organization/organization.dart';

import '../../../support/fake_backend.dart';

void main() {
  test('a new organization opens its own default project', () async {
    final repository = stubOrganizations();
    when(() => repository.create(any())).thenAnswer(
      (_) async => const Result.success(
        Organization(id: 'org-2', name: 'Acme', type: OrganizationType.company),
      ),
    );
    final selected = <String?>[];
    final container = ProviderContainer.test(
      overrides: [
        organizationRepositoryProvider.overrideWithValue(repository),
        lastSelectionStoreProvider.overrideWithValue(
          InMemoryLastSelectionStore(),
        ),
        selectProjectProvider.overrideWithValue((id) async => selected.add(id)),
      ],
    );

    final result = await container
        .read(organizationControllerProvider)
        .create('Acme');

    expect(result.isSuccess, isTrue);
    expect(container.read(selectedOrganizationIdProvider), 'org-2');
    expect(selected, [null]);
  });
}
