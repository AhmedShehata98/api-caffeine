@Tags(['integration'])
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show SupabaseClient;
import 'package:api_caffeine/modules/collections/repositories/collection_repository_impl.dart';
import 'package:api_caffeine/modules/environments/repositories/environment_repository_impl.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository_impl.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_workspace_access.dart';
import 'package:api_caffeine/modules/requests/models/http_method.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/key_value.dart';
import 'package:api_caffeine/modules/requests/models/request_auth.dart';
import 'package:api_caffeine/modules/requests/models/request_body.dart';
import 'package:api_caffeine/modules/requests/repositories/saved_request_repository_impl.dart';
import 'package:api_caffeine/modules/workspaces/repositories/workspace_repository_impl.dart';

/// Runs the real repositories against a local Supabase (`supabase start`).
/// Skipped unless the connection is given:
///
///   flutter test test/integration --dart-define=SUPABASE_URL=http://127.0.0.1:54321 \
///     --dart-define=SUPABASE_ANON_KEY=ANON_KEY_FROM_SUPABASE_STATUS
const _url = String.fromEnvironment('SUPABASE_URL');
const _key = String.fromEnvironment('SUPABASE_ANON_KEY');

const _draft = HttpRequestDraft(
  method: HttpMethod.post,
  url: 'https://api.test/users?page=1&q={{term}}',
  params: [
    KeyValue(key: 'page', value: '1'),
    KeyValue(key: 'q', value: '{{term}}'),
    KeyValue(key: 'off', value: 'x', enabled: false),
  ],
  headers: [KeyValue(key: 'X-Trace', value: 'abc')],
  auth: RequestAuth.apiKey(
    name: 'key',
    value: 'secret',
    location: ApiKeyLocation.query,
  ),
  body: RequestBody(
    type: BodyType.urlEncoded,
    fields: [
      KeyValue(key: 'a', value: '1'),
      KeyValue(key: 'b', enabled: false),
    ],
  ),
  responseSchemaEnabled: true,
  responseSchemaSource: ' {\r\n  "type": "object"\r\n}\r\n ',
);

Future<SupabaseClient> _guest() async {
  final client = SupabaseClient(_url, _key);
  await client.auth.signInAnonymously();
  return client;
}

void main() {
  final skip = _url.isEmpty || _key.isEmpty
      ? 'Set SUPABASE_URL and SUPABASE_ANON_KEY to run against local Supabase.'
      : null;

  test(
    'pipeline definitions enforce workspace access and revision checks',
    () async {
      final client = await _guest();
      addTearDown(client.dispose);
      final workspace = (await WorkspaceRepositoryImpl(
        client,
      ).loadDefault()).valueOrNull!;
      final pipelines = PipelineRepositoryImpl(client);
      final created = (await pipelines.create(
        workspaceId: workspace.id,
        name: ' Checkout ',
      )).valueOrNull!;
      expect(created.name, 'Checkout');
      expect(created.definition['steps'], isEmpty);
      final updated = (await pipelines.save(
        pipeline: created,
        name: 'Checkout',
        definition: {'steps': []},
      )).valueOrNull!;
      expect(updated.revision, created.revision + 1);
      final copy = (await pipelines.create(
        workspaceId: workspace.id,
        name: 'Checkout copy',
        definition: {
          'steps': [
            {
              'id': 'step',
              'name': 'Login',
              'requestId': 'request',
              'kind': 'http_request',
            },
          ],
        },
      )).valueOrNull!;
      expect((copy.definition['steps'] as List).single['id'], 'step');
      expect(copy.revision, 1);
      expect(
        (await pipelines.save(
          pipeline: created,
          name: 'Stale',
          definition: {'steps': []},
        )).failureOrNull,
        isNotNull,
      );

      final other = await _guest();
      addTearDown(other.dispose);
      final otherPipelines = PipelineRepositoryImpl(other);
      expect((await otherPipelines.list(workspace.id)).valueOrNull, isEmpty);
      expect(
        (await otherPipelines.create(
          workspaceId: workspace.id,
          name: 'Unauthorized',
        )).failureOrNull,
        isNotNull,
      );
      expect(
        (await otherPipelines.save(
          pipeline: updated,
          name: 'Unauthorized',
          definition: {'steps': []},
        )).failureOrNull,
        isNotNull,
      );
      expect(
        (await pipelines.delete(
          workspaceId: workspace.id,
          id: created.id,
        )).isSuccess,
        isTrue,
      );
      expect(
        (await pipelines.delete(
          workspaceId: workspace.id,
          id: copy.id,
        )).isSuccess,
        isTrue,
      );
      expect((await pipelines.list(workspace.id)).valueOrNull, isEmpty);
    },
    skip: skip,
  );

  test('production environment flag round-trips through Supabase', () async {
    final client = await _guest();
    addTearDown(client.dispose);
    final workspace = (await WorkspaceRepositoryImpl(
      client,
    ).loadDefault()).valueOrNull!;
    final environments = EnvironmentRepositoryImpl(client);
    final environment = (await environments.create(
      workspaceId: workspace.id,
      name: 'Production flag integration',
    )).valueOrNull!;
    expect(environment.isProduction, isFalse);
    expect(
      (await environments.setProduction(
        environment.id,
        true,
      )).valueOrNull!.isProduction,
      isTrue,
    );
    expect(
      (await environments.list(workspace.id)).valueOrNull!.single.isProduction,
      isTrue,
    );
    expect((await environments.delete(environment.id)).isSuccess, isTrue);
  }, skip: skip);

  test(
    'collections and requests round-trip through the real database',
    () async {
      final client = await _guest();
      addTearDown(client.dispose);
      final workspace = (await WorkspaceRepositoryImpl(
        client,
      ).loadDefault()).valueOrNull!;
      final collections = CollectionRepositoryImpl(client);
      final requests = SavedRequestRepositoryImpl(client);

      // Collections: create, list, rename.
      final created = (await collections.create(
        workspaceId: workspace.id,
        name: 'Integration',
        position: 0,
      )).valueOrNull!;
      expect(created.workspaceId, workspace.id);
      final renamed = (await collections.rename(
        created.id,
        'Integration 2',
      )).valueOrNull!;
      expect(renamed.name, 'Integration 2');
      expect(
        (await collections.list(workspace.id)).valueOrNull!.map((c) => c.id),
        [created.id],
      );

      // Requests: every draft field survives a write and a read.
      final saved = (await requests.create(
        collectionId: created.id,
        name: 'Search users',
        position: 0,
        draft: _draft,
      )).valueOrNull!;
      expect(saved.draft, _draft);
      final listed = (await requests.listByCollections([created.id]))
          .valueOrNull!;
      expect(listed.single.draft, _draft);
      expect(listed.single.name, 'Search users');
      final pipelineRepository = PipelineRepositoryImpl(client);
      final pipeline = (await pipelineRepository.create(
        workspaceId: workspace.id,
        name: 'Access test',
      )).valueOrNull!;
      final access = PipelineWorkspaceAccess(
        pipelineRepository,
        collections,
        requests,
      );
      expect((await access.authorize(pipeline, saved.id)).isSuccess, isTrue);

      final disabled = _draft.copyWith(
        method: HttpMethod.get,
        responseSchemaEnabled: false,
      );
      final updated = (await requests.update(
        saved.id,
        name: 'Search people',
        draft: disabled,
      )).valueOrNull!;
      expect(updated.draft, disabled);
      expect(
        (await requests.rename(saved.id, 'Find')).valueOrNull!.name,
        'Find',
      );

      // Duplicate through the SQL function copies the requests as well.
      final copy = (await collections.duplicate(
        created.id,
        'Integration copy',
      )).valueOrNull!;
      expect(copy.name, 'Integration copy');
      expect(copy.id, isNot(created.id));
      final copied = (await requests.listByCollections([copy.id])).valueOrNull!;
      expect(copied.single.name, 'Find');
      expect(copied.single.id, isNot(saved.id));
      expect(copied.single.draft, disabled);
      expect(
        (await requests.listByCollections([created.id, copy.id])).valueOrNull,
        hasLength(2),
      );
      final scoped = await requests.listByCollections(
        [created.id, copy.id],
        requestId: saved.id,
      );
      expect(scoped.valueOrNull?.map((item) => item.id), [saved.id]);
      final outsideScope = await requests.listByCollections(
        [copy.id],
        requestId: saved.id,
      );
      expect(outsideScope.valueOrNull, isEmpty);

      // Another guest cannot see any of it, or duplicate it.
      final other = await _guest();
      addTearDown(other.dispose);
      final otherWorkspace = (await WorkspaceRepositoryImpl(
        other,
      ).loadDefault()).valueOrNull!;
      final otherCollections = CollectionRepositoryImpl(other);
      final otherCollection = (await otherCollections.create(
        workspaceId: otherWorkspace.id,
        name: 'Private',
        position: 0,
      )).valueOrNull!;
      final otherRequests = SavedRequestRepositoryImpl(other);
      final otherRequest = (await otherRequests.create(
        collectionId: otherCollection.id,
        name: 'Private',
        position: 0,
        draft: _draft,
      )).valueOrNull!;
      expect(
        (await access.authorize(pipeline, otherRequest.id)).failureOrNull,
        isNotNull,
      );
      final otherAccess = PipelineWorkspaceAccess(
        PipelineRepositoryImpl(other),
        otherCollections,
        otherRequests,
      );
      expect(
        (await otherAccess.authorize(pipeline, saved.id)).failureOrNull,
        isNotNull,
      );
      expect(
        (await otherCollections.delete(otherCollection.id)).isSuccess,
        isTrue,
      );
      expect(
        (await CollectionRepositoryImpl(other).list(workspace.id)).valueOrNull,
        isEmpty,
      );
      expect(
        (await SavedRequestRepositoryImpl(other)
                .listByCollections([created.id, copy.id]))
            .valueOrNull,
        isEmpty,
      );
      expect(
        (await CollectionRepositoryImpl(
          other,
        ).duplicate(created.id, 'stolen')).failureOrNull,
        isNotNull,
      );

      // Deleting a request, then a collection (cascade).
      expect((await requests.delete(saved.id)).isSuccess, isTrue);
      expect(
        (await requests.listByCollections([created.id])).valueOrNull,
        isEmpty,
      );
      expect((await collections.delete(copy.id)).isSuccess, isTrue);
      expect(
        (await requests.listByCollections([copy.id])).valueOrNull,
        isEmpty,
      );
      expect((await collections.delete(created.id)).isSuccess, isTrue);
      expect((await collections.list(workspace.id)).valueOrNull, isEmpty);
      expect(
        (await access.authorize(pipeline, saved.id)).failureOrNull,
        isNotNull,
      );
      expect(
        (await pipelineRepository.delete(
          workspaceId: workspace.id,
          id: pipeline.id,
        )).isSuccess,
        isTrue,
      );
    },
    skip: skip,
  );
}
